import crypto from 'node:crypto';
import type { ChatMessage } from '@krikbuzz/shared';
import type { Pool } from 'pg';

export interface CreateChatMessageInput {
  matchId: string;
  userId: string;
  userName: string;
  text: string;
}

export interface ChatRepository {
  createMessage(input: CreateChatMessageInput): Promise<ChatMessage>;
  getRecentMessages(matchId: string, limit?: number): Promise<ChatMessage[]>;
}

interface PgChatRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: Date | string;
}

function mapChatRow(row: PgChatRow): ChatMessage {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export class PgChatRepository implements ChatRepository {
  constructor(private readonly pool: Pool) {}

  async createMessage(input: CreateChatMessageInput): Promise<ChatMessage> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<PgChatRow>(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, text)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, user_id, user_name, text, created_at`,
      [id, input.matchId, input.userId, input.userName, input.text],
    );
    return mapChatRow(res.rows[0]);
  }

  async getRecentMessages(matchId: string, limit = 50): Promise<ChatMessage[]> {
    const res = await this.pool.query<PgChatRow>(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM (
         SELECT id, match_id, user_id, user_name, text, created_at
         FROM chat_messages
         WHERE match_id = $1
         ORDER BY created_at DESC
         LIMIT $2
       ) sub
       ORDER BY created_at ASC`,
      [matchId, limit],
    );
    return res.rows.map(mapChatRow);
  }
}

export class InMemoryChatRepository implements ChatRepository {
  private readonly messagesByMatch = new Map<string, ChatMessage[]>();

  async createMessage(input: CreateChatMessageInput): Promise<ChatMessage> {
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName,
      text: input.text,
      createdAt: new Date().toISOString(),
    };
    const list = this.messagesByMatch.get(input.matchId) ?? [];
    list.push(message);
    this.messagesByMatch.set(input.matchId, list);
    return { ...message };
  }

  async getRecentMessages(matchId: string, limit = 50): Promise<ChatMessage[]> {
    const list = this.messagesByMatch.get(matchId) ?? [];
    return list.slice(-limit).map((m) => ({ ...m }));
  }
}
