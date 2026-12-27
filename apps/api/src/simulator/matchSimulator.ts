import type {
  Ball,
  ExtraType,
  Match,
  MatchScorecard,
  WicketKind,
} from '@krikbuzz/shared';
import { computeScorecard } from '../domain/scorecard.js';
import type { MatchRepository, NewBallInput } from '../repositories/matchRepo.js';

export interface SimulateOutcomeOverride {
  runsBatter?: number;
  runsExtras?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketKind?: WicketKind;
}

export interface SimulateStepResult {
  match: Match;
  ball: Ball;
  scorecard: MatchScorecard;
  inningsCompleted: number | null;
  matchCompleted: boolean;
}

type BallListener = (event: SimulateStepResult) => void | Promise<void>;

const TEAM_A_BATTERS = [
  'R. Sharma',
  'Y. Jaiswal',
  'V. Kohli',
  'S. Yadav',
  'R. Pant',
  'H. Pandya',
  'R. Jadeja',
  'A. Patel',
  'K. Yadav',
  'J. Bumrah',
  'A. Singh',
];

const TEAM_A_BOWLERS = [
  'J. Bumrah',
  'A. Singh',
  'H. Pandya',
  'A. Patel',
  'K. Yadav',
];

const TEAM_B_BATTERS = [
  'T. Head',
  'M. Marsh',
  'S. Smith',
  'G. Maxwell',
  'M. Stoinis',
  'T. David',
  'J. Inglis',
  'P. Cummins',
  'M. Starc',
  'A. Zampa',
  'J. Hazlewood',
];

const TEAM_B_BOWLERS = [
  'M. Starc',
  'J. Hazlewood',
  'P. Cummins',
  'A. Zampa',
  'G. Maxwell',
];

const WICKET_KINDS: Exclude<WicketKind, null>[] = [
  'caught',
  'bowled',
  'lbw',
  'caught',
  'run_out',
  'stumped',
];

