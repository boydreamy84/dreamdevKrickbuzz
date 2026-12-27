import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';

export interface EventPubSub {
  publish(channel: string, payload: string): Promise<void>;
  subscribe(channel: string, handler: (payload: string) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/**
 * In-process EventEmitter pub/sub implementing the same contract as RedisEventPubSub.
 * Ideal for local single-node mode and multi-instance unit/integration tests.
 */
export class LocalEventPubSub implements EventPubSub {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  async publish(channel: string, payload: string): Promise<void> {
    this.emitter.emit(channel, payload);
  }

  async subscribe(
    channel: string,
    handler: (payload: string) => void,
  ): Promise<() => Promise<void>> {
    this.emitter.on(channel, handler);
    return async () => {
      this.emitter.off(channel, handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

/**
 * Redis Pub/Sub adapter (ioredis) for horizontal WebSocket hub scaling across 2+ API instances.
 */
export class RedisEventPubSub implements EventPubSub {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly handlers = new Map<string, Set<(payload: string) => void>>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.sub = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });

    this.pub.on('error', (err) => {
      console.warn('Redis pub error:', err.message);
    });
    this.sub.on('error', (err) => {
      console.warn('Redis sub error:', err.message);
    });

    this.sub.on('message', (channel: string, message: string) => {
      const set = this.handlers.get(channel);
      if (!set) return;
      for (const fn of set) {
        fn(message);
      }
    });
  }

  async connect(): Promise<void> {
    const tasks: Array<Promise<unknown>> = [];
    if (this.pub.status === 'wait') tasks.push(this.pub.connect());
    if (this.sub.status === 'wait') tasks.push(this.sub.connect());
    await Promise.all(tasks);
  }

  async publish(channel: string, payload: string): Promise<void> {
    await this.pub.publish(channel, payload);
  }

  async subscribe(
    channel: string,
    handler: (payload: string) => void,
  ): Promise<() => Promise<void>> {
    let set = this.handlers.get(channel);
    const isNewChannel = !set;
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(handler);
    if (isNewChannel) {
      await this.sub.subscribe(channel);
    }

    return async () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        await this.sub.unsubscribe(channel);
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await Promise.all([this.pub.quit(), this.sub.quit()]);
  }
}
