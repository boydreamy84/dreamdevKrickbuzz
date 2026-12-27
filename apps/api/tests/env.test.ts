import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

describe('Environment strictness', () => {
  const originalJwt = process.env.JWT_SECRET;
  const originalDb = process.env.DATABASE_URL;

  afterEach(() => {
    process.env.JWT_SECRET = originalJwt;
    process.env.DATABASE_URL = originalDb;
  });

  it('throws when JWT_SECRET is missing', () => {
    delete process.env.JWT_SECRET;
    expect(() => loadEnv()).toThrow(/JWT_SECRET/);
  });

  it('throws when DATABASE_URL is missing', () => {
    delete process.env.DATABASE_URL;
    expect(() => loadEnv()).toThrow(/DATABASE_URL/);
  });
});
