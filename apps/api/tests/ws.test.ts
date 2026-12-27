import type { AddressInfo } from 'node:net';
import type { Ball, WsMessage } from '@krikbuzz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';
import { createMatchServer, type MatchServerBundle } from '../src/serverFactory.js';

interface TestWsClient {
  ws: WebSocket;
  balls: number[];
  messages: WsMessage[];
  waitForSync: () => Promise<void>;
  waitForBallCount: (count: number, timeoutMs?: number) => Promise<void>;
}

function connectTestWs(url: string): TestWsClient {
  const ws = new WebSocket(url);
  const balls: number[] = [];
  const messages: WsMessage[] = [];
  let synced = false;
  const syncWaiters: Array<() => void> = [];
  const countWaiters: Array<{ count: number; resolve: () => void }> = [];

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString()) as WsMessage;
    messages.push(msg);

    if (msg.type === 'ball') {
      balls.push(msg.seq);
      for (let i = countWaiters.length - 1; i >= 0; i -= 1) {
        if (balls.length >= countWaiters[i].count) {
          countWaiters[i].resolve();
          countWaiters.splice(i, 1);
        }
      }
    } else if (msg.type === 'sync_complete') {
      synced = true;
      while (syncWaiters.length > 0) {
        syncWaiters.shift()?.();
      }
    }
  });

  const waitForSync = (): Promise<void> => {
    if (synced) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS sync timeout')), 5000);
      syncWaiters.push(() => {
        clearTimeout(t);
        resolve();
      });
    });
  };

  const waitForBallCount = (count: number, timeoutMs = 5000): Promise<void> => {
    if (balls.length >= count) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(
        () => reject(new Error(`Timed out waiting for ${count} balls (got ${balls.length})`)),
        timeoutMs,
      );
      countWaiters.push({
        count,
        resolve: () => {
          clearTimeout(t);
          resolve();
        },
      });
    });
  };

  return { ws, balls, messages, waitForSync, waitForBallCount };
}

