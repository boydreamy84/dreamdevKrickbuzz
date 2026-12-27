import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../auth/crypto.js';
import { env } from '../config/env.js';
import { PgUserRepository } from '../repositories/userRepo.js';
import { closePool, getPool } from './pool.js';

export async function runSeed(): Promise<void> {
  const userRepo = new PgUserRepository(getPool());
  let seeded = 0;

  if (env.SEED_ADMIN_EMAIL && env.SEED_ADMIN_PASSWORD) {
    const passwordHash = await hashPassword(env.SEED_ADMIN_PASSWORD);
    const admin = await userRepo.upsertSeedUser({
      email: env.SEED_ADMIN_EMAIL,
      passwordHash,
      name: 'Match Admin',
      role: 'admin',
    });
    console.log(`Seeded admin account: ${admin.email} (${admin.id})`);
    seeded += 1;
  } else {
    console.log('Skipping admin seed (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set in .env).');
  }

  if (env.SEED_FAN_EMAIL && env.SEED_FAN_PASSWORD) {
    const passwordHash = await hashPassword(env.SEED_FAN_PASSWORD);
    const fan = await userRepo.upsertSeedUser({
      email: env.SEED_FAN_EMAIL,
      passwordHash,
      name: 'Demo Fan',
      role: 'fan',
    });
    console.log(`Seeded fan account: ${fan.email} (${fan.id})`);
    seeded += 1;
  } else {
    console.log('Skipping fan seed (SEED_FAN_EMAIL / SEED_FAN_PASSWORD not set in .env).');
  }

  if (seeded === 0) {
    console.log('No seed accounts configured in .env.');
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  runSeed()
    .then(() => closePool())
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await closePool();
      process.exit(1);
    });
}
