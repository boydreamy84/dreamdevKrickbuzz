export type Role = 'fan' | 'admin';

export interface HealthResponse {
  status: 'ok';
}

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthResponse {
  token: string;
  user: UserPublic;
}

export type MatchStatus = 'upcoming' | 'live' | 'innings_break' | 'completed';

export interface Match {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  status: MatchStatus;
  currentInnings: number;
  targetRuns: number | null;
  oversLimit: number;
  createdAt: string;
}

export type ExtraType = 'wide' | 'no_ball' | 'bye' | 'leg_bye' | null;

export type WicketKind =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket'
  | null;

export interface Ball {
  id: string;
  matchId: string;
  seq: number;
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
  commentary: string | null;
  createdAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: string;
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  pointsAwarded: number | null;
  scored: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  totalPoints: number;
  predictionsCount: number;
  exactHits: number;
  rank: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
  id: string;
  matchId: string;
  innings: number;
  summary: string;
  highlights: string[];
  createdAt: string;
}

export type WsMessage =
  | {
      type: 'ball';
      seq: number;
      matchId: string;
      ball: Ball;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummary;
    }
  | {
      type: 'sync_complete';
      matchId: string;
      lastSeq: number;
    };

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketKind: WicketKind;
}

export interface BowlerStat {
  name: string;
  overs: string;
  balls: number;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNum: number;
  runs: number;
  overs: string;
  batter: string;
  bowler: string;
  wicketKind: WicketKind;
  seq: number;
}

export interface OverBallPill {
  seq: number;
  label: string;
  runsTotal: number;
  isWicket: boolean;
  isBoundary: boolean;
  isExtra: boolean;
}

export interface OverSummary {
  innings: number;
  overNum: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  isComplete: boolean;
  balls: OverBallPill[];
}

export interface ExtrasBreakdown {
  total: number;
  wide: number;
  noBall: number;
  bye: number;
  legBye: number;
}

export interface InningsScorecard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  requiredRunRate: number | null;
  targetRuns: number | null;
  extras: ExtrasBreakdown;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  fallOfWickets: FallOfWicket[];
  recentOvers: OverSummary[];
  currentOverBalls: OverBallPill[];
  striker: string | null;
  nonStriker: string | null;
  currentBowler: string | null;
  isCompleted: boolean;
}

export interface MatchScorecard {
  matchId: string;
  status: MatchStatus;
  currentInnings: number;
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
  resultText: string | null;
  lastSeq: number;
}