describe('Phase 3 — WebSocket Hub & Gapless Reconnect Replay', () => {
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

  async function startTestServer(matchRepo = new InMemoryMatchRepository()) {
    const userRepo = new InMemoryUserRepository();
    const bundle = createMatchServer(
      {
        userRepo,
        matchRepo,
        predictionRepo: new InMemoryPredictionRepository(userRepo),
      },
      { heartbeatIntervalMs: 0 },
    );
    activeBundles.push(bundle);
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const port = (bundle.server.address() as AddressInfo).port;
    return { bundle, baseUrl: `ws://127.0.0.1:${port}` };
  }

  it('replays missed balls since=<seq> in order before streaming live balls', async () => {
    const { bundle, baseUrl } = await startTestServer();

    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 4, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 2, extraType: null, isWicket: false });

    const client = connectTestWs(`${baseUrl}/ws?matchId=demo&since=1`);
    activeSockets.push(client.ws);

    await client.waitForSync();
    expect(client.balls).toEqual([2, 3]);

    await bundle.simulator.stepOnce('demo', { runsBatter: 6, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });
    await client.waitForBallCount(4);

    expect(client.balls).toEqual([2, 3, 4, 5]);
    const ballMessages = client.messages.filter((m) => m.type === 'ball');
    expect(ballMessages.every((m) => m.type === 'ball' && Number.isInteger(m.seq))).toBe(true);
  });

  it('buffers live balls arriving mid-catchup with zero gaps and zero duplicates', async () => {
    const baseRepo = new InMemoryMatchRepository();
    let releaseQuery!: () => void;
    const queryGate = new Promise<void>((resolve) => {
      releaseQuery = resolve;
    });
    let delayNextQuery = false;

    const slowRepo = Object.create(baseRepo) as InMemoryMatchRepository;
    slowRepo.getBalls = async (matchId: string, sinceSeq?: number): Promise<Ball[]> => {
      const result = await baseRepo.getBalls(matchId, sinceSeq);
      if (delayNextQuery) {
        delayNextQuery = false;
        await queryGate;
      }
      return result;
    };

    const { bundle, baseUrl } = await startTestServer(slowRepo);

    // Pre-existing balls: seq 1, 2, 3
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });

    delayNextQuery = true;
    const client = connectTestWs(`${baseUrl}/ws?matchId=demo&since=1`);
    activeSockets.push(client.ws);

    // Wait briefly so WS handler enters catchingUp & hits the paused getBalls query
    await new Promise((r) => setTimeout(r, 40));

    // Emit seq 4 while DB catch-up query is still in flight
    await bundle.simulator.stepOnce('demo', { runsBatter: 6, extraType: null, isWicket: false });

    // Unblock DB query and ensure catch-up + buffer flush deduplicate cleanly
    releaseQuery();
    await client.waitForSync();
    await client.waitForBallCount(3);

    expect(client.balls).toEqual([2, 3, 4]);
  });

  it('fans out balls to 50 concurrent clients within < 1s and supports reconnect replay', async () => {
    const { bundle, baseUrl } = await startTestServer();
    const CLIENT_COUNT = 50;

    const clients: TestWsClient[] = [];
    for (let i = 0; i < CLIENT_COUNT; i += 1) {
      const c = connectTestWs(`${baseUrl}/ws?matchId=demo&since=0`);
      activeSockets.push(c.ws);
      clients.push(c);
    }

    await Promise.all(clients.map((c) => c.waitForSync()));
    expect(bundle.wsHub.getClientCount('demo')).toBe(CLIENT_COUNT);

    // Emit 2 live balls and measure fan-out latency across all 50 clients
    const t0 = performance.now();
    await bundle.simulator.stepOnce('demo', { runsBatter: 4, extraType: null, isWicket: false });
    await Promise.all(clients.map((c) => c.waitForBallCount(1)));
    const firstBallMs = performance.now() - t0;

    const t1 = performance.now();
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await Promise.all(clients.map((c) => c.waitForBallCount(2)));
    const secondBallMs = performance.now() - t1;

    expect(firstBallMs).toBeLessThan(1000);
    expect(secondBallMs).toBeLessThan(1000);

    for (const c of clients) {
      expect(c.balls).toEqual([1, 2]);
    }

    // Disconnect 5 clients at seq 2, emit 3 balls while offline, then reconnect with since=2
    const dropped = clients.slice(0, 5);
    await Promise.all(
      dropped.map(
        (c) =>
          new Promise<void>((resolve) => {
            c.ws.once('close', () => resolve());
            c.ws.close();
          }),
      ),
    );

    await bundle.simulator.stepOnce('demo', { runsBatter: 0, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 6, extraType: null, isWicket: false });
    await bundle.simulator.stepOnce('demo', { runsBatter: 2, extraType: null, isWicket: false });

    // Remaining 45 online clients received [1, 2, 3, 4, 5]
    await Promise.all(clients.slice(5).map((c) => c.waitForBallCount(5)));

    // Reconnect the 5 dropped clients with since=2
    const reconnected = dropped.map(() => {
      const c = connectTestWs(`${baseUrl}/ws?matchId=demo&since=2`);
      activeSockets.push(c.ws);
      return c;
    });

    await Promise.all(reconnected.map((c) => c.waitForSync()));
    for (const c of reconnected) {
      expect(c.balls).toEqual([3, 4, 5]);
    }

    // Emit live seq 6 -> all 50 (45 staying + 5 reconnected) receive seq 6
    await bundle.simulator.stepOnce('demo', { runsBatter: 1, extraType: null, isWicket: false });
    await Promise.all([
      ...clients.slice(5).map((c) => c.waitForBallCount(6)),
      ...reconnected.map((c) => c.waitForBallCount(4)),
    ]);

    for (const c of reconnected) {
      expect(c.balls).toEqual([3, 4, 5, 6]);
    }
  });
});
