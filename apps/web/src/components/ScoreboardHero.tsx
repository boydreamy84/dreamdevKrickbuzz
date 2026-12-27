import type { Ball, MatchScorecard, OverBallPill } from '@krikbuzz/shared';

interface ScoreboardHeroProps {
  scorecard: MatchScorecard | null;
  latestBall: Ball | null;
  loading: boolean;
}

function pillClasses(pill: OverBallPill): string {
  if (pill.isWicket) {
    return 'border-rose-500/60 bg-rose-500/20 text-rose-200 font-bold';
  }
  if (pill.label === '6') {
    return 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 font-bold';
  }
  if (pill.label === '4') {
    return 'border-sky-500/60 bg-sky-500/20 text-sky-200 font-bold';
  }
  if (pill.isExtra) {
    return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
  }
  if (pill.label === '0') {
    return 'border-slate-700 bg-slate-900 text-slate-400';
  }
  return 'border-slate-700 bg-slate-800/90 text-slate-100';
}

export function ScoreboardHero({
  scorecard,
  latestBall,
  loading,
}: ScoreboardHeroProps) {
  if (loading && !scorecard) {
    return (
      <section
        aria-label="Live scorecard loading"
        className="rounded-2xl border border-slate-800 bg-[#0d151e] p-4 sm:p-5 animate-pulse"
      >
        <div className="h-4 w-32 rounded bg-slate-800" />
        <div className="mt-3 h-10 w-48 rounded bg-slate-800" />
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="h-14 rounded-xl bg-slate-800/70" />
          <div className="h-14 rounded-xl bg-slate-800/70" />
        </div>
      </section>
    );
  }

  if (!scorecard) {
    return null;
  }

  const active =
    scorecard.currentInnings === 2 && scorecard.innings2
      ? scorecard.innings2
      : scorecard.innings1;

  const strikerStat = active.batters.find((b) => b.name === active.striker);
  const nonStrikerStat = active.batters.find((b) => b.name === active.nonStriker);
  const bowlerStat = active.bowlers.find((b) => b.name === active.currentBowler);

  const announcement = latestBall
    ? `${active.battingTeam} ${active.runs} for ${active.wickets} in ${active.overs} overs. ${
        latestBall.isWicket ? 'Wicket! ' : ''
      }${latestBall.commentary ?? ''}`
    : `${active.battingTeam} vs ${active.bowlingTeam}`;

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="rounded-2xl border border-slate-800/90 bg-gradient-to-b from-[#101a25] to-[#0b121a] p-4 sm:p-5 shadow-xl"
    >
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {/* Top row: Match state & Innings summary */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-800/90 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
            Innings {active.innings}
          </span>
          <span className="text-xs font-medium text-slate-400">
            {active.battingTeam} vs {active.bowlingTeam}
          </span>
        </div>

        {scorecard.innings2 && (
          <div className="font-mono-score text-xs text-slate-400">
            1st Inn: {scorecard.innings1.battingTeam} {scorecard.innings1.runs}/
            {scorecard.innings1.wickets} ({scorecard.innings1.overs})
          </div>
        )}
      </div>

      {/* Hero Score */}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-200">
            {active.battingTeam}
          </h1>
          <span className="font-mono-score text-3xl sm:text-4xl font-bold tracking-tight text-white">
            {active.runs}/{active.wickets}
          </span>
          <span className="font-mono-score text-sm sm:text-base font-medium text-slate-400">
            ({active.overs} ov)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono-score text-xs sm:text-sm">
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1">
            <span className="text-slate-400">CRR </span>
            <span className="font-bold text-emerald-400">
              {active.runRate.toFixed(2)}
            </span>
          </div>
          {active.targetRuns !== null && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1">
              <span className="text-amber-200/80">Target </span>
              <span className="font-bold text-amber-300">{active.targetRuns}</span>
              {active.requiredRunRate !== null && (
                <span className="ml-2 text-amber-200/80">
                  • RRR <strong className="text-amber-300">{active.requiredRunRate.toFixed(2)}</strong>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {scorecard.resultText && (
        <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs sm:text-sm font-semibold text-emerald-300">
          {scorecard.resultText}
        </div>
      )}

      {/* Crease Batters & Current Bowler */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-800/80 bg-[#090f16] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            At the Crease
          </p>
          {strikerStat ? (
            <div className="mt-1.5 space-y-1">
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="font-semibold text-white">
                  {strikerStat.name} <span className="text-emerald-400">*</span>
                </span>
                <span className="font-mono-score text-slate-200">
                  <strong>{strikerStat.runs}</strong>
                  <span className="text-slate-400"> ({strikerStat.balls})</span>
                  <span className="ml-2 text-[11px] text-slate-500">
                    SR {strikerStat.strikeRate}
                  </span>
                </span>
              </div>
              {nonStrikerStat && (
                <div className="flex items-center justify-between text-xs sm:text-sm text-slate-400">
                  <span>{nonStrikerStat.name}</span>
                  <span className="font-mono-score">
                    {nonStrikerStat.runs} ({nonStrikerStat.balls})
                  </span>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">Waiting for first delivery…</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#090f16] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Current Bowler &amp; This Over
          </p>
          {bowlerStat ? (
            <div className="mt-1.5 flex items-center justify-between text-xs sm:text-sm">
              <span className="font-semibold text-slate-200">{bowlerStat.name}</span>
              <span className="font-mono-score text-slate-300">
                {bowlerStat.wickets}-{bowlerStat.runs} ({bowlerStat.overs})
                <span className="ml-2 text-[11px] text-slate-500">
                  EC {bowlerStat.economy}
                </span>
              </span>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">Bowler ready…</p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {active.currentOverBalls.length > 0 ? (
              active.currentOverBalls.map((pill) => (
                <span
                  key={pill.seq}
                  className={`font-mono-score inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-1.5 text-[11px] ${pillClasses(
                    pill,
                  )}`}
                >
                  {pill.label === '0' ? '•' : pill.label}
                </span>
              ))
            ) : (
              <span className="text-[11px] text-slate-500">New over starting</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
