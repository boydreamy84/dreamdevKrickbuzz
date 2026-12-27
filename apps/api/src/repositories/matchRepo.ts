import crypto from 'node:crypto';
import type { Ball, ExtraType, Match, MatchStatus, WicketKind } from '@krikbuzz/shared';
import type { Pool } from 'pg';

export interface NewBallInput {
  innings: number;
  overNum: number;
  ballInOver: number;
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketKind: WicketKind;
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary?: string | null;
}

export interface UpsertMatchInput {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  status: MatchStatus;
  currentInnings: number;
  targetRuns: number | null;
  oversLimit: number;
}

export interface MatchStatePatch {
  status?: MatchStatus;
  currentInnings?: number;
  targetRuns?: number | null;
}

export interface MatchRepository {
  ensureDemoMatch(): Promise<Match>;
  listMatches(): Promise<Match[]>;
  getMatch(id: string): Promise<Match | null>;
  upsertMatch(input: UpsertMatchInput): Promise<Match>;
  updateMatchState(id: string, patch: MatchStatePatch): Promise<Match | null>;
  getBalls(matchId: string, sinceSeq?: number): Promise<Ball[]>;
  appendBall(matchId: string, input: NewBallInput): Promise<Ball>;
  updateBallCommentary(matchId: string, seq: number, commentary: string): Promise<void>;
  resetMatchForNewCycle(matchId: string): Promise<Match | null>;
}

export const DEMO_MATCH_DEFAULT: UpsertMatchInput = {
  id: 'demo',
  title: 'IND vs AUS — Live T20 Match Centre',
  teamA: 'India',
  teamB: 'Australia',
  status: 'live',
  currentInnings: 1,
  targetRuns: null,
  oversLimit: 20,
};

interface PgMatchRow {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  status: MatchStatus;
  current_innings: number;
  target_runs: number | null;
  overs_limit: number;
  created_at: Date | string;
}

interface PgBallRow {
  id: string;
  match_id: string;
  seq: number;
  innings: number;
  over_num: number;
  ball_in_over: number;
  is_legal: boolean;
  runs_batter: number;
  runs_extras: number;
  extra_type: ExtraType;
  is_wicket: boolean;
  wicket_kind: WicketKind;
  batter: string;
  non_striker: string;
  bowler: string;
  commentary: string | null;
  created_at: Date | string;
}

