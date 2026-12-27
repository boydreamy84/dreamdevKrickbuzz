import type { AddressInfo } from 'node:net';
import type { WsMessage } from '@krikbuzz/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { LlmClient } from '../src/ai/llmClient.js';
import { InMemoryChatRepository } from '../src/repositories/chatRepo.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';

describe('Phase 6 — Grounded AI Commentary & Ask the Match', () => {
  const activeBundles: MatchServerBundle[] = [];
  const activeSockets: WebSocket[] = [];

  afterEach(async () => {
    for (const ws of activeSockets.splice(0)) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    }
    for (const bundle of activeBundles.splice(0)) {
      bundle.simulator.stop();
      await bundle.wsHub.close();
      await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
    }
  });

  it('streams live ball immediately without blocking on slow AI commentary', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();

    const slowCommentaryLlm: LlmClient = {
      provider: 'mock-slow',
      isConfigured: () => true,
      generateText: async () => {
        await new Promise((r) => setTimeout(r, 250));
        return '0.1: Starc to Sharma — Crashing boundary through cover!';
      },
    };

    const bundle = createMatchServer(
      {
        userRepo,
        matchRepo,
        predictionRepo,
        chatRepo,
        llmClient: slowCommentaryLlm,
      },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    activeSockets.push(ws);

    let ballReceivedAt = 0;
    let commentaryReceivedAt = 0;
    let commentaryText = '';

    const gotBall = new Promise<void>((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as WsMessage;
        if (msg.type === 'ball') {
          ballReceivedAt = performance.now();
          resolve();
        }
      });
    });

    const gotCommentary = new Promise<void>((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as WsMessage;
        if (msg.type === 'commentary') {
          commentaryReceivedAt = performance.now();
          commentaryText = msg.commentary;
          resolve();
        }
      });
    });

    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    const startedAt = performance.now();
    await bundle.simulator.stepOnce('demo', {
      runsBatter: 4,
      extraType: null,
      isWicket: false,
    });

    await gotBall;
    // Live ball must arrive well before the 250ms LLM call finishes!
    expect(ballReceivedAt - startedAt).toBeLessThan(150);

    await gotCommentary;
    expect(commentaryReceivedAt).toBeGreaterThanOrEqual(ballReceivedAt);
    expect(commentaryText).toContain('Crashing boundary');

    const storedBalls = await matchRepo.getBalls('demo', 0);
    expect(storedBalls[0]?.commentary).toBe(commentaryText);
  });

  it('answers match stats accurately from DB and refuses unanswerable questions', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();

    const bundle = createMatchServer(
      { userRepo, matchRepo, predictionRepo, chatRepo },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    // Empty match refuses cleanly without inventing stats
    const emptyAsk = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(emptyAsk.status).toBe(200);
    expect(emptyAsk.body.answer.toLowerCase()).toContain('no deliveries');

    // Simulate 3 balls: 4 runs, 1 wide, 1 wicket
    await bundle.simulator.stepOnce('demo', {
      runsBatter: 4,
      extraType: null,
      isWicket: false,
    });
    await bundle.simulator.stepOnce('demo', {
      runsBatter: 0,
      runsExtras: 1,
      extraType: 'wide',
      isWicket: false,
    });
    await bundle.simulator.stepOnce('demo', {
      runsBatter: 0,
      extraType: null,
      isWicket: true,
      wicketKind: 'bowled',
    });

    const topRes = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(topRes.status).toBe(200);
    expect(topRes.body.answer).toContain('R. Sharma');
    expect(topRes.body.answer).toContain('4 runs');

    const bowlerRes = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the best bowler?' });
    expect(bowlerRes.status).toBe(200);
    expect(bowlerRes.body.answer).toContain('M. Starc');
    expect(bowlerRes.body.answer).toContain('1 wicket');

    const scoreRes = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the current score?' });
    expect(scoreRes.status).toBe(200);
    expect(scoreRes.body.answer).toContain('5/1');
    expect(scoreRes.body.answer).toContain('0.2 overs');

    const weatherRefusal = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the weather forecast at the stadium?' });
    expect(weatherRefusal.status).toBe(200);
    expect(weatherRefusal.body.answer.toLowerCase()).toContain('cannot answer');

    const triviaRefusal = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who won the 2011 World Cup?' });
    expect(triviaRefusal.status).toBe(200);
    expect(triviaRefusal.body.answer.toLowerCase()).toContain('cannot answer');
  });

  it('rejects hallucinated numbers from an LLM and falls back to DB-verified facts', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();

    const hallucinatingLlm: LlmClient = {
      provider: 'mock-hallucinator',
      isConfigured: () => true,
      generateText: async () =>
        'R. Sharma has smashed 145 runs off 52 balls!',
    };

    const bundle = createMatchServer(
      {
        userRepo,
        matchRepo,
        predictionRepo,
        chatRepo,
        llmClient: hallucinatingLlm,
      },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await bundle.simulator.stepOnce('demo', {
      runsBatter: 4,
      extraType: null,
      isWicket: false,
    });

    const askRes = await request(bundle.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });

    expect(askRes.status).toBe(200);
    expect(askRes.body.answer).not.toContain('145');
    expect(askRes.body.answer).toContain('R. Sharma');
    expect(askRes.body.answer).toContain('4 runs');
  });
});
