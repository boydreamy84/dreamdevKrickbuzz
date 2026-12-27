import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { closePool } from './db/pool.js';
import { runSeed } from './db/seed.js';
import { createMatchServer } from './serverFactory.js';
import { RedisEventPubSub } from './ws/pubsub.js';

const redisPubSub = env.REDIS_URL ? new RedisEventPubSub(env.REDIS_URL) : undefined;

const { server, matchRepo, simulator, wsHub } = createMatchServer(
  {},
  { pubsub: redisPubSub },
);

async function bootstrap(): Promise<void> {
  if (env.NODE_ENV === 'production' || process.env.RUN_MIGRATIONS_ON_BOOT === 'true') {
    try {
      await runMigrations();
      await runSeed();
    } catch (err) {
      console.error('Boot migration/seed failed:', err);
    }
  }

  if (redisPubSub) {
    try {
      await redisPubSub.connect();
      await wsHub.initPubSub();
      console.log('Redis Pub/Sub connected for multi-instance WebSocket scaling');
    } catch (err) {
      console.warn('Redis Pub/Sub unavailable; continuing in single-instance mode:', err);
    }
  }

  if (env.SIMULATOR_ENABLED) {
    try {
      await matchRepo.ensureDemoMatch();
      simulator.start('demo');
      console.log(
        `Demo ball simulator active (interval <= ${Math.min(env.SIMULATOR_INTERVAL_MS, 3000)}ms)`,
      );
    } catch (err) {
      console.error('Failed to start demo simulator:', err);
    }
  }
}

server.listen(env.PORT, () => {
  console.log(`dreamdevKrickbuzz API listening on http://localhost:${env.PORT}`);
  void bootstrap();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down...`);
  simulator.stop();
  await wsHub.close();
  if (redisPubSub) {
    await redisPubSub.close().catch(() => undefined);
  }
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
