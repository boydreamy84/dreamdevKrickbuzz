import {
  formatBallPillLabel,
  type Ball,
  type InningsSummary,
  type MatchScorecard,
} from '@krikbuzz/shared';
import { useState } from 'react';

interface LiveFeedTabProps {
  balls: Ball[];
  scorecard: MatchScorecard | null;
  inningsSummaries: InningsSummary[];
  loading: boolean;
}

function ballBadgeStyle(ball: Ball): string {
  if (ball.isWicket) return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
  if (ball.runsBatter === 6) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
  if (ball.runsBatter === 4) return 'bg-sky-500/20 text-sky-300 border-sky-500/50';
  if (ball.extraType !== null) return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  if (ball.runsBatter === 0) return 'bg-slate-800/80 text-slate-400 border-slate-700';
  return 'bg-slate-800 text-slate-100 border-slate-700';
}

export function LiveFeedTab({
  balls,
  scorecard,
  inningsSummaries,
  loading,
}: LiveFeedTabProps) {
  const [subView, setSubView] = useState<'feed' | 'scorecard'>('feed');

  const reversedBalls = [...balls].reverse();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex rounded-xl border border-slate-800 bg-[#0b121a] p-1"
          role="tablist"
          aria-label="Feed view switch"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'feed'}
            onClick={() => setSubView('feed')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subView === 'feed'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Ball-by-Ball ({balls.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'scorecard'}
            onClick={() => setSubView('scorecard')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subView === 'scorecard'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Full Scorecard
          </button>
        </div>

        {balls.length > 0 && (
          <span className="font-mono-score text-[11px] text-slate-500">
            Seq #{balls[balls.length - 1].seq}
          </span>
        )}
      </div>

      {inningsSummaries.length > 0 && (
        <div className="space-y-2">
          {inningsSummaries.map((sum) => (
            <div
              key={sum.id}
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Innings {sum.innings} AI Summary
              </p>
              <p className="mt-1 text-xs text-slate-200">{sum.summary}</p>
              <ul className="mt-2 space-y-1 text-xs text-slate-300 list-disc list-inside">
                {sum.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {subView === 'feed' ? (
        loading && balls.length === 0 ? (
          <div className="space-y-2.5" aria-label="Loading ball-by-ball feed">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-16 rounded-xl border border-slate-800/80 bg-[#0d151e] animate-pulse"
              />
            ))}
          </div>
        ) : reversedBalls.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0b121a] p-8 text-center">
            <p className="text-sm font-semibold text-slate-300">
              No deliveries bowled yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              The live simulator delivers a ball every few seconds—stay tuned!
            </p>
          </div>
        ) : (
          <ul className="space-y-2" aria-label="Live delivery commentary">
            {reversedBalls.map((ball) => {
              const label = formatBallPillLabel(ball);
              return (
                <li
                  key={ball.seq}
                  className={`rounded-xl border p-3 transition ${
                    ball.isWicket
                      ? 'border-rose-500/35 bg-rose-950/15'
                      : ball.runsBatter >= 4
                        ? 'border-slate-700/90 bg-[#0e1722]'
                        : 'border-slate-800/80 bg-[#0b121a]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                      <span
                        className={`font-mono-score inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-1.5 text-xs font-bold ${ballBadgeStyle(
                          ball,
                        )}`}
                      >
                        {label === '0' ? '•' : label}
                      </span>
                      <span className="font-mono-score text-[10px] text-slate-500">
                        {ball.overNum}.{ball.ballInOver}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-200">
                          {ball.bowler}{' '}
                          <span className="font-normal text-slate-500">to</span>{' '}
                          {ball.batter}
                        </p>
                        <span className="font-mono-score text-[10px] text-slate-500">
                          Inn {ball.innings}
                        </span>
                      </div>

                      {ball.commentary ? (
                        <p className="mt-1 text-xs leading-relaxed text-slate-300">
                          {ball.commentary}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs italic text-slate-500">
                          Generating commentary…
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : !scorecard ? (
        <p className="text-xs text-slate-500">Scorecard unavailable.</p>
      ) : (
        <div className="space-y-4">
          {[scorecard.innings1, scorecard.innings2]
            .filter((inn): inn is NonNullable<typeof inn> => inn !== null)
            .map((inn) => (
              <div
                key={inn.innings}
                className="rounded-2xl border border-slate-800 bg-[#0b121a] p-4 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <h2 className="text-sm font-bold text-white">
                    {inn.battingTeam} — Innings {inn.innings}
                  </h2>
                  <span className="font-mono-score text-sm font-bold text-emerald-400">
                    {inn.runs}/{inn.wickets} ({inn.overs})
                  </span>
                </div>

                {/* Batters Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="pb-2 font-semibold">Batter</th>
                        <th className="pb-2 text-right font-semibold">R</th>
                        <th className="pb-2 text-right font-semibold">B</th>
                        <th className="pb-2 text-right font-semibold">4s</th>
                        <th className="pb-2 text-right font-semibold">6s</th>
                        <th className="pb-2 text-right font-semibold">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {inn.batters.map((b) => (
                        <tr key={b.name}>
                          <td className="py-2 pr-2">
                            <span className="font-medium text-slate-200">
                              {b.name}
                            </span>
                            <span className="block text-[10px] text-slate-500">
                              {b.isOut ? `out (${b.wicketKind ?? 'dismissed'})` : 'not out'}
                            </span>
                          </td>
                          <td className="font-mono-score py-2 text-right font-bold text-white">
                            {b.runs}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-400">
                            {b.balls}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-400">
                            {b.fours}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-400">
                            {b.sixes}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-300">
                            {b.strikeRate}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/70 px-3 py-2 text-[11px] text-slate-400">
                  <span>Extras: {inn.extras.total}</span>
                  <span className="font-mono-score">
                    wd {inn.extras.wide} • nb {inn.extras.noBall} • b {inn.extras.bye} • lb{' '}
                    {inn.extras.legBye}
                  </span>
                </div>

                {/* Bowlers Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="pb-2 font-semibold">Bowler</th>
                        <th className="pb-2 text-right font-semibold">O</th>
                        <th className="pb-2 text-right font-semibold">M</th>
                        <th className="pb-2 text-right font-semibold">R</th>
                        <th className="pb-2 text-right font-semibold">W</th>
                        <th className="pb-2 text-right font-semibold">ECO</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {inn.bowlers.map((bw) => (
                        <tr key={bw.name}>
                          <td className="py-2 pr-2 font-medium text-slate-200">
                            {bw.name}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-300">
                            {bw.overs}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-400">
                            {bw.maidens}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-300">
                            {bw.runs}
                          </td>
                          <td className="font-mono-score py-2 text-right font-bold text-emerald-400">
                            {bw.wickets}
                          </td>
                          <td className="font-mono-score py-2 text-right text-slate-300">
                            {bw.economy}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
