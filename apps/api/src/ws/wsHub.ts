import crypto from 'node:crypto';
import type http from 'node:http';
import type { Ball, WsMessage } from '@krikbuzz/shared';
import { WebSocket, WebSocketServer } from 'ws';
import type { MatchRepository } from '../repositories/matchRepo.js';
import type { EventPubSub } from './pubsub.js';

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  state: 'catchingUp' | 'live';
  lastSentSeq: number;
  pendingBuffer: WsMessage[];
  isAlive: boolean;
}

export interface WsHubOptions {
  heartbeatIntervalMs?: number;
  pubsub?: EventPubSub;
  instanceId?: string;
}

interface PubSubEnvelope {
  originId: string;
  matchId: string;
  message: WsMessage;
}

const PUBSUB_CHANNEL = 'krikbuzz:match:events';

/**
 * Room-scoped WebSocket fan-out hub with gapless catch-up buffering
 * and optional multi-instance Pub/Sub replication.
 */
export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientSession>>();
  private readonly heartbeatTimer: NodeJS.Timeout | null = null;
  private readonly instanceId: string;
  private readonly pubsub: EventPubSub | null;
  private unsubscribePubSub: (() => Promise<void>) | null = null;
  private closed = false;

  constructor(
    private readonly matchRepo: MatchRepository,
    options: WsHubOptions = {},
  ) {
    this.wss = new WebSocketServer({ noServer: true });
    this.instanceId = options.instanceId ?? crypto.randomUUID();
    this.pubsub = options.pubsub ?? null;

    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req);
    });

    const heartbeatMs = options.heartbeatIntervalMs ?? 25_000;
    if (heartbeatMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        this.sweepHeartbeats();
      }, heartbeatMs);
      this.heartbeatTimer.unref?.();
    }

    if (this.pubsub) {
      this.initPubSub().catch((err) => {
        console.warn('WsHub pubsub subscribe warning:', err instanceof Error ? err.message : err);
      });
    }
  }

  async initPubSub(): Promise<void> {
    if (!this.pubsub || this.unsubscribePubSub) {
      return;
    }
    this.unsubscribePubSub = await this.pubsub.subscribe(
      PUBSUB_CHANNEL,
      (rawPayload) => {
        if (this.closed) return;
        try {
          const envelope = JSON.parse(rawPayload) as PubSubEnvelope;
          if (envelope.originId === this.instanceId) {
            return;
          }
          this.deliverLocally(envelope.matchId, envelope.message);
        } catch {
          // Ignore malformed pub/sub messages
        }
      },
    );
  }

  attach(server: http.Server): void {
    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });
  }

  getClientCount(matchId?: string): number {
    if (matchId) {
      return this.rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  broadcastBall(matchId: string, ball: Ball): void {
    this.broadcast(matchId, {
      type: 'ball',
      seq: ball.seq,
      matchId,
      ball,
    });
  }

  broadcast(matchId: string, message: WsMessage): void {
    if (this.closed) {
      return;
    }
    this.deliverLocally(matchId, message);

    if (this.pubsub) {
      const envelope: PubSubEnvelope = {
        originId: this.instanceId,
        matchId,
        message,
      };
      void this.pubsub.publish(PUBSUB_CHANNEL, JSON.stringify(envelope)).catch((err) => {
        console.error('PubSub publish failed:', err);
      });
    }
  }

  private deliverLocally(matchId: string, message: WsMessage): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    const serialized = JSON.stringify(message);

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.state === 'catchingUp') {
        client.pendingBuffer.push(message);
        continue;
      }
      if (message.type === 'ball') {
        if (message.seq <= client.lastSentSeq) {
          continue;
        }
        client.lastSentSeq = message.seq;
      }
      client.ws.send(serialized);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }
    if (this.unsubscribePubSub) {
      await this.unsubscribePubSub();
      this.unsubscribePubSub = null;
    }
    for (const room of this.rooms.values()) {
      for (const client of room) {
        client.ws.terminate();
      }
      room.clear();
    }
    this.rooms.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }

  private sweepHeartbeats(): void {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          room.delete(client);
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }

  private async handleConnection(
    ws: WebSocket,
    req: http.IncomingMessage,
  ): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const matchId = url.searchParams.get('matchId')?.trim() || '';
    const rawSince = url.searchParams.get('since');

    if (!matchId) {
      ws.close(1008, 'matchId query parameter is required');
      return;
    }

    let sinceSeq = 0;
    if (rawSince !== null && rawSince !== '') {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        ws.close(1008, 'since query parameter must be a non-negative integer');
        return;
      }
      sinceSeq = parsed;
    }

    const session: ClientSession = {
      ws,
      matchId,
      state: 'catchingUp',
      lastSentSeq: sinceSeq,
      pendingBuffer: [],
      isAlive: true,
    };

    ws.on('pong', () => {
      session.isAlive = true;
    });

    const removeSession = () => {
      const room = this.rooms.get(matchId);
      if (room) {
        room.delete(session);
        if (room.size === 0) {
          this.rooms.delete(matchId);
        }
      }
    };

    ws.on('close', removeSession);
    ws.on('error', removeSession);

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientSession>();
      this.rooms.set(matchId, room);
    }
    room.add(session);

    try {
      const match =
        matchId === 'demo'
          ? await this.matchRepo.ensureDemoMatch()
          : await this.matchRepo.getMatch(matchId);

      if (!match) {
        removeSession();
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1008, 'Match not found');
        }
        return;
      }

      const missedBalls = await this.matchRepo.getBalls(matchId, sinceSeq);
      if (ws.readyState !== WebSocket.OPEN || this.closed) {
        removeSession();
        return;
      }

      for (const ball of missedBalls) {
        if (ball.seq <= session.lastSentSeq) {
          continue;
        }
        const msg: WsMessage = {
          type: 'ball',
          seq: ball.seq,
          matchId,
          ball,
        };
        ws.send(JSON.stringify(msg));
        session.lastSentSeq = ball.seq;
      }

      for (const buffered of session.pendingBuffer) {
        if (ws.readyState !== WebSocket.OPEN) {
          break;
        }
        if (buffered.type === 'ball') {
          if (buffered.seq <= session.lastSentSeq) {
            continue;
          }
          session.lastSentSeq = buffered.seq;
        }
        ws.send(JSON.stringify(buffered));
      }

      session.pendingBuffer = [];
      session.state = 'live';

      if (ws.readyState === WebSocket.OPEN) {
        const syncMsg: WsMessage = {
          type: 'sync_complete',
          matchId,
          lastSeq: session.lastSentSeq,
        };
        ws.send(JSON.stringify(syncMsg));
      }
    } catch (err) {
      console.error('WebSocket catch-up error:', err);
      removeSession();
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Failed to sync match stream');
      }
    }
  }
}
