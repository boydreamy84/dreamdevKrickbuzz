import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config();

const emptyToUndefined = (v: unknown): unknown =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

const optionalString = () => z.preprocess(emptyToUndefined, z.string().optional());

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL must be set in .env'),
  REDIS_URL: optionalString(),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET (at least 16 characters) must be set in .env'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).default(2500),
  AI_PROVIDER: z.enum(['gemini', 'groq', 'openrouter', 'mock']).default('mock'),
  GEMINI_API_KEY: optionalString(),
  GROQ_API_KEY: optionalString(),
  OPENROUTER_API_KEY: optionalString(),
  AI_MODEL: z.string().default('gemini-2.5-flash'),
  SEED_ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  SEED_ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  SEED_FAN_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  SEED_FAN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid or missing environment configuration (.env):\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
