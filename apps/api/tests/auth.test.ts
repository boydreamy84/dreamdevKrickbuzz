import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/crypto.js';
import { signJwt, verifyJwt } from '../src/auth/jwt.js';
import { InMemoryMatchRepository } from '../src/repositories/matchRepo.js';
import { InMemoryPredictionRepository } from '../src/repositories/predictionRepo.js';
import { InMemoryUserRepository } from '../src/repositories/userRepo.js';

function randomSecretOrPass(): string {
  return crypto.randomBytes(12).toString('hex');
}

describe('Phase 1 — Auth, JWT & Server-Side RBAC', () => {
  it('signs up a fan, returns token + public user, and ignores client-supplied admin role', async () => {
    const userRepo = new InMemoryUserRepository();
    const app = createApp({ userRepo });
    const password = randomSecretOrPass();

    const res = await request(app)
      .post('/api/auth/signup')
      .send({
        email: 'ViratFan@Example.com ',
        password,
        name: 'Aarav',
        role: 'admin',
      });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: 'viratfan@example.com',
      name: 'Aarav',
      role: 'fan',
    });
    expect(res.body.user.passwordHash).toBeUndefined();

    const verified = verifyJwt(res.body.token);
    expect(verified?.sub).toBe(res.body.user.id);
    expect(verified?.role).toBe('fan');
  });

  it('rejects duplicate email signup with 409', async () => {
    const userRepo = new InMemoryUserRepository();
    const app = createApp({ userRepo });
    const password = randomSecretOrPass();

    await request(app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password,
      name: 'First',
    });

    const dup = await request(app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password,
      name: 'Second',
    });

    expect(dup.status).toBe(409);
  });

  it('logs in valid user and rejects invalid credentials with 401', async () => {
    const userRepo = new InMemoryUserRepository();
    const app = createApp({ userRepo });
    const password = randomSecretOrPass();

    await request(app).post('/api/auth/signup').send({
      email: 'fan1@example.com',
      password,
      name: 'Priya',
    });

    const badPass = await request(app).post('/api/auth/login').send({
      email: 'fan1@example.com',
      password: 'wrong-password-123',
    });
    expect(badPass.status).toBe(401);

    const unknownUser = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password,
    });
    expect(unknownUser.status).toBe(401);

    const ok = await request(app).post('/api/auth/login').send({
      email: 'fan1@example.com',
      password,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('fan1@example.com');
    expect(typeof ok.body.token).toBe('string');
  });

  it('enforces Bearer auth on /api/auth/me and rejects tampered or expired tokens', async () => {
    const userRepo = new InMemoryUserRepository();
    const app = createApp({ userRepo });
    const password = randomSecretOrPass();

    const noToken = await request(app).get('/api/auth/me');
    expect(noToken.status).toBe(401);

    const signup = await request(app).post('/api/auth/signup').send({
      email: 'me@example.com',
      password,
      name: 'Rohan',
    });
    const token: string = signup.body.token;

    const okMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(okMe.status).toBe(200);
    expect(okMe.body.user.email).toBe('me@example.com');

    // Tamper signature
    const tampered = `${token.slice(0, -4)}aaaa`;
    const tamperedRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tampered}`);
    expect(tamperedRes.status).toBe(401);

    // Expired token
    const expired = signJwt(
      {
        sub: signup.body.user.id,
        email: 'me@example.com',
        name: 'Rohan',
        role: 'fan',
      },
      '0s',
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expired}`);
    expect(expiredRes.status).toBe(401);
  });

  it('enforces admin-only RBAC on POST /api/matches/:id/simulate', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const predictionRepo = new InMemoryPredictionRepository(userRepo);
    const app = createApp({ userRepo, matchRepo, predictionRepo });
    const fanPass = randomSecretOrPass();
    const adminPass = randomSecretOrPass();

    // Unauthenticated -> 401
    const unauth = await request(app).post('/api/matches/demo/simulate').send({});
    expect(unauth.status).toBe(401);

    // Fan -> 403
    const fanRes = await request(app).post('/api/auth/signup').send({
      email: 'regularfan@example.com',
      password: fanPass,
      name: 'Fan User',
    });
    const fanToken: string = fanRes.body.token;

    const fanSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanSim.status).toBe(403);

    // Even if someone crafts a token claiming admin for a fan user in DB, server DB role wins -> 403
    const forgedAdminClaim = signJwt({
      sub: fanRes.body.user.id,
      email: 'regularfan@example.com',
      name: 'Fan User',
      role: 'admin',
    });
    const forgedRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${forgedAdminClaim}`)
      .send({});
    expect(forgedRes.status).toBe(403);

    // Real server-side admin -> 200
    const adminRecord = await userRepo.createUser({
      email: 'matchadmin@example.com',
      passwordHash: await hashPassword(adminPass),
      name: 'Match Admin',
      role: 'admin',
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: adminRecord.email,
      password: adminPass,
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const adminSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({});
    expect(adminSim.status).toBe(200);
    expect(adminSim.body.matchId).toBe('demo');
  });
});
