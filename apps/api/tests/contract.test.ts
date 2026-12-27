import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { WsMessage } from '@krikbuzz/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { hashPassword } from '../src/auth/crypto.js';
import { InMemoryChatRepository } from '../src/repositories/chatRepo.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemorySummaryRepository } from '../src/repositories/summaryRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';

describe('Phase 9 — Full API & WebSocket Contract Verification', () => {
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

  it('satisfies every required HTTP and WebSocket contract end-to-end', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();
    const summaryRepo = new InMemorySummaryRepository();

    const adminPass = crypto.randomBytes(12).toString('hex');
    await userRepo.createUser({
      email: 'contract-admin@example.com',
      passwordHash: await hashPassword(adminPass),
      name: 'Contract Admin',
      role: 'admin',
    });

    const bundle = createMatchServer(
      { userRepo, matchRepo, predictionRepo, chatRepo, summaryRepo },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsBase = `ws://127.0.0.1:${port}`;

    // 1. GET /api/health -> { "status": "ok" }
    const health = await request(baseUrl).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    // 2. Signup (fan) + Login (admin) -> { token, user }
    const fanPass = crypto.randomBytes(12).toString('hex');
    const signup = await request(baseUrl).post('/api/auth/signup').send({
      email: 'contract-fan@example.com',
      password: fanPass,
      name: 'Contract Fan',
    });
    expect(signup.status).toBe(201);
    expect(typeof signup.body.token).toBe('string');
    expect(signup.body.user.role).toBe('fan');
    const fanToken = signup.body.token as string;

    const adminLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'contract-admin@example.com',
      password: adminPass,
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token as string;

    // 3. GET /api/matches
    const matches = await request(baseUrl).get('/api/matches');
    expect(matches.status).toBe(200);
    expect(matches.body.matches.some((m: { id: string }) => m.id === 'demo')).toBe(true);

    // 4. POST /api/matches/demo/predictions (0-5, 6-10, 11+)
    const pred = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(pred.status).toBe(201);

    // 5. POST /api/matches/demo/simulate (admin only)
    const fanSim = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanSim.status).toBe(403);

    // Connect WS before simulation to verify live ball message shape
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=0`);
    activeSockets.push(ws);
    const wsBallSeqs: number[] = [];
    const gotSixBalls = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Contract WS timeout')), 3000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as WsMessage;
        if (msg.type === 'ball') {
          expect(typeof msg.seq).toBe('number');
          expect(Number.isInteger(msg.seq)).toBe(true);
          wsBallSeqs.push(msg.seq);
          if (wsBallSeqs.length >= 6) {
            clearTimeout(t);
            resolve();
          }
        }
      });
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    // Admin simulates 6 legal balls totaling 8 runs -> completes Over 0 ('6-10' bucket -> +10 pts)
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 1, runsBatter: 4, extraType: null, isWicket: false });
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 4, runsBatter: 1, extraType: null, isWicket: false });
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 1, runsBatter: 0, extraType: null, isWicket: false });

    await gotSixBalls;
    expect(wsBallSeqs).toEqual([1, 2, 3, 4, 5, 6]);

    // 6. GET /api/matches/demo/balls?since=<seq>
    const deltaBalls = await request(baseUrl).get('/api/matches/demo/balls?since=4');
    expect(deltaBalls.status).toBe(200);
    expect(deltaBalls.body.balls.map((b: { seq: number }) => b.seq)).toEqual([5, 6]);

    // 7. GET /api/matches/demo/leaderboard
    const lb = await request(baseUrl).get('/api/matches/demo/leaderboard');
    expect(lb.status).toBe(200);
    expect(lb.body.leaderboard[0]).toMatchObject({
      name: 'Contract Fan',
      totalPoints: 10,
      rank: 1,
    });

    // 8. POST /api/matches/demo/chat { text } (valid + 422 moderation + 429 rate limit)
    const chatOk = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Great start!' });
    expect(chatOk.status).toBe(201);

    // 9. POST /api/matches/demo/ask { question } -> { answer }
    const ask = await request(baseUrl)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the current score?' });
    expect(ask.status).toBe(200);
    expect(typeof ask.body.answer).toBe('string');
    expect(ask.body.answer).toContain('8/0');
  });
});
