import { Router, type Response } from 'express';
import { z } from 'zod';
import type { ChatMessage } from '@krikbuzz/shared';
import { askTheMatch } from '../ai/askMatch.js';
import type { LlmClient } from '../ai/llmClient.js';
import type { ModerationService } from '../ai/moderation.js';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../auth/middleware.js';
import { isOverLocked } from '../domain/predictions.js';
import { computeScorecard } from '../domain/scorecard.js';
import type { RateLimiter } from '../rateLimit/slidingWindow.js';
import type { ChatRepository } from '../repositories/chatRepo.js';
import type { MatchRepository } from '../repositories/matchRepo.js';
import {
  DuplicatePredictionError,
  type PredictionRepository,
} from '../repositories/predictionRepo.js';
import type { SummaryRepository } from '../repositories/summaryRepo.js';
import type { UserRepository } from '../repositories/userRepo.js';
import type { MatchSimulator } from '../simulator/matchSimulator.js';

const simulateBodySchema = z
  .object({
    count: z.number().int().min(1).max(24).optional(),
    runsBatter: z.number().int().min(0).max(6).optional(),
    runsExtras: z.number().int().min(0).max(6).optional(),
    extraType: z.enum(['wide', 'no_ball', 'bye', 'leg_bye']).nullable().optional(),
    isWicket: z.boolean().optional(),
    wicketKind: z
      .enum(['bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket'])
      .nullable()
      .optional(),
  })
  .optional();

const predictionBodySchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(0),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message text cannot be empty')
    .max(500, 'Message text must be at most 500 characters'),
});

const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Question cannot be empty')
    .max(400, 'Question must be at most 400 characters'),
});

