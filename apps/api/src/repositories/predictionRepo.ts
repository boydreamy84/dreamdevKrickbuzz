import crypto from 'node:crypto';
import type {
  LeaderboardEntry,
  Prediction,
  PredictionBucket,
} from '@krikbuzz/shared';
import type { Pool } from 'pg';
import { scorePrediction } from '../domain/predictions.js';
import type { UserRepository } from './userRepo.js';

export interface CreatePredictionInput {
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}

export class DuplicatePredictionError extends Error {
  constructor() {
    super('Prediction already submitted for this over');
    this.name = 'DuplicatePredictionError';
  }
}

export interface PredictionRepository {
  createPrediction(input: CreatePredictionInput): Promise<Prediction>;
  getUserPredictions(matchId: string, userId: string): Promise<Prediction[]>;
  scoreOverPredictions(
    matchId: string,
    innings: number,
    over: number,
    actualBucket: PredictionBucket,
  ): Promise<Prediction[]>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;
}

interface PgPredictionRow {
  id: string;
  match_id: string;
  user_id: string;
  innings: number;
  over_num: number;
  bucket: PredictionBucket;
  points_awarded: number | null;
  scored: boolean;
  created_at: Date | string;
}

interface PgLeaderboardRow {
  user_id: string;
  name: string;
  total_points: string | number;
  predictions_count: string | number;
  exact_hits: string | number;
}

function mapPredictionRow(row: PgPredictionRow): Prediction {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    innings: row.innings,
    over: row.over_num,
    bucket: row.bucket,
    pointsAwarded: row.points_awarded,
    scored: row.scored,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export class PgPredictionRepository implements PredictionRepository {
  constructor(private readonly pool: Pool) {}

  async createPrediction(input: CreatePredictionInput): Promise<Prediction> {
    const id = crypto.randomUUID();
    try {
      const res = await this.pool.query<PgPredictionRow>(
        `INSERT INTO predictions (id, match_id, user_id, innings, over_num, bucket)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, match_id, user_id, innings, over_num, bucket, points_awarded, scored, created_at`,
        [id, input.matchId, input.userId, input.innings, input.over, input.bucket],
      );
      return mapPredictionRow(res.rows[0]);
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        throw new DuplicatePredictionError();
      }
      throw err;
    }
  }

  async getUserPredictions(matchId: string, userId: string): Promise<Prediction[]> {
    const res = await this.pool.query<PgPredictionRow>(
      `SELECT id, match_id, user_id, innings, over_num, bucket, points_awarded, scored, created_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings ASC, over_num ASC`,
      [matchId, userId],
    );
    return res.rows.map(mapPredictionRow);
  }

  async scoreOverPredictions(
    matchId: string,
    innings: number,
    over: number,
    actualBucket: PredictionBucket,
  ): Promise<Prediction[]> {
    const exactPoints = 10;
    const adjPoints = 3;
    const res = await this.pool.query<PgPredictionRow>(
      `UPDATE predictions
       SET scored = TRUE,
           points_awarded = CASE
             WHEN bucket = $4 THEN $5
             WHEN ($4 = '6-10' AND bucket IN ('0-5', '11+'))
               OR ($4 IN ('0-5', '11+') AND bucket = '6-10') THEN $6
             ELSE 0
           END
       WHERE match_id = $1 AND innings = $2 AND over_num = $3 AND scored = FALSE
       RETURNING id, match_id, user_id, innings, over_num, bucket, points_awarded, scored, created_at`,
      [matchId, innings, over, actualBucket, exactPoints, adjPoints],
    );
    return res.rows.map(mapPredictionRow);
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const res = await this.pool.query<PgLeaderboardRow>(
      `SELECT p.user_id,
              u.name,
              COALESCE(SUM(p.points_awarded), 0) AS total_points,
              COUNT(p.id) AS predictions_count,
              COALESCE(SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END), 0) AS exact_hits
       FROM predictions p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY p.user_id, u.name
       ORDER BY total_points DESC, exact_hits DESC, u.name ASC`,
      [matchId],
    );

    return res.rows.map((row, idx) => ({
      userId: row.user_id,
      name: row.name,
      totalPoints: Number(row.total_points),
      predictionsCount: Number(row.predictions_count),
      exactHits: Number(row.exact_hits),
      rank: idx + 1,
    }));
  }
}

export class InMemoryPredictionRepository implements PredictionRepository {
  private readonly predictions: Prediction[] = [];

  constructor(private readonly userRepo?: UserRepository) {}

  async createPrediction(input: CreatePredictionInput): Promise<Prediction> {
    const duplicate = this.predictions.find(
      (p) =>
        p.matchId === input.matchId &&
        p.userId === input.userId &&
        p.innings === input.innings &&
        p.over === input.over,
    );
    if (duplicate) {
      throw new DuplicatePredictionError();
    }

    const created: Prediction = {
      id: crypto.randomUUID(),
      matchId: input.matchId,
      userId: input.userId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      pointsAwarded: null,
      scored: false,
      createdAt: new Date().toISOString(),
    };
    this.predictions.push(created);
    return { ...created };
  }

  async getUserPredictions(matchId: string, userId: string): Promise<Prediction[]> {
    return this.predictions
      .filter((p) => p.matchId === matchId && p.userId === userId)
      .sort((a, b) => a.innings - b.innings || a.over - b.over)
      .map((p) => ({ ...p }));
  }

  async scoreOverPredictions(
    matchId: string,
    innings: number,
    over: number,
    actualBucket: PredictionBucket,
  ): Promise<Prediction[]> {
    const updated: Prediction[] = [];
    for (const p of this.predictions) {
      if (
        p.matchId === matchId &&
        p.innings === innings &&
        p.over === over &&
        !p.scored
      ) {
        p.scored = true;
        p.pointsAwarded = scorePrediction(p.bucket, actualBucket);
        updated.push({ ...p });
      }
    }
    return updated;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const byUser = new Map<
      string,
      { totalPoints: number; predictionsCount: number; exactHits: number }
    >();

    for (const p of this.predictions) {
      if (p.matchId !== matchId) continue;
      let agg = byUser.get(p.userId);
      if (!agg) {
        agg = { totalPoints: 0, predictionsCount: 0, exactHits: 0 };
        byUser.set(p.userId, agg);
      }
      agg.predictionsCount += 1;
      if (p.scored && p.pointsAwarded !== null) {
        agg.totalPoints += p.pointsAwarded;
        if (p.pointsAwarded === 10) {
          agg.exactHits += 1;
        }
      }
    }

    const entries: Omit<LeaderboardEntry, 'rank'>[] = [];
    for (const [userId, agg] of byUser.entries()) {
      const user = this.userRepo ? await this.userRepo.findById(userId) : null;
      entries.push({
        userId,
        name: user?.name ?? 'Fan',
        totalPoints: agg.totalPoints,
        predictionsCount: agg.predictionsCount,
        exactHits: agg.exactHits,
      });
    }

    entries.sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.exactHits - a.exactHits ||
        a.name.localeCompare(b.name),
    );

    return entries.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
  }
}
