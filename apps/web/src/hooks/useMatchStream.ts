import {
  computeScorecard,
  type Ball,
  type ChatMessage,
  type InningsSummary,
  type LeaderboardEntry,
  type Match,
  type MatchScorecard,
  type Prediction,
  type WsMessage,
} from '@krikbuzz/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';

export type ConnectionState =
  | 'connecting'
  | 'syncing'
  | 'live'
  | 'reconnecting'
  | 'offline';

interface CachedSnapshot {
  match: Match;
  balls: Ball[];
  leaderboard: LeaderboardEntry[];
  savedAt: string;
}

const CACHE_KEY_PREFIX = 'krikbuzz_snapshot_';

function readCachedSnapshot(matchId: string): CachedSnapshot | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSnapshot;
  } catch {
    return null;
  }
}

function writeCachedSnapshot(matchId: string, snapshot: CachedSnapshot): void {
  try {
    localStorage.setItem(`${CACHE_KEY_PREFIX}${matchId}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export interface UseMatchStreamResult {
  match: Match | null;
  balls: Ball[];
  scorecard: MatchScorecard | null;
  leaderboard: LeaderboardEntry[];
  myPredictions: Prediction[];
  chatMessages: ChatMessage[];
  inningsSummaries: InningsSummary[];
  connectionState: ConnectionState;
  loading: boolean;
  error: string | null;
  isOfflineCache: boolean;
  lastSeq: number;
  refreshPredictions: () => Promise<void>;
  refreshMatch: () => Promise<void>;
  prependOrMergeBall: (ball: Ball) => void;
}

export function useMatchStream(
  matchId: string,
  token: string | null,
  onWicket?: (ball: Ball) => void,
): UseMatchStreamResult {
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummary[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);

  const lastSeqRef = useRef(0);
  const onWicketRef = useRef(onWicket);
  onWicketRef.current = onWicket;

  const mergeBall = useCallback((incoming: Ball, triggerNotify = false) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) {
        return prev;
      }

      // Detect demo match loop restart: innings 1 over 0 ball <= 1 after innings 2 or higher over
      const last = prev[prev.length - 1];
      const isNewCycle =
        last &&
        incoming.innings === 1 &&
        incoming.overNum === 0 &&
        incoming.ballInOver <= 1 &&
        (last.innings === 2 || last.overNum >= 1);

      const base = isNewCycle ? [] : prev;
      const next = [...base, incoming].sort((a, b) => a.seq - b.seq);
      lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);

      if (triggerNotify && incoming.isWicket) {
        onWicketRef.current?.(incoming);
      }

      return next;
    });
  }, []);

  const refreshPredictions = useCallback(async () => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId, token);
      setMyPredictions(res.predictions);
    } catch {
      // Ignore transient failure
    }
  }, [matchId, token]);

  const refreshMatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchRes, ballsRes, lbRes, chatRes, sumRes] = await Promise.all([
        api.getMatch(matchId),
        api.getBallsSince(matchId, 0),
        api.getLeaderboard(matchId),
        api.getChatHistory(matchId),
        api.getSummaries(matchId),
      ]);

      setMatch(matchRes.match);
      setBalls(ballsRes.balls);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);
      setInningsSummaries(sumRes.summaries);
      setIsOfflineCache(false);

      const maxSeq =
        ballsRes.balls.length > 0
          ? ballsRes.balls[ballsRes.balls.length - 1].seq
          : 0;
      lastSeqRef.current = maxSeq;

      writeCachedSnapshot(matchId, {
        match: matchRes.match,
        balls: ballsRes.balls,
        leaderboard: lbRes.leaderboard,
        savedAt: new Date().toISOString(),
      });
    } catch (err) {
      const cached = readCachedSnapshot(matchId);
      if (cached) {
        setMatch(cached.match);
        setBalls(cached.balls);
        setLeaderboard(cached.leaderboard);
        setIsOfflineCache(true);
        setConnectionState('offline');
        setError('Offline — showing last cached scorecard.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load match');
      }
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void refreshMatch();
  }, [refreshMatch]);

  useEffect(() => {
    void refreshPredictions();
  }, [refreshPredictions]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId,
      )}&since=${lastSeqRef.current}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setConnectionState('syncing');
        setIsOfflineCache(false);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(event.data as string) as WsMessage;
          if (msg.type === 'ball') {
            mergeBall(msg.ball, true);
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b,
              ),
            );
          } else if (msg.type === 'chat') {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev, msg.message].slice(-100);
            });
          } else if (msg.type === 'leaderboard') {
            setLeaderboard(msg.leaderboard);
            void refreshPredictions();
          } else if (msg.type === 'innings_summary') {
            setInningsSummaries((prev) => {
              const filtered = prev.filter((s) => s.innings !== msg.summary.innings);
              return [...filtered, msg.summary].sort((a, b) => a.innings - b.innings);
            });
          } else if (msg.type === 'sync_complete') {
            lastSeqRef.current = Math.max(lastSeqRef.current, msg.lastSeq);
            setConnectionState('live');
            setError(null);
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
        const delayMs = Math.min(8000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    const handleOnline = () => {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        connect();
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close();
    };
  }, [matchId, mergeBall, refreshPredictions]);

  // Persist offline snapshot whenever match or balls update
  useEffect(() => {
    if (match && balls.length > 0) {
      writeCachedSnapshot(matchId, {
        match,
        balls,
        leaderboard,
        savedAt: new Date().toISOString(),
      });
    }
  }, [matchId, match, balls, leaderboard]);

  const scorecard = useMemo(() => {
    if (!match) return null;
    // Sync match status & currentInnings dynamically from latest ball stream
    const latestBall = balls[balls.length - 1];
    const effectiveMatch: Match = latestBall
      ? {
          ...match,
          currentInnings: Math.max(match.currentInnings, latestBall.innings),
          status:
            latestBall.innings === 1 && match.status === 'completed'
              ? 'live'
              : match.status,
        }
      : match;
    return computeScorecard(effectiveMatch, balls);
  }, [match, balls]);

  return {
    match,
    balls,
    scorecard,
    leaderboard,
    myPredictions,
    chatMessages,
    inningsSummaries,
    connectionState,
    loading,
    error,
    isOfflineCache,
    lastSeq: lastSeqRef.current,
    refreshPredictions,
    refreshMatch,
    prependOrMergeBall: (b) => mergeBall(b, false),
  };
}