function paramId(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export interface MatchesRouterDeps {
  userRepo: UserRepository;
  matchRepo: MatchRepository;
  simulator: MatchSimulator;
  predictionRepo: PredictionRepository;
  chatRepo: ChatRepository;
  chatRateLimiter: RateLimiter;
  moderationService: ModerationService;
  llmClient: LlmClient;
  summaryRepo: SummaryRepository;
  onChatMessage?: (matchId: string, message: ChatMessage) => void;
}

export function createMatchesRouter(deps: MatchesRouterDeps): Router {
  const {
    userRepo,
    matchRepo,
    simulator,
    predictionRepo,
    chatRepo,
    chatRateLimiter,
    moderationService,
    llmClient,
    summaryRepo,
    onChatMessage,
  } = deps;
  const router = Router();

  router.get('/', async (_req, res: Response, next) => {
    try {
      await matchRepo.ensureDemoMatch();
      const matches = await matchRepo.listMatches();
      res.status(200).json({ matches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res: Response, next) => {
    try {
      const id = paramId(req.params.id);
      const match =
        id === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(id);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const balls = await matchRepo.getBalls(match.id, 0);
      const scorecard = computeScorecard(match, balls);
      res.status(200).json({ match, scorecard });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/balls', async (req, res: Response, next) => {
    const rawSince = req.query.since;
    let sinceSeq = 0;

    if (rawSince !== undefined) {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer' });
        return;
      }
      sinceSeq = parsed;
    }

    try {
      const id = paramId(req.params.id);
      const match =
        id === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(id);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const balls = await matchRepo.getBalls(match.id, sinceSeq);
      res.status(200).json({ balls });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/predictions',
    requireAuth(userRepo),
    async (req: AuthenticatedRequest, res: Response, next) => {
      const parsed = predictionBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid prediction payload',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      try {
        const matchId = paramId(req.params.id);
        const match =
          matchId === 'demo'
            ? await matchRepo.ensureDemoMatch()
            : await matchRepo.getMatch(matchId);

        if (!match) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }

        if (parsed.data.over >= match.oversLimit) {
          res.status(400).json({
            error: `Over must be between 0 and ${match.oversLimit - 1}`,
          });
          return;
        }

        const balls = await matchRepo.getBalls(match.id, 0);
        if (
          isOverLocked(
            balls,
            parsed.data.innings,
            parsed.data.over,
            match.currentInnings,
            match.status,
          )
        ) {
          res.status(409).json({
            error: 'Over has already started or finished; predictions are locked',
          });
          return;
        }

        const prediction = await predictionRepo.createPrediction({
          matchId: match.id,
          userId: req.user!.id,
          innings: parsed.data.innings,
          over: parsed.data.over,
          bucket: parsed.data.bucket,
        });

        res.status(201).json({ prediction });
      } catch (err) {
        if (err instanceof DuplicatePredictionError) {
          res.status(409).json({
            error: 'You have already submitted a prediction for this over',
          });
          return;
        }
        next(err);
      }
    },
  );

  router.get(
    '/:id/predictions/me',
    requireAuth(userRepo),
    async (req: AuthenticatedRequest, res: Response, next) => {
      try {
        const matchId = paramId(req.params.id);
        const match =
          matchId === 'demo'
            ? await matchRepo.ensureDemoMatch()
            : await matchRepo.getMatch(matchId);

        if (!match) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }

        const predictions = await predictionRepo.getUserPredictions(
          match.id,
          req.user!.id,
        );
        res.status(200).json({ predictions });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/:id/leaderboard', async (req, res: Response, next) => {
    try {
      const matchId = paramId(req.params.id);
      const match =
        matchId === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(matchId);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const leaderboard = await predictionRepo.getLeaderboard(match.id);
      res.status(200).json({ leaderboard });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/summaries', async (req, res: Response, next) => {
    try {
      const matchId = paramId(req.params.id);
      const match =
        matchId === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(matchId);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const summaries = await summaryRepo.getSummaries(match.id);
      res.status(200).json({ summaries });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/chat', async (req, res: Response, next) => {
    try {
      const matchId = paramId(req.params.id);
      const match =
        matchId === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(matchId);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const messages = await chatRepo.getRecentMessages(match.id, 50);
      res.status(200).json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/chat',
    requireAuth(userRepo),
    async (req: AuthenticatedRequest, res: Response, next) => {
      const parsed = chatBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid chat message',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      try {
        const matchId = paramId(req.params.id);
        const match =
          matchId === 'demo'
            ? await matchRepo.ensureDemoMatch()
            : await matchRepo.getMatch(matchId);

        if (!match) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }

        const rateDecision = await chatRateLimiter.consume(`chat:${req.user!.id}`);
        if (!rateDecision.allowed) {
          res.setHeader('Retry-After', String(rateDecision.retryAfterSeconds));
          res.status(429).json({
            error: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
            retryAfterSeconds: rateDecision.retryAfterSeconds,
          });
          return;
        }

        const moderation = await moderationService.moderate(parsed.data.text);
        if (!moderation.allowed) {
          res.status(422).json({
            error: 'Message blocked by moderation',
            reason: moderation.reason ?? 'Inappropriate content',
          });
          return;
        }

        const message = await chatRepo.createMessage({
          matchId: match.id,
          userId: req.user!.id,
          userName: req.user!.name,
          text: parsed.data.text,
        });

        onChatMessage?.(match.id, message);
        res.status(201).json({ message });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/:id/ask', async (req, res: Response, next) => {
    const parsed = askBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid question payload',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    try {
      const matchId = paramId(req.params.id);
      const match =
        matchId === 'demo'
          ? await matchRepo.ensureDemoMatch()
          : await matchRepo.getMatch(matchId);

      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const balls = await matchRepo.getBalls(match.id, 0);
      const answer = await askTheMatch(
        parsed.data.question,
        match,
        balls,
        llmClient,
      );

      res.status(200).json({ answer });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/simulate',
    requireAuth(userRepo),
    requireRole('admin'),
    async (req: AuthenticatedRequest, res: Response, next) => {
      const parsed = simulateBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid simulation payload',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      try {
        const matchId = paramId(req.params.id);
        const match =
          matchId === 'demo'
            ? await matchRepo.ensureDemoMatch()
            : await matchRepo.getMatch(matchId);

        if (!match) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }

        const count = parsed.data?.count ?? 1;
        const override = parsed.data
          ? {
              runsBatter: parsed.data.runsBatter,
              runsExtras: parsed.data.runsExtras,
              extraType: parsed.data.extraType,
              isWicket: parsed.data.isWicket,
              wicketKind: parsed.data.wicketKind,
            }
          : undefined;

        const balls = [];
        let latestResult = null;
        for (let i = 0; i < count; i += 1) {
          latestResult = await simulator.stepOnce(matchId, override);
          balls.push(latestResult.ball);
        }

        res.status(200).json({
          status: 'ok',
          matchId,
          triggeredBy: req.user?.id,
          ball: latestResult?.ball,
          balls,
          scorecard: latestResult?.scorecard,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
