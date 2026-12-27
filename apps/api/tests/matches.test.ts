import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAppWithContext } from '../src/app.js';
import { hashPassword } from '../src/auth/crypto.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';

describe('Phase 2 — Matches, Sequenced Balls & Simulator', () => {
  it('lists demo match and returns sequenced balls with ?since=<seq>', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const simulator = new MatchSimulator(matchRepo);
    const { app } = createAppWithContext({ userRepo, matchRepo, predictionRepo, simulator });

    const adminPass = crypto.randomBytes(12).toString('hex');
    await userRepo.createUser({
      email: 'sim-admin@example.com',
      passwordHash: await hashPassword(adminPass),
      name: 'Admin',
      role: 'admin',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'sim-admin@example.com',
      password: adminPass,
    });
    const adminToken: string = loginRes.body.token;

    const listRes = await request(app).get('/api/matches');
    expect(listRes.status).toBe(200);
    expect(listRes.body.matches.some((m: { id: string }) => m.id === 'demo')).toBe(true);

    // Simulate 4 balls via admin endpoint
    const simRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 3, runsBatter: 2, extraType: null, isWicket: false });
    expect(simRes.status).toBe(200);
    expect(simRes.body.balls).toHaveLength(3);
    expect(simRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);
    expect(simRes.body.scorecard.innings1.runs).toBe(6);
    expect(simRes.body.scorecard.innings1.overs).toBe('0.3');

    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ runsBatter: 4, extraType: null, isWicket: false });

    const allBallsRes = await request(app).get('/api/matches/demo/balls?since=0');
    expect(allBallsRes.status).toBe(200);
    expect(allBallsRes.body.balls).toHaveLength(4);

    const deltaRes = await request(app).get('/api/matches/demo/balls?since=2');
    expect(deltaRes.status).toBe(200);
    expect(deltaRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([3, 4]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badSince.status).toBe(400);
  });

  it('loops demo match infinitely while preserving strictly increasing seq', async () => {
    const matchRepo = new InMemoryMatchRepository(false);
    await matchRepo.upsertMatch({
      id: 'short-demo',
      title: '1-Over Loop Test',
      teamA: 'India',
      teamB: 'Australia',
      status: 'live',
      currentInnings: 1,
      targetRuns: null,
      oversLimit: 1,
    });
    const simulator = new MatchSimulator(matchRepo);

    const seqs: number[] = [];
    // Step through 1st innings (6 legal balls), 2nd innings (up to 6 legal balls), and into next cycle!
    for (let i = 0; i < 16; i += 1) {
      const res = await simulator.stepOnce('short-demo', {
        runsBatter: 1,
        runsExtras: 0,
        extraType: null,
        isWicket: false,
      });
      seqs.push(res.ball.seq);
    }

    // Every single ball must have strictly increasing seq even after match completion + loop reset
    for (let i = 1; i < seqs.length; i += 1) {
      expect(seqs[i]).toBe(seqs[i - 1] + 1);
    }
    expect(seqs[0]).toBe(1);
    expect(seqs[seqs.length - 1]).toBe(16);
  });
});
