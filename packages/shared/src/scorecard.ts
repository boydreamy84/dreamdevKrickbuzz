import type {
  Ball,
  BatterStat,
  BowlerStat,
  ExtrasBreakdown,
  FallOfWicket,
  InningsScorecard,
  Match,
  MatchScorecard,
  OverBallPill,
  OverSummary,
} from './types.js';

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safe / 6);
  const remBalls = safe % 6;
  return `${completedOvers}.${remBalls}`;
}

export function formatBallPillLabel(ball: Ball): string {
  if (ball.isWicket) {
    return 'W';
  }
  if (ball.extraType === 'wide') {
    const extraRuns = ball.runsBatter + ball.runsExtras;
    return extraRuns > 1 ? `${extraRuns}wd` : 'WD';
  }
  if (ball.extraType === 'no_ball') {
    const total = ball.runsBatter + ball.runsExtras;
    return total > 1 ? `${total}nb` : 'NB';
  }
  if (ball.extraType === 'bye') {
    return `${ball.runsExtras}b`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${ball.runsExtras}lb`;
  }
  return String(ball.runsBatter);
}

interface InternalBatter {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  wicketKind: Ball['wicketKind'];
}

interface InternalBowler {
  name: string;
  balls: number;
  maidens: number;
  runs: number;
  wickets: number;
}

function buildInningsScorecard(
  match: Match,
  inningsNum: number,
  inningsBalls: Ball[],
  targetRuns: number | null,
): InningsScorecard {
  const battingTeam = inningsNum === 1 ? match.teamA : match.teamB;
  const bowlingTeam = inningsNum === 1 ? match.teamB : match.teamA;

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  const extras: ExtrasBreakdown = {
    total: 0,
    wide: 0,
    noBall: 0,
    bye: 0,
    legBye: 0,
  };

  const batterMap = new Map<string, InternalBatter>();
  const bowlerMap = new Map<string, InternalBowler>();
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, { balls: Ball[]; bowlerRuns: number; legalCount: number }>();

  const getOrCreateBatter = (name: string): InternalBatter => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        wicketKind: null,
      };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const getOrCreateBowler = (name: string): InternalBowler => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = { name, balls: 0, maidens: 0, runs: 0, wickets: 0 };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  for (const ball of inningsBalls) {
    const totalBallRuns = ball.runsBatter + ball.runsExtras;
    runs += totalBallRuns;

    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.runsExtras > 0) {
      extras.total += ball.runsExtras;
      if (ball.extraType === 'wide') extras.wide += ball.runsExtras;
      else if (ball.extraType === 'no_ball') extras.noBall += ball.runsExtras;
      else if (ball.extraType === 'bye') extras.bye += ball.runsExtras;
      else if (ball.extraType === 'leg_bye') extras.legBye += ball.runsExtras;
    }

    const batter = getOrCreateBatter(ball.batter);
    getOrCreateBatter(ball.nonStriker);

    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBatter;
    if (ball.runsBatter === 4) batter.fours += 1;
    if (ball.runsBatter === 6) batter.sixes += 1;

    const bowler = getOrCreateBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.balls += 1;
    }
    const bowlerConceded =
      ball.runsBatter +
      (ball.extraType === 'bye' || ball.extraType === 'leg_bye' ? 0 : ball.runsExtras);
    bowler.runs += bowlerConceded;

    if (ball.isWicket) {
      wickets += 1;
      batter.isOut = true;
      batter.wicketKind = ball.wicketKind;
      if (ball.wicketKind !== 'run_out') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNum: wickets,
        runs,
        overs: formatOvers(legalBalls),
        batter: ball.batter,
        bowler: ball.bowler,
        wicketKind: ball.wicketKind,
        seq: ball.seq,
      });
    }

    let overBucket = overMap.get(ball.overNum);
    if (!overBucket) {
      overBucket = { balls: [], bowlerRuns: 0, legalCount: 0 };
      overMap.set(ball.overNum, overBucket);
    }
    overBucket.balls.push(ball);
    overBucket.bowlerRuns += bowlerConceded;
    if (ball.isLegal) {
      overBucket.legalCount += 1;
    }
  }

  for (const overBucket of overMap.values()) {
    if (overBucket.legalCount === 6 && overBucket.bowlerRuns === 0) {
      const bowlerName = overBucket.balls[0]?.bowler;
      if (bowlerName) {
        const bowler = bowlerMap.get(bowlerName);
        if (bowler) {
          bowler.maidens += 1;
        }
      }
    }
  }

  const overs = formatOvers(legalBalls);
  const runRate = legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;

  const maxBalls = match.oversLimit * 6;
  const remainingBalls = Math.max(0, maxBalls - legalBalls);
  let requiredRunRate: number | null = null;
  if (targetRuns !== null) {
    const runsNeeded = Math.max(0, targetRuns - runs);
    requiredRunRate =
      runsNeeded === 0
        ? 0
        : remainingBalls > 0
          ? Number(((runsNeeded * 6) / remainingBalls).toFixed(2))
          : null;
  }

  const batters: BatterStat[] = Array.from(batterMap.values()).map((b) => ({
    name: b.name,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
    isOut: b.isOut,
    wicketKind: b.wicketKind,
  }));

  const bowlers: BowlerStat[] = Array.from(bowlerMap.values()).map((bw) => ({
    name: bw.name,
    overs: formatOvers(bw.balls),
    balls: bw.balls,
    maidens: bw.maidens,
    runs: bw.runs,
    wickets: bw.wickets,
    economy: bw.balls > 0 ? Number(((bw.runs * 6) / bw.balls).toFixed(2)) : 0,
  }));

  const overSummaries: OverSummary[] = Array.from(overMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([overNum, bucket]) => {
      const pills: OverBallPill[] = bucket.balls.map((b) => ({
        seq: b.seq,
        label: formatBallPillLabel(b),
        runsTotal: b.runsBatter + b.runsExtras,
        isWicket: b.isWicket,
        isBoundary: b.runsBatter === 4 || b.runsBatter === 6,
        isExtra: b.extraType !== null,
      }));
      const overRuns = bucket.balls.reduce((acc, b) => acc + b.runsBatter + b.runsExtras, 0);
      const overWickets = bucket.balls.filter((b) => b.isWicket).length;
      return {
        innings: inningsNum,
        overNum,
        runs: overRuns,
        wickets: overWickets,
        legalBalls: bucket.legalCount,
        isComplete: bucket.legalCount >= 6,
        balls: pills,
      };
    });

  const lastOver = overSummaries[overSummaries.length - 1];
  const currentOverBalls = lastOver ? lastOver.balls : [];
  const lastBall = inningsBalls[inningsBalls.length - 1];

  const isCompleted =
    wickets >= 10 ||
    legalBalls >= maxBalls ||
    (targetRuns !== null && runs >= targetRuns);

  return {
    innings: inningsNum,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs,
    runRate,
    requiredRunRate,
    targetRuns,
    extras,
    batters,
    bowlers,
    fallOfWickets,
    recentOvers: overSummaries.slice(-6),
    currentOverBalls,
    striker: lastBall ? lastBall.batter : null,
    nonStriker: lastBall ? lastBall.nonStriker : null,
    currentBowler: lastBall ? lastBall.bowler : null,
    isCompleted,
  };
}

/**
 * Computes a deterministic, ball-accurate match scorecard from sequenced deliveries.
 */
export function computeScorecard(match: Match, balls: Ball[]): MatchScorecard {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const innings1Balls = sorted.filter((b) => b.innings === 1);
  const innings2Balls = sorted.filter((b) => b.innings === 2);

  const innings1 = buildInningsScorecard(match, 1, innings1Balls, null);
  const hasInnings2 =
    match.currentInnings >= 2 || innings2Balls.length > 0 || match.targetRuns !== null;

  const targetRuns = match.targetRuns ?? (innings1.isCompleted ? innings1.runs + 1 : null);
  const innings2 = hasInnings2
    ? buildInningsScorecard(match, 2, innings2Balls, targetRuns)
    : null;

  let resultText: string | null = null;
  if (innings2 && (match.status === 'completed' || innings2.isCompleted)) {
    if (targetRuns !== null && innings2.runs >= targetRuns) {
      const wicketsRemaining = Math.max(0, 10 - innings2.wickets);
      resultText = `${innings2.battingTeam} won by ${wicketsRemaining} wicket${
        wicketsRemaining === 1 ? '' : 's'
      }`;
    } else if (innings2.isCompleted) {
      if (innings2.runs === innings1.runs) {
        resultText = 'Match tied';
      } else {
        const margin = innings1.runs - innings2.runs;
        resultText = `${innings1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const lastSeq = sorted.length > 0 ? sorted[sorted.length - 1].seq : 0;

  return {
    matchId: match.id,
    status: match.status,
    currentInnings: match.currentInnings,
    innings1,
    innings2,
    resultText,
    lastSeq,
  };
}
