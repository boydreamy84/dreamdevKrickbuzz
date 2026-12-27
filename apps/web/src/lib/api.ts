import type {
  AuthResponse,
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  Match,
  MatchScorecard,
  Prediction,
  PredictionBucket,
  UserPublic,
} from '@krikbuzz/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly reason?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Content-Type') && rest.body) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...rest,
    headers: mergedHeaders,
  });

  const retryHeader = res.headers.get('Retry-After');
  const retryAfter = retryHeader ? Number(retryHeader) : undefined;

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response fallback
  }

  if (!res.ok) {
    const message =
      (typeof data.error === 'string' && data.error) ||
      `Request failed (${res.status})`;
    const reason = typeof data.reason === 'string' ? data.reason : undefined;
    const bodyRetry =
      typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : retryAfter;
    throw new ApiError(res.status, message, reason, bodyRetry);
  }

  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },

  login(email: string, password: string): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  me(token: string): Promise<{ user: UserPublic }> {
    return requestJson<{ user: UserPublic }>('/api/auth/me', { token });
  },

  listMatches(): Promise<{ matches: Match[] }> {
    return requestJson<{ matches: Match[] }>('/api/matches');
  },

  getMatch(matchId: string): Promise<{ match: Match; scorecard: MatchScorecard }> {
    return requestJson<{ match: Match; scorecard: MatchScorecard }>(
      `/api/matches/${encodeURIComponent(matchId)}`,
    );
  },

  getBallsSince(matchId: string, sinceSeq = 0): Promise<{ balls: Ball[] }> {
    return requestJson<{ balls: Ball[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${sinceSeq}`,
    );
  },

  submitPrediction(
    matchId: string,
    token: string,
    payload: { innings: number; over: number; bucket: PredictionBucket },
  ): Promise<{ prediction: Prediction }> {
    return requestJson<{ prediction: Prediction }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      },
    );
  },

  getMyPredictions(matchId: string, token: string): Promise<{ predictions: Prediction[] }> {
    return requestJson<{ predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token },
    );
  },

  getLeaderboard(matchId: string): Promise<{ leaderboard: LeaderboardEntry[] }> {
    return requestJson<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
  },

  getSummaries(matchId: string): Promise<{ summaries: InningsSummary[] }> {
    return requestJson<{ summaries: InningsSummary[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`,
    );
  },

  getChatHistory(matchId: string): Promise<{ messages: ChatMessage[] }> {
    return requestJson<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
    );
  },

  sendChat(
    matchId: string,
    token: string,
    text: string,
  ): Promise<{ message: ChatMessage }> {
    return requestJson<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ text }),
      },
    );
  },

  askMatch(matchId: string, question: string): Promise<{ answer: string }> {
    return requestJson<{ answer: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      },
    );
  },

  simulate(
    matchId: string,
    token: string,
    payload: {
      count?: number;
      runsBatter?: number;
      runsExtras?: number;
      extraType?: Ball['extraType'];
      isWicket?: boolean;
      wicketKind?: Ball['wicketKind'];
    } = {},
  ): Promise<{ ball: Ball; scorecard: MatchScorecard }> {
    return requestJson<{ ball: Ball; scorecard: MatchScorecard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      },
    );
  },
};
