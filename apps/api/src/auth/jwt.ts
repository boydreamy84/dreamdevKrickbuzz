import crypto from 'node:crypto';
import type { Role } from '@krikbuzz/shared';
import { env } from '../config/env.js';

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function parseExpiresInSeconds(spec: string): number {
  const trimmed = spec.trim();
  const match = /^(\d+)([smhd])?$/.exec(trimmed);
  if (!match) {
    return 7 * 24 * 60 * 60;
  }
  const value = Number(match[1]);
  const unit = match[2] ?? 's';
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  };
  return value * (multipliers[unit] ?? 1);
}

/**
 * Signs an HS256 JWT using strictly the secret loaded from `.env` (`env.JWT_SECRET`).
 */
export function signJwt(
  claims: Omit<JwtPayload, 'iat' | 'exp'>,
  expiresIn: string = env.JWT_EXPIRES_IN,
  secret: string = env.JWT_SECRET,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: JwtPayload = {
    ...claims,
    iat: now,
    exp: now + parseExpiresInSeconds(expiresIn),
  };

  const headerSegment = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadSegment = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 JWT signature (constant-time) and checks expiration.
 */
export function verifyJwt(
  token: string,
  secret: string = env.JWT_SECRET,
): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    return null;
  }

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest();

  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(signatureSegment, 'base64url');
  } catch {
    return null;
  }

  if (expectedSig.length !== actualSig.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }

  try {
    const header = JSON.parse(base64UrlDecode(headerSegment)) as { alg?: string };
    if (header.alg !== 'HS256') {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(payloadSegment)) as JwtPayload;
    if (
      !payload.sub ||
      !payload.email ||
      !payload.role ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
