import type { AddressInfo } from 'node:net';
import type { WsMessage } from '@krikbuzz/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { InMemoryChatRepository } from '../src/repositories/chatRepo.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemorySummaryRepository } from '../src/repositories/summaryRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';
import { LocalEventPubSub } from '../src/ws/pubsub.js';

describe('Phase 8 — Multi-Instance WS Scale-Out (G1) & Innings Summary (G2)', () => {
  const activeBundles: MatchServerBundle[] = [];
  const activeSockets: WebSocket[] = [];
  const activePubSubs: LocalEventPubSub[] = [];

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
    for (const ps of activePubSubs.splice(0)) {
      await ps.close();
    }
  });

  it('fans out balls across 2 independent WS server instances via Pub/Sub (G1)', async () => {
    const pubsub = new LocalEventPubSub();
    activePubSubs.push(pubsub);

    // Shared DB layer simulated across Instance A and Instance B
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();
    const summaryRepo = new InMemorySummaryRepository();

    const instanceA = createMatchServer(
      { userRepo, matchRepo, predictionRepo, chatRepo, summaryRepo },
      { heartbeatIntervalMs: 0, pubsub, instanceId: 'instance-a' },
    );
    const instanceB = createMatchServer(
      { userRepo, matchRepo, predictionRepo, chatRepo, summaryRepo },
      { heartbeatIntervalMs: 0, pubsub, instanceId: 'instance-b' },
    );
    activeBundles.push(instanceA, instanceB);

    await instanceA.wsHub.initPubSub();
    await instanceB.wsHub.initPubSub();

    await new Promise<void>((resolve) => instanceA.server.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => instanceB.server.listen(0, '127.0.0.1', resolve));

    const portA = (instanceA.server.address() as AddressInfo).port;
    const portB = (instanceB.server.address() as AddressInfo).port;

    const clientOnA = new WebSocket(`ws://127.0.0.1:${portA}/ws?matchId=demo&since=0`);
    const clientOnB = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=0`);
    activeSockets.push(clientOnA, clientOnB);

    const receivedA: number[] = [];
    const receivedB: number[] = [];

    const waitForBall = (
      ws: WebSocket,
      bucket: number[],
      targetCount: number,
    ): Promise<void> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Timed out waiting for ${targetCount} balls`)),
          3000,
        );
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as WsMessage;
          if (msg.type === 'ball') {
            bucket.push(msg.seq);
            if (bucket.length >= targetCount) {
              clearTimeout(timer);
              resolve();
            }
          }
        });
      });

    const waitSynced = (ws: WebSocket): Promise<void> =>
      new Promise((resolve) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as WsMessage;
          if (msg.type === 'sync_complete') resolve();
        });
      });

    await Promise.all([waitSynced(clientOnA), waitSynced(clientOnB)]);

    const doneA = waitForBall(clientOnA, receivedA, 2);
    const doneB = waitForBall(clientOnB, receivedB, 2);

    // Simulate balls on Instance A ONLY -> Instance B's WS client must receive them via Pub/Sub!
    await instanceA.simulator.stepOnce('demo', {
      runsBatter: 4,
      extraType: null,
      isWicket: false,
    });
    await instanceA.simulator.stepOnce('demo', {
      runsBatter: 6,
      extraType: null,
      isWicket: false,
    });

    await Promise.all([doneA, doneB]);
    expect(receivedA).toEqual([1, 2]);
    expect(receivedB).toEqual([1, 2]);
  });

  it('generates and broadcasts a 3-highlight AI innings summary when an innings ends (G2)', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository(false);
    await matchRepo.upsertMatch({
      id: 'one-over',
      title: 'IND vs AUS — 1 Over Blitz',
      teamA: 'India',
      teamB: 'Australia',
      status: 'live',
      currentInnings: 1,
      targetRuns: null,
      oversLimit: 1,
    });
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const chatRepo = new InMemoryChatRepository();
    const summaryRepo = new InMemorySummaryRepository();

    const bundle = createMatchServer(
      { userRepo, matchRepo, predictionRepo, chatRepo, summaryRepo },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);

    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=one-over&since=0`);
    activeSockets.push(ws);

    const gotSummary = new Promise<Extract<WsMessage, { type: 'innings_summary' }>>(
      (resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Summary timeout')), 3000);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as WsMessage;
          if (msg.type === 'innings_summary') {
            clearTimeout(t);
            resolve(msg);
          }
        });
      },
    );

    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    // Bowl 6 legal balls to end Innings 1
    for (let i = 0; i < 6; i += 1) {
      await bundle.simulator.stepOnce('one-over', {
        runsBatter: i === 0 ? 4 : 1,
        extraType: null,
        isWicket: false,
      });
    }

    const summaryMsg = await gotSummary;
    expect(summaryMsg.summary.innings).toBe(1);
    expect(summaryMsg.summary.summary).toContain('India');
    expect(summaryMsg.summary.summary).toContain('9/0');
    expect(summaryMsg.summary.highlights).toHaveLength(3);

    const restRes = await request(bundle.app).get('/api/matches/one-over/summaries');
    expect(restRes.status).toBe(200);
    expect(restRes.body.summaries).toHaveLength(1);
    expect(restRes.body.summaries[0].highlights).toHaveLength(3);
  });
});
