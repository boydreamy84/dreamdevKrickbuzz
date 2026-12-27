import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { WsMessage } from '@krikbuzz/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { LlmClient } from '../src/ai/llmClient.js';
import { HybridModerationService } from '../src/ai/moderation.js';
import { InMemorySlidingWindowRateLimiter } from '../src/rateLimit/slidingWindow.js';
import { InMemoryChatRepository } from '../src/repositories/chatRepo.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';

describe('Phase 5 — Fan Chat, Rate Limiting & AI Moderation', () => {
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

  it('enforces exact 5-per-10-seconds sliding window rate limiting', async () => {
    const limiter = new InMemorySlidingWindowRateLimiter(5, 10_000);
    const baseTime = 1_000_000;

    for (let i = 0; i < 5; i += 1) {
      const decision = await limiter.consume('user-1', baseTime + i * 500);
      expect(decision.allowed).toBe(true);
    }

    const blocked = await limiter.consume('user-1', baseTime + 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Different user has independent quota
    const otherUser = await limiter.consume('user-2', baseTime + 3000);
    expect(otherUser.allowed).toBe(true);

    // After first request ages past 10s window, 1 slot opens
    const reopened = await limiter.consume('user-1', baseTime + 10_001);
    expect(reopened.allowed).toBe(true);
  });

  it('broadcasts valid chat via WS, blocks abuse with 422, and rate-limits at 429', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();

    const mockLlm: LlmClient = {
      provider: 'mock-test',
      isConfigured: () => true,
      generateText: async ({ userPrompt }) => {
        if (userPrompt.toLowerCase().includes('loser scammer')) {
          return JSON.stringify({
            allowed: false,
            reason: 'Harassment detected by AI',
          });
        }
        return JSON.stringify({ allowed: true });
      },
    };

    const bundle = createMatchServer(
      {
        userRepo,
        matchRepo,
        predictionRepo,
        chatRepo,
        llmClient: mockLlm,
        moderationService: new HybridModerationService(mockLlm),
      },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;

    const pass = crypto.randomBytes(12).toString('hex');
    const signupRes = await request(bundle.app)
      .post('/api/auth/signup')
      .send({ email: 'chatter@example.com', password: pass, name: 'Neha' });
    const token = signupRes.body.token as string;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    activeSockets.push(ws);
    const receivedChat: string[] = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as WsMessage;
      if (msg.type === 'chat') {
        receivedChat.push(msg.message.text);
      }
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    // Unauthenticated rejected
    const unauth = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .send({ text: 'Go India!' });
    expect(unauth.status).toBe(401);

    // Deterministic abuse blocked with 422
    const profane = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'You are an asshole' });
    expect(profane.status).toBe(422);

    // AI-flagged abuse blocked with 422
    const aiBlocked = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'This player is a loser scammer' });
    expect(aiBlocked.status).toBe(422);
    expect(aiBlocked.body.reason).toContain('Harassment');

    // Allowed messages (remaining 3 slots out of 5 in window since 2 attempts counted!)
    const ok1 = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'What a cover drive by Kohli!' });
    expect(ok1.status).toBe(201);

    const ok2 = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Need 12 runs from this over' });
    expect(ok2.status).toBe(201);

    const ok3 = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Bumrah yorker incoming!' });
    expect(ok3.status).toBe(201);

    // 6th message within 10s returns 429 with Retry-After
    const rateLimited = await request(bundle.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Too fast!' });
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.headers['retry-after']).toBeDefined();

    // Verify history only contains the 3 approved messages and WS received all 3
    const historyRes = await request(bundle.app).get('/api/matches/demo/chat');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.messages).toHaveLength(3);

    await new Promise((r) => setTimeout(r, 30));
    expect(receivedChat).toEqual([
      'What a cover drive by Kohli!',
      'Need 12 runs from this over',
      'Bumrah yorker incoming!',
    ]);
  });
});