function pickRandomOutcome(): {
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketKind: WicketKind;
} {
  const roll = Math.random();
  if (roll < 0.31) {
    return { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.64) {
    return { runsBatter: 1, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.74) {
    return { runsBatter: 2, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.76) {
    return { runsBatter: 3, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.87) {
    return { runsBatter: 4, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.92) {
    return { runsBatter: 6, runsExtras: 0, extraType: null, isWicket: false, wicketKind: null };
  }
  if (roll < 0.945) {
    return { runsBatter: 0, runsExtras: 1, extraType: 'wide', isWicket: false, wicketKind: null };
  }
  if (roll < 0.96) {
    return { runsBatter: 1, runsExtras: 1, extraType: 'no_ball', isWicket: false, wicketKind: null };
  }
  if (roll < 0.97) {
    return { runsBatter: 0, runsExtras: 1, extraType: 'leg_bye', isWicket: false, wicketKind: null };
  }
  const wicketKind = WICKET_KINDS[Math.floor(Math.random() * WICKET_KINDS.length)];
  return { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: true, wicketKind };
}

function resolveCreaseState(
  inningsBalls: Ball[],
  battersOrder: string[],
  bowlersPool: string[],
): {
  striker: string;
  nonStriker: string;
  bowler: string;
  overNum: number;
  legalBallsInOver: number;
} {
  let striker = battersOrder[0];
  let nonStriker = battersOrder[1];
  let nextBatterIdx = 2;
  let legalBalls = 0;

  for (const ball of inningsBalls) {
    striker = ball.batter;
    nonStriker = ball.nonStriker;

    if (ball.isWicket) {
      striker = battersOrder[nextBatterIdx] ?? `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
    } else if ((ball.runsBatter + (ball.extraType === 'bye' || ball.extraType === 'leg_bye' ? ball.runsExtras : 0)) % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (ball.isLegal) {
      legalBalls += 1;
      if (legalBalls % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const overNum = Math.floor(legalBalls / 6);
  const legalBallsInOver = legalBalls % 6;
  const bowler = bowlersPool[overNum % bowlersPool.length];

  return { striker, nonStriker, bowler, overNum, legalBallsInOver };
}

export class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;
  private readonly listeners = new Set<BallListener>();
  private readonly inFlightLocks = new Map<string, Promise<unknown>>();
  private cooldownTicks = 0;

  constructor(
    private readonly matchRepo: MatchRepository,
    private readonly intervalMs: number = 2500,
  ) {}

  onBall(listener: BallListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(matchId = 'demo'): void {
    if (this.timer) {
      return;
    }
    // Guarantee at least one delivery every 3 seconds as required.
    const clampedInterval = Math.min(Math.max(this.intervalMs, 500), 3000);
    this.timer = setInterval(() => {
      if (this.isTicking) return;
      this.isTicking = true;
      void this.tickLoop(matchId).finally(() => {
        this.isTicking = false;
      });
    }, clampedInterval);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tickLoop(matchId: string): Promise<void> {
    if (this.cooldownTicks > 0) {
      this.cooldownTicks -= 1;
      return;
    }
    const result = await this.stepOnce(matchId);
    if (result.matchCompleted) {
      // Pause ~2 ticks (~5s) to let fans see the match result, then loop cleanly.
      this.cooldownTicks = 2;
    }
  }

  /**
   * Serializes simulation steps per matchId so concurrent calls cannot race.
   */
  async stepOnce(
    matchId = 'demo',
    override?: SimulateOutcomeOverride,
  ): Promise<SimulateStepResult> {
    const prev = this.inFlightLocks.get(matchId) ?? Promise.resolve();
    const next = prev.then(() => this.executeStep(matchId, override));
    this.inFlightLocks.set(
      matchId,
      next.catch(() => undefined),
    );
    return next;
  }

  private async executeStep(
    matchId: string,
    override?: SimulateOutcomeOverride,
  ): Promise<SimulateStepResult> {
    let match = await this.matchRepo.getMatch(matchId);
    if (!match) {
      if (matchId === 'demo') {
        match = await this.matchRepo.ensureDemoMatch();
      } else {
        throw new Error(`Match not found: ${matchId}`);
      }
    }

    if (match.status === 'completed') {
      const reset = await this.matchRepo.resetMatchForNewCycle(matchId);
      if (reset) {
        match = reset;
      }
    }

    const existingBalls = await this.matchRepo.getBalls(matchId, 0);
    const preScorecard = computeScorecard(match, existingBalls);

    // If innings 1 just completed previously, advance match to innings 2 cleanly.
    let activeInnings = match.currentInnings;
    if (activeInnings === 1 && preScorecard.innings1.isCompleted) {
      const targetRuns = preScorecard.innings1.runs + 1;
      const updated = await this.matchRepo.updateMatchState(matchId, {
        status: 'live',
        currentInnings: 2,
        targetRuns,
      });
      if (updated) {
        match = updated;
        activeInnings = 2;
      }
    }

    const inningsBalls = existingBalls.filter((b) => b.innings === activeInnings);
    const battersOrder = activeInnings === 1 ? TEAM_A_BATTERS : TEAM_B_BATTERS;
    const bowlersPool = activeInnings === 1 ? TEAM_B_BOWLERS : TEAM_A_BOWLERS;

    const crease = resolveCreaseState(inningsBalls, battersOrder, bowlersPool);
    const baseOutcome = pickRandomOutcome();
    const extraType =
      override?.extraType !== undefined ? override.extraType : baseOutcome.extraType;
    const isLegal = extraType !== 'wide' && extraType !== 'no_ball';
    const isWicket =
      override?.isWicket !== undefined ? override.isWicket : baseOutcome.isWicket;
    const runsBatter =
      override?.runsBatter !== undefined
        ? override.runsBatter
        : isWicket
          ? 0
          : baseOutcome.runsBatter;
    const runsExtras =
      override?.runsExtras !== undefined
        ? override.runsExtras
        : extraType === 'wide' || extraType === 'no_ball'
          ? Math.max(1, baseOutcome.runsExtras)
          : extraType === 'bye' || extraType === 'leg_bye'
            ? Math.max(1, baseOutcome.runsExtras)
            : 0;
    const wicketKind = isWicket
      ? (override?.wicketKind ?? baseOutcome.wicketKind ?? 'caught')
      : null;

    const ballInOver = isLegal ? crease.legalBallsInOver + 1 : crease.legalBallsInOver;

    const newBall: NewBallInput = {
      innings: activeInnings,
      overNum: crease.overNum,
      ballInOver,
      isLegal,
      runsBatter,
      runsExtras,
      extraType,
      isWicket,
      wicketKind,
      batter: crease.striker,
      nonStriker: crease.nonStriker,
      bowler: crease.bowler,
      commentary: null,
    };

    const persistedBall = await this.matchRepo.appendBall(matchId, newBall);
    const allBalls = [...existingBalls, persistedBall];
    let scorecard = computeScorecard(match, allBalls);

    let inningsCompleted: number | null = null;
    let matchCompleted = false;

    if (activeInnings === 1 && scorecard.innings1.isCompleted) {
      inningsCompleted = 1;
      const updated = await this.matchRepo.updateMatchState(matchId, {
        status: 'live',
        currentInnings: 2,
        targetRuns: scorecard.innings1.runs + 1,
      });
      if (updated) {
        match = updated;
        scorecard = computeScorecard(match, allBalls);
      }
    } else if (activeInnings === 2 && scorecard.innings2?.isCompleted) {
      inningsCompleted = 2;
      matchCompleted = true;
      const updated = await this.matchRepo.updateMatchState(matchId, {
        status: 'completed',
      });
      if (updated) {
        match = updated;
        scorecard = computeScorecard(match, allBalls);
      }
    }

    const result: SimulateStepResult = {
      match,
      ball: persistedBall,
      scorecard,
      inningsCompleted,
      matchCompleted,
    };

    for (const listener of this.listeners) {
      try {
        await listener(result);
      } catch (err) {
        console.error('MatchSimulator listener error:', err);
      }
    }

    return result;
  }
}