function mapMatchRow(row: PgMatchRow): Match {
  return {
    id: row.id,
    title: row.title,
    teamA: row.team_a,
    teamB: row.team_b,
    status: row.status,
    currentInnings: row.current_innings,
    targetRuns: row.target_runs,
    oversLimit: row.overs_limit,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

function mapBallRow(row: PgBallRow): Ball {
  return {
    id: row.id,
    matchId: row.match_id,
    seq: row.seq,
    innings: row.innings,
    overNum: row.over_num,
    ballInOver: row.ball_in_over,
    isLegal: row.is_legal,
    runsBatter: row.runs_batter,
    runsExtras: row.runs_extras,
    extraType: row.extra_type,
    isWicket: row.is_wicket,
    wicketKind: row.wicket_kind,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    commentary: row.commentary,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export class PgMatchRepository implements MatchRepository {
  constructor(private readonly pool: Pool) {}

  async ensureDemoMatch(): Promise<Match> {
    const existing = await this.getMatch(DEMO_MATCH_DEFAULT.id);
    if (existing) {
      return existing;
    }
    return this.upsertMatch(DEMO_MATCH_DEFAULT);
  }

  async listMatches(): Promise<Match[]> {
    const res = await this.pool.query<PgMatchRow>(
      `SELECT id, title, team_a, team_b, status, current_innings, target_runs, overs_limit, created_at
       FROM matches
       ORDER BY created_at ASC`,
    );
    return res.rows.map(mapMatchRow);
  }

  async getMatch(id: string): Promise<Match | null> {
    const res = await this.pool.query<PgMatchRow>(
      `SELECT id, title, team_a, team_b, status, current_innings, target_runs, overs_limit, created_at
       FROM matches
       WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? mapMatchRow(res.rows[0]) : null;
  }

  async upsertMatch(input: UpsertMatchInput): Promise<Match> {
    const res = await this.pool.query<PgMatchRow>(
      `INSERT INTO matches (id, title, team_a, team_b, status, current_innings, target_runs, overs_limit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE
         SET title = EXCLUDED.title,
             team_a = EXCLUDED.team_a,
             team_b = EXCLUDED.team_b,
             status = EXCLUDED.status,
             current_innings = EXCLUDED.current_innings,
             target_runs = EXCLUDED.target_runs,
             overs_limit = EXCLUDED.overs_limit
       RETURNING id, title, team_a, team_b, status, current_innings, target_runs, overs_limit, created_at`,
      [
        input.id,
        input.title,
        input.teamA,
        input.teamB,
        input.status,
        input.currentInnings,
        input.targetRuns,
        input.oversLimit,
      ],
    );
    return mapMatchRow(res.rows[0]);
  }

  async updateMatchState(id: string, patch: MatchStatePatch): Promise<Match | null> {
    const res = await this.pool.query<PgMatchRow>(
      `UPDATE matches
       SET status = COALESCE($2, status),
           current_innings = COALESCE($3, current_innings),
           target_runs = CASE WHEN $4::boolean THEN $5 ELSE target_runs END
       WHERE id = $1
       RETURNING id, title, team_a, team_b, status, current_innings, target_runs, overs_limit, created_at`,
      [
        id,
        patch.status ?? null,
        patch.currentInnings ?? null,
        patch.targetRuns !== undefined,
        patch.targetRuns ?? null,
      ],
    );
    return res.rows[0] ? mapMatchRow(res.rows[0]) : null;
  }

  async getBalls(matchId: string, sinceSeq = 0): Promise<Ball[]> {
    const res = await this.pool.query<PgBallRow>(
      `SELECT id, match_id, seq, innings, over_num, ball_in_over, is_legal,
              runs_batter, runs_extras, extra_type, is_wicket, wicket_kind,
              batter, non_striker, bowler, commentary, created_at
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [matchId, sinceSeq],
    );
    return res.rows.map(mapBallRow);
  }

  async appendBall(matchId: string, input: NewBallInput): Promise<Ball> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const seqRes = await client.query<{ last_seq: number }>(
        `UPDATE matches
         SET last_seq = last_seq + 1
         WHERE id = $1
         RETURNING last_seq`,
        [matchId],
      );

      if (seqRes.rowCount === 0) {
        throw new Error(`Match not found: ${matchId}`);
      }

      const seq = seqRes.rows[0].last_seq;
      const id = crypto.randomUUID();
      const insertRes = await client.query<PgBallRow>(
        `INSERT INTO balls (
           id, match_id, seq, innings, over_num, ball_in_over, is_legal,
           runs_batter, runs_extras, extra_type, is_wicket, wicket_kind,
           batter, non_striker, bowler, commentary
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id, match_id, seq, innings, over_num, ball_in_over, is_legal,
                   runs_batter, runs_extras, extra_type, is_wicket, wicket_kind,
                   batter, non_striker, bowler, commentary, created_at`,
        [
          id,
          matchId,
          seq,
          input.innings,
          input.overNum,
          input.ballInOver,
          input.isLegal,
          input.runsBatter,
          input.runsExtras,
          input.extraType,
          input.isWicket,
          input.wicketKind,
          input.batter,
          input.nonStriker,
          input.bowler,
          input.commentary ?? null,
        ],
      );

      await client.query('COMMIT');
      return mapBallRow(insertRes.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2',
      [matchId, seq, commentary],
    );
  }

  async resetMatchForNewCycle(matchId: string): Promise<Match | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM balls WHERE match_id = $1', [matchId]);
      const res = await client.query<PgMatchRow>(
        `UPDATE matches
         SET status = 'live',
             current_innings = 1,
             target_runs = NULL
         WHERE id = $1
         RETURNING id, title, team_a, team_b, status, current_innings, target_runs, overs_limit, created_at`,
        [matchId],
      );
      await client.query('COMMIT');
      return res.rows[0] ? mapMatchRow(res.rows[0]) : null;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

export class InMemoryMatchRepository implements MatchRepository {
  private readonly matches = new Map<string, Match>();
  private readonly ballsByMatch = new Map<string, Ball[]>();
  private readonly lastSeqByMatch = new Map<string, number>();

  constructor(seedDemo = true) {
    if (seedDemo) {
      const demo: Match = {
        ...DEMO_MATCH_DEFAULT,
        createdAt: new Date().toISOString(),
      };
      this.matches.set(demo.id, demo);
      this.ballsByMatch.set(demo.id, []);
      this.lastSeqByMatch.set(demo.id, 0);
    }
  }

  async ensureDemoMatch(): Promise<Match> {
    const existing = this.matches.get(DEMO_MATCH_DEFAULT.id);
    if (existing) {
      return existing;
    }
    return this.upsertMatch(DEMO_MATCH_DEFAULT);
  }

  async listMatches(): Promise<Match[]> {
    return Array.from(this.matches.values());
  }

  async getMatch(id: string): Promise<Match | null> {
    return this.matches.get(id) ?? null;
  }

  async upsertMatch(input: UpsertMatchInput): Promise<Match> {
    const existing = this.matches.get(input.id);
    const match: Match = {
      ...input,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.matches.set(match.id, match);
    if (!this.ballsByMatch.has(match.id)) {
      this.ballsByMatch.set(match.id, []);
    }
    if (!this.lastSeqByMatch.has(match.id)) {
      this.lastSeqByMatch.set(match.id, 0);
    }
    return match;
  }

  async updateMatchState(id: string, patch: MatchStatePatch): Promise<Match | null> {
    const existing = this.matches.get(id);
    if (!existing) {
      return null;
    }
    const updated: Match = {
      ...existing,
      status: patch.status ?? existing.status,
      currentInnings: patch.currentInnings ?? existing.currentInnings,
      targetRuns: patch.targetRuns !== undefined ? patch.targetRuns : existing.targetRuns,
    };
    this.matches.set(id, updated);
    return updated;
  }

  async getBalls(matchId: string, sinceSeq = 0): Promise<Ball[]> {
    const list = this.ballsByMatch.get(matchId) ?? [];
    return list.filter((b) => b.seq > sinceSeq);
  }

  async appendBall(matchId: string, input: NewBallInput): Promise<Ball> {
    if (!this.matches.has(matchId)) {
      throw new Error(`Match not found: ${matchId}`);
    }
    const nextSeq = (this.lastSeqByMatch.get(matchId) ?? 0) + 1;
    this.lastSeqByMatch.set(matchId, nextSeq);

    const ball: Ball = {
      id: crypto.randomUUID(),
      matchId,
      seq: nextSeq,
      innings: input.innings,
      overNum: input.overNum,
      ballInOver: input.ballInOver,
      isLegal: input.isLegal,
      runsBatter: input.runsBatter,
      runsExtras: input.runsExtras,
      extraType: input.extraType,
      isWicket: input.isWicket,
      wicketKind: input.wicketKind,
      batter: input.batter,
      nonStriker: input.nonStriker,
      bowler: input.bowler,
      commentary: input.commentary ?? null,
      createdAt: new Date().toISOString(),
    };

    const list = this.ballsByMatch.get(matchId) ?? [];
    list.push(ball);
    this.ballsByMatch.set(matchId, list);
    return ball;
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
  ): Promise<void> {
    const list = this.ballsByMatch.get(matchId);
    if (!list) return;
    const ball = list.find((b) => b.seq === seq);
    if (ball) {
      ball.commentary = commentary;
    }
  }

  async resetMatchForNewCycle(matchId: string): Promise<Match | null> {
    const existing = this.matches.get(matchId);
    if (!existing) {
      return null;
    }
    this.ballsByMatch.set(matchId, []);
    const updated: Match = {
      ...existing,
      status: 'live',
      currentInnings: 1,
      targetRuns: null,
    };
    this.matches.set(matchId, updated);
    return updated;
  }
}
