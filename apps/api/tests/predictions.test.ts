import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { WsMessage } from '@krikbuzz/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { runsToBucket, scorePrediction } from '../src/domain/predictions.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';

describe('Phase 4 — Over Predictions & Live Leaderboard', () => {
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

  it('computes buckets and 10 / 3 / 0 prediction scoring rules accurately', () => {
    expect(runsToBucket(0)).toBe('0-5');
    expect(runsToBucket(5)).toBe('0-5');
    expect(runsToBucket(6)).toBe('6-10');
    expect(runsToBucket(10)).toBe('6-10');
    expect(runsToBucket(11)).toBe('11+');
    expect(runsToBucket(24)).toBe('11+');

    expect(scorePrediction('0-5', '0-5')).toBe(10);
    expect(scorePrediction('6-10', '6-10')).toBe(10);
    expect(scorePrediction('11+', '11+')).toBe(10);

    expect(scorePrediction('0-5', '6-10')).toBe(3);
    expect(scorePrediction('6-10', '0-5')).toBe(3);
    expect(scorePrediction('6-10', '11+')).toBe(3);
    expect(scorePrediction('11+', '6-10')).toBe(3);

    expect(scorePrediction('0-5', '11+')).toBe(0);
    expect(scorePrediction('11+', '0-5')).toBe(0);
  });

  it('enforces over locking, prevents double predictions, scores after over, and broadcasts leaderboard', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const bundle = createMatchServer(
      { userRepo, matchRepo, predictionRepo },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;

    const createFan = async (email: string, name: string) => {
      const password = crypto.randomBytes(12).toString('hex');
      const res = await request(bundle.app)
        .post('/api/auth/signup')
        .send({ email, password, name });
      return res.body.token as string;
    };

    const tokenA = await createFan('fana@example.com', 'Aarav');
    const tokenB = await createFan('fanb@example.com', 'Bina');
    const tokenC = await createFan('fanc@example.com', 'Chirag');

    // Unauthenticated prediction rejected
    const unauth = await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(unauth.status).toBe(401);

    // Invalid bucket rejected
    const invalidBucket = await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 0, bucket: '15+' });
    expect(invalidBucket.status).toBe(400);

    // Connect WS listener to verify live leaderboard broadcast
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    activeSockets.push(ws);
    const wsMessages: WsMessage[] = [];
    ws.on('message', (data) => {
      wsMessages.push(JSON.parse(data.toString()) as WsMessage);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    // Fans submit predictions for Over 0 before it starts
    const pA0 = await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(pA0.status).toBe(201);

    // Double prediction for same fan & over blocked with 409
    const dupA0 = await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 0, bucket: '11+' });
    expect(dupA0.status).toBe(409);

    await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });

    // Start Over 0 with 1st delivery (wide -> 1 extra run) -> Over 0 is now LOCKED
    await bundle.simulator.stepOnce('demo', {
      runsBatter: 0,
      runsExtras: 1,
      extraType: 'wide',
      isWicket: false,
    });

    const lateC0 = await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(lateC0.status).toBe(409);

    // Over 1 is still open while Over 0 is in progress
    await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '11+' });

    await request(bundle.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    // Complete Over 0 with 6 legal deliveries totaling 1 (wide) + 7 = 8 runs ('6-10' bucket)
    await bundle.simulator.stepOnce('demo', { runsBatter: 4, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 2, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });

    // Mid-over 0 check: still 5 legal balls, shouldn't be scored yet
    const preFinishLb = await request(bundle.app).get('/api/matches/demo/leaderboard');
    expect(preFinishLb.body.leaderboard.every((e: { totalPoints: number }) => e.totalPoints === 0)).toBe(true);

    // 6th legal ball finishes Over 0 -> Aarav gets 10 (6-10), Bina gets 3 (0-5)
    await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });

    // Complete Over 1 with 6 legal balls totaling 2 runs ('0-5' bucket) -> Bina gets +10 (13), Aarav gets +0 (10)
    await bundle.simulator.stepOnce('demo', { runsBatter: 2, extraType: null, isWicket: false });
    for (let i = 0; i < 5; i += 1) {
      await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });
    }

    const lbRes = await request(bundle.app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      {
        userId: expect.any(String),
        name: 'Bina',
        totalPoints: 13,
        predictionsCount: 2,
        exactHits: 1,
        rank: 1,
      },
      {
        userId: expect.any(String),
        name: 'Aarav',
        totalPoints: 10,
        predictionsCount: 2,
        exactHits: 1,
        rank: 2,
      },
    ]);

    const myRes = await request(bundle.app)
      .get('/api/matches/demo/predictions/me')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(myRes.status).toBe(200);
    expect(myRes.body.predictions).toHaveLength(2);
    expect(myRes.body.predictions[0]).toMatchObject({ over: 0, scored: true, pointsAwarded: 3 });
    expect(myRes.body.predictions[1]).toMatchObject({ over: 1, scored: true, pointsAwarded: 10 });

    // Verify WS received leaderboard updates
    await new Promise((r) => setTimeout(r, 30));
    const lbMsgs = wsMessages.filter((m) => m.type === 'leaderboard');
    expect(lbMsgs.length).toBeGreaterThanOrEqual(2);
  });
});
