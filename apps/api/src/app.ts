import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type {
  ChatMessage,
  HealthResponse,
  InningsSummary,
  LeaderboardEntry,
} from '@krikbuzz/shared';
import { generateBallCommentary } from './ai/commentary.js';
import { generateInningsSummary } from './ai/inningsSummary.js';
import { EnvLlmClient, type LlmClient } from './ai/llmClient.js';
import {
  HybridModerationService,
  type ModerationService,
} from './ai/moderation.js';
import { env } from './config/env.js';
import { getPool } from './db/pool.js';
import { evaluateCompletedOver } from './domain/predictions.js';
import {
  InMemorySlidingWindowRateLimiter,
  type RateLimiter,
} from './rateLimit/slidingWindow.js';
import { PgChatRepository, type ChatRepository } from './repositories/chatRepo.js';
import { PgMatchRepository, type MatchRepository } from './repositories/matchRepo.js';
import {
  PgPredictionRepository,
  type PredictionRepository,
} from './repositories/predictionRepo.js';
import {
  PgSummaryRepository,
  type SummaryRepository,
} from './repositories/summaryRepo.js';
import { PgUserRepository, type UserRepository } from './repositories/userRepo.js';
import { createAuthRouter } from './routes/auth.js';
import { createMatchesRouter } from './routes/matches.js';
import { MatchSimulator } from './simulator/matchSimulator.js';

export interface AppDependencies {
  userRepo?: UserRepository;
  matchRepo?: MatchRepository;
  predictionRepo?: PredictionRepository;
  chatRepo?: ChatRepository;
  summaryRepo?: SummaryRepository;
  chatRateLimiter?: RateLimiter;
  llmClient?: LlmClient;
  moderationService?: ModerationService;
  simulator?: MatchSimulator;
  onLeaderboardUpdated?: (matchId: string, leaderboard: LeaderboardEntry[]) => void;
  onChatMessage?: (matchId: string, message: ChatMessage) => void;
  onBallCommentary?: (matchId: string, seq: number, commentary: string) => void;
  onInningsSummary?: (matchId: string, summary: InningsSummary) => void;
}

export interface AppContext {
  app: Express;
  userRepo: UserRepository;
  matchRepo: MatchRepository;
  predictionRepo: PredictionRepository;
  chatRepo: ChatRepository;
  summaryRepo: SummaryRepository;
  llmClient: LlmClient;
  simulator: MatchSimulator;
}

export function createAppWithContext(deps: AppDependencies = {}): AppContext {
  const app = express();
  const needsPg =
    !deps.userRepo ||
    !deps.matchRepo ||
    !deps.predictionRepo ||
    !deps.chatRepo ||
    !deps.summaryRepo;
  const pool = needsPg ? getPool() : null;

  const userRepo = deps.userRepo ?? new PgUserRepository(pool!);
  const matchRepo = deps.matchRepo ?? new PgMatchRepository(pool!);
  const predictionRepo = deps.predictionRepo ?? new PgPredictionRepository(pool!);
  const chatRepo = deps.chatRepo ?? new PgChatRepository(pool!);
  const summaryRepo = deps.summaryRepo ?? new PgSummaryRepository(pool!);
  const llmClient = deps.llmClient ?? new EnvLlmClient();
  const moderationService =
    deps.moderationService ?? new HybridModerationService(llmClient);
  const chatRateLimiter =
    deps.chatRateLimiter ?? new InMemorySlidingWindowRateLimiter(5, 10_000);
  const simulator =
    deps.simulator ?? new MatchSimulator(matchRepo, env.SIMULATOR_INTERVAL_MS);

  // Fire-and-forget async ball commentary: never blocks live ball broadcast.
  simulator.onBall((event) => {
    void (async () => {
      try {
        const line = await generateBallCommentary(event.ball, llmClient);
        await matchRepo.updateBallCommentary(event.match.id, event.ball.seq, line);
        deps.onBallCommentary?.(event.match.id, event.ball.seq, line);
      } catch (err) {
        console.error('Async commentary generation error:', err);
      }
    })();
  });

  // Automatically score over predictions & generate innings summary when innings ends.
  simulator.onBall(async (event) => {
    const balls = await matchRepo.getBalls(event.match.id, 0);
    const evaluated = evaluateCompletedOver(
      balls,
      event.ball.innings,
      event.ball.overNum,
    );
    if (evaluated.isComplete) {
      const scored = await predictionRepo.scoreOverPredictions(
        event.match.id,
        event.ball.innings,
        event.ball.overNum,
        evaluated.actualBucket,
      );
      if (scored.length > 0 && deps.onLeaderboardUpdated) {
        const leaderboard = await predictionRepo.getLeaderboard(event.match.id);
        deps.onLeaderboardUpdated(event.match.id, leaderboard);
      }
    }

    if (event.inningsCompleted !== null) {
      const completedInnings = event.inningsCompleted;
      void (async () => {
        try {
          const generated = await generateInningsSummary(
            event.match,
            balls,
            event.scorecard,
            completedInnings,
            llmClient,
          );
          const saved = await summaryRepo.saveSummary({
            matchId: event.match.id,
            innings: completedInnings,
            summary: generated.summary,
            highlights: generated.highlights,
          });
          deps.onInningsSummary?.(event.match.id, saved);
        } catch (err) {
          console.error('Innings summary generation error:', err);
        }
      })();
    }
  });

  app.use(
    cors({
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(','),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter(userRepo));
  app.use(
    '/api/matches',
    createMatchesRouter({
      userRepo,
      matchRepo,
      simulator,
      predictionRepo,
      chatRepo,
      chatRateLimiter,
      moderationService,
      llmClient,
      summaryRepo,
      onChatMessage: deps.onChatMessage,
    }),
  );

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  const shouldServeWeb =
    (env.NODE_ENV === 'production' || process.env.SERVE_WEB === 'true') &&
    fs.existsSync(path.join(webDistDir, 'index.html'));

  if (shouldServeWeb) {
    app.use(express.static(webDistDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  } else {
    app.use((_req: Request, res: Response) => {
      res.status(404).json({ error: 'Not found' });
    });
  }

  app.use((err: Error & { status?: number; statusCode?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.parse.failed' || err.status === 400 || err.statusCode === 400) {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return {
    app,
    userRepo,
    matchRepo,
    predictionRepo,
    chatRepo,
    summaryRepo,
    llmClient,
    simulator,
  };
}

export function createApp(deps: AppDependencies = {}): Express {
  return createAppWithContext(deps).app;
}
