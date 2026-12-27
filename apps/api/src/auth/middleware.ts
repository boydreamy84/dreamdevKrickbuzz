import type { Role, UserPublic } from '@krikbuzz/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { toPublicUser, type UserRepository } from '../repositories/userRepo.js';
import { verifyJwt } from './jwt.js';

export interface AuthenticatedRequest extends Request {
  user?: UserPublic;
}

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

/**
 * Verifies the Bearer JWT and hydrates `req.user` from the authoritative UserRepository
 * so server-side role changes or deletions take effect immediately.
 */
export function requireAuth(userRepo: UserRepository): RequestHandler {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const payload = verifyJwt(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }

    try {
      const user = await userRepo.findById(payload.sub);
      if (!user) {
        res.status(401).json({ error: 'User account not found' });
        return;
      }
      req.user = toPublicUser(user);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Server-side RBAC guard. Must be mounted after `requireAuth`.
 */
export function requireRole(...allowedRoles: Role[]): RequestHandler {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient role permissions' });
      return;
    }
    next();
  };
}
