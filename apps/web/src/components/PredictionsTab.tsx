import type {
  Ball,
  LeaderboardEntry,
  MatchScorecard,
  Prediction,
  PredictionBucket,
  UserPublic,
} from '@krikbuzz/shared';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';

interface PredictionsTabProps {
  matchId: string;
  user: UserPublic | null;
  token: string | null;
  balls: Ball[];
  scorecard: MatchScorecard | null;
  leaderboard: LeaderboardEntry[];
  myPredictions: Prediction[];
  onRequireAuth: () => void;
  onPredictionSubmitted: () => Promise<void>;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0 – 5 Runs', hint: 'Tight over' },
  { value: '6-10', label: '6 – 10 Runs', hint: 'Balanced' },
  { value: '11+', label: '11+ Runs', hint: 'Big over' },
];

export function PredictionsTab({
  matchId,
  user,
  token,
  balls,
  scorecard,
  leaderboard,
  myPredictions,
  onRequireAuth,
  onPredictionSubmitted,
}: PredictionsTabProps) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const currentInnings = scorecard?.currentInnings ?? 1;
  const activeInnings =
    currentInnings === 2 && scorecard?.innings2
      ? scorecard.innings2
      : scorecard?.innings1;
  const currentOverStarted = activeInnings
    ? balls.some(
        (b) =>
          b.innings === currentInnings &&
          b.overNum === Math.floor(activeInnings.legalBalls / 6),
      )
    : false;

  const baseOver = activeInnings ? Math.floor(activeInnings.legalBalls / 6) : 0;
  const targetOver = currentOverStarted ? baseOver + 1 : baseOver;
  const maxOvers = 20;
  const canPredictOver =
    scorecard?.status !== 'completed' && targetOver < maxOvers;

  const existingPrediction = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === targetOver,
  );

  async function handlePredict(bucket: PredictionBucket) {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.submitPrediction(matchId, token, {
        innings: currentInnings,
        over: targetOver,
        bucket,
      });
      await onPredictionSubmitted();
      setFeedback({
        type: 'ok',
        text: `Locked "${bucket}" for Innings ${currentInnings}, Over ${targetOver + 1}.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Could not submit prediction';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Next-Over Prediction Card */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b121a] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Over Predictor
            </p>
            <h2 className="text-sm font-bold text-white">
              {canPredictOver
                ? `Innings ${currentInnings} • Over ${targetOver + 1}`
                : 'Match Completed'}
            </h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              existingPrediction
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : canPredictOver
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'bg-slate-800 text-slate-400'
            }`}
          >
            {existingPrediction
              ? `Picked ${existingPrediction.bucket}`
              : canPredictOver
                ? 'Open'
                : 'Closed'}
          </span>
        </div>

        <p className="mt-1.5 text-xs text-slate-400">
          Predict total runs in the next over before its first ball.{' '}
          <span className="text-slate-300">Exact = +10 pts, Adjacent = +3 pts.</span>
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const selected = existingPrediction?.bucket === b.value;
            return (
              <button
                key={b.value}
                type="button"
                disabled={submitting || Boolean(existingPrediction) || !canPredictOver}
                onClick={() => void handlePredict(b.value)}
                className={`rounded-xl border p-2.5 text-left transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  selected
                    ? 'border-emerald-500 bg-emerald-500/15 text-white'
                    : existingPrediction || !canPredictOver
                      ? 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                      : 'border-slate-700 bg-slate-900 hover:border-emerald-500/60 hover:bg-slate-800/80 text-slate-100'
                }`}
              >
                <div className="font-mono-score text-xs font-bold">{b.label}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">{b.hint}</div>
              </button>
            );
          })}
        </div>

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15"
          >
            Sign in to lock predictions &amp; climb the leaderboard
          </button>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2.5 text-xs font-medium ${
              feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </section>

      {/* Personal History */}
      {user && myPredictions.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-[#0b121a] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Your Predictions
          </h3>
          <div className="mt-2.5 space-y-1.5">
            {[...myPredictions].reverse().slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg bg-slate-900/70 px-3 py-2 text-xs"
              >
                <span className="text-slate-300">
                  Inn {p.innings} • Over {p.over + 1} •{' '}
                  <strong className="font-mono-score text-white">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`font-mono-score font-bold ${
                      p.pointsAwarded === 10
                        ? 'text-emerald-400'
                        : p.pointsAwarded === 3
                          ? 'text-amber-300'
                          : 'text-slate-500'
                    }`}
                  >
                    +{p.pointsAwarded ?? 0} pts
                  </span>
                ) : (
                  <span className="text-[11px] text-sky-400">Pending</span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Leaderboard */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b121a] p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Live Leaderboard
          </h3>
          <span className="text-[11px] text-slate-500">
            {leaderboard.length} fan{leaderboard.length === 1 ? '' : 's'}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No scored predictions yet—be the first on the board!
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {leaderboard.map((entry) => {
              const isMe = user?.id === entry.userId;
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    isMe
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-800/70 bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono-score w-5 text-center font-bold text-slate-400">
                      #{entry.rank}
                    </span>
                    <span className="truncate font-semibold text-slate-100">
                      {entry.name} {isMe && <span className="text-emerald-400">(You)</span>}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono-score">
                    <span className="text-[11px] text-slate-500">
                      {entry.exactHits} exact
                    </span>
                    <span className="font-bold text-emerald-400">
                      {entry.totalPoints} pts
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
