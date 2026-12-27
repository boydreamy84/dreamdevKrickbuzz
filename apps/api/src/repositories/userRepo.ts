import crypto from 'node:crypto';
import type { Role, UserPublic } from '@krikbuzz/shared';
import type { Pool } from 'pg';

export interface UserRecord extends UserPublic {
  passwordHash: string;
  createdAt: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  createUser(input: CreateUserInput): Promise<UserRecord>;
  upsertSeedUser(input: CreateUserInput): Promise<UserRecord>;
}

export function toPublicUser(user: UserRecord): UserPublic {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export class DuplicateEmailError extends Error {
  constructor(email: string) {
    super(`Email already registered: ${email}`);
    this.name = 'DuplicateEmailError';
  }
}

interface PgUserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: Role;
  created_at: Date | string;
}

function mapPgRow(row: PgUserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export class PgUserRepository implements UserRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const res = await this.pool.query<PgUserRow>(
      'SELECT id, email, password_hash, name, role, created_at FROM users WHERE email = $1',
      [normalized],
    );
    return res.rows[0] ? mapPgRow(res.rows[0]) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query<PgUserRow>(
      'SELECT id, email, password_hash, name, role, created_at FROM users WHERE id = $1',
      [id],
    );
    return res.rows[0] ? mapPgRow(res.rows[0]) : null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const id = crypto.randomUUID();
    try {
      const res = await this.pool.query<PgUserRow>(
        `INSERT INTO users (id, email, password_hash, name, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, password_hash, name, role, created_at`,
        [id, normalizedEmail, input.passwordHash, input.name.trim(), input.role],
      );
      return mapPgRow(res.rows[0]);
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        throw new DuplicateEmailError(normalizedEmail);
      }
      throw err;
    }
  }

  async upsertSeedUser(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const id = crypto.randomUUID();
    const res = await this.pool.query<PgUserRow>(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             name = EXCLUDED.name,
             role = EXCLUDED.role
       RETURNING id, email, password_hash, name, role, created_at`,
      [id, normalizedEmail, input.passwordHash, input.name.trim(), input.role],
    );
    return mapPgRow(res.rows[0]);
  }
}

export class InMemoryUserRepository implements UserRepository {
  private readonly usersById = new Map<string, UserRecord>();
  private readonly idByEmail = new Map<string, string>();

  async findByEmail(email: string): Promise<UserRecord | null> {
    const id = this.idByEmail.get(email.trim().toLowerCase());
    return id ? (this.usersById.get(id) ?? null) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.usersById.get(id) ?? null;
  }

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.idByEmail.has(normalizedEmail)) {
      throw new DuplicateEmailError(normalizedEmail);
    }
    const record: UserRecord = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      name: input.name.trim(),
      role: input.role,
      createdAt: new Date().toISOString(),
    };
    this.usersById.set(record.id, record);
    this.idByEmail.set(normalizedEmail, record.id);
    return record;
  }

  async upsertSeedUser(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.findByEmail(normalizedEmail);
    if (existing) {
      const updated: UserRecord = {
        ...existing,
        passwordHash: input.passwordHash,
        name: input.name.trim(),
        role: input.role,
      };
      this.usersById.set(updated.id, updated);
      return updated;
    }
    return this.createUser(input);
  }
}
