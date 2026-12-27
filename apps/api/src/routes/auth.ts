import type { AuthResponse } from '@krikbuzz/shared';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/crypto.js';
import { signJwt } from '../auth/jwt.js';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import {
  DuplicateEmailError,
  toPublicUser,
  type UserRepository,
} from '../repositories/userRepo.js';

const signupSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().trim().min(1, 'Name is required').max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter(userRepo: UserRepository): Router {
  const router = Router();

  router.post('/signup', async (req, res: Response, next) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    try {
      const passwordHash = await hashPassword(parsed.data.password);
      // Security: always enforce `'fan'` role on public signup regardless of request body.
      const created = await userRepo.createUser({
        email: parsed.data.email,
        passwordHash,
        name: parsed.data.name,
        role: 'fan',
      });

      const user = toPublicUser(created);
      const token = signJwt({
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });

      const body: AuthResponse = { token, user };
      res.status(201).json(body);
    } catch (err) {
      if (err instanceof DuplicateEmailError) {
        res.status(409).json({ error: 'Email is already registered' });
        return;
      }
      next(err);
    }
  });

  router.post('/login', async (req, res: Response, next) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    try {
      const found = await userRepo.findByEmail(parsed.data.email);
      if (!found) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, found.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const user = toPublicUser(found);
      const token = signJwt({
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });

      const body: AuthResponse = { token, user };
      res.status(200).json(body);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth(userRepo), (req: AuthenticatedRequest, res: Response) => {
    res.status(200).json({ user: req.user });
  });

  return router;
}
