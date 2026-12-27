import crypto from 'node:crypto';
import type { InningsSummary } from '@krikbuzz/shared';
import type { Pool } from 'pg';

export interface SaveSummaryInput {
  matchId: string;
  innings: number;
  summary: string;
  highlights: string[];
}

export interface SummaryRepository {
  saveSummary(input: SaveSummaryInput): Promise<InningsSummary>;
  getSummaries(matchId: string): Promise<InningsSummary[]>;
}

interface PgSummaryRow {
  id: string;
  match_id: string;
  innings: number;
  summary: string;
  highlights_json: string[] | string;
  created_at: Date | string;
}

function mapSummaryRow(row: PgSummaryRow): InningsSummary {
  const highlights = Array.isArray(row.highlights_json)
    ? row.highlights_json
    : (JSON.parse(row.highlights_json) as string[]);

  return {
    id: row.id,
    matchId: row.match_id,
    innings: row.innings,
    summary: row.summary,
    highlights,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export class PgSummaryRepository implements SummaryRepository {
  constructor(private readonly pool: Pool) {}

  async saveSummary(input: SaveSummaryInput): Promise<InningsSummary> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<PgSummaryRow>(
      `INSERT INTO innings_summaries (id, match_id, innings, summary, highlights_json)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (match_id, innings) DO UPDATE
         SET summary = EXCLUDED.summary,
             highlights_json = EXCLUDED.highlights_json
       RETURNING id, match_id, innings, summary, highlights_json, created_at`,
      [
        id,
        input.matchId,
        input.innings,
        input.summary,
        JSON.stringify(input.highlights),
      ],
    );
    return mapSummaryRow(res.rows[0]);
  }

  async getSummaries(matchId: string): Promise<InningsSummary[]> {
    const res = await this.pool.query<PgSummaryRow>(
      `SELECT id, match_id, innings, summary, highlights_json, created_at
       FROM innings_summaries
       WHERE match_id = $1
       ORDER BY innings ASC`,
      [matchId],
    );
    return res.rows.map(mapSummaryRow);
  }
}

export class InMemorySummaryRepository implements SummaryRepository {
  private readonly summariesByMatch = new Map<string, InningsSummary[]>();

  async saveSummary(input: SaveSummaryInput): Promise<InningsSummary> {
    const list = this.summariesByMatch.get(input.matchId) ?? [];
    const filtered = list.filter((s) => s.innings !== input.innings);
    const created: InningsSummary = {
      id: crypto.randomUUID(),
      matchId: input.matchId,
      innings: input.innings,
      summary: input.summary,
      highlights: [...input.highlights],
      createdAt: new Date().toISOString(),
    };
    filtered.push(created);
    filtered.sort((a, b) => a.innings - b.innings);
    this.summariesByMatch.set(input.matchId, filtered);
    return { ...created, highlights: [...created.highlights] };
  }

  async getSummaries(matchId: string): Promise<InningsSummary[]> {
    const list = this.summariesByMatch.get(matchId) ?? [];
    return list.map((s) => ({ ...s, highlights: [...s.highlights] }));
  }
}
