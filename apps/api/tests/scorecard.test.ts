import type { Ball, Match } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { computeScorecard, formatOvers } from '../src/domain/scorecard.js';

const baseMatch: Match = {
  id: 'm1',
  title: 'IND vs AUS',
  teamA: 'India',
  teamB: 'Australia',
  status: 'live',
  currentInnings: 1,
  targetRuns: null,
  oversLimit: 20,
  createdAt: '2026-12-27T00:00:00.000Z',
};

function makeBall(overrides: Partial<Ball> & { seq: number }): Ball {
  return {
    id: `b-${overrides.seq}`,
    matchId: 'm1',
    innings: 1,
    overNum: 0,
    ballInOver: 1,
    isLegal: true,
    runsBatter: 0,
    runsExtras: 0,
    extraType: null,
    isWicket: false,
    wicketKind: null,
    batter: 'V. Kohli',
    nonStriker: 'R. Sharma',
    bowler: 'M. Starc',
    commentary: null,
    createdAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 2 — Cricket Scorecard Engine', () => {
  it('formats overs using legal deliveries only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(15)).toBe('2.3');
  });

  it('handles wides, no-balls, leg-byes, maidens, and wickets accurately', () => {
    const balls: Ball[] = [
      // Over 0: 1 wide + 1 no-ball (4 runs by batter) + 4 dots + 1 leg-bye + 1 wicket (bowled) = 6 legal balls
      makeBall({ seq: 1, overNum: 0, ballInOver: 0, isLegal: false, runsExtras: 1, extraType: 'wide' }),
      makeBall({ seq: 2, overNum: 0, ballInOver: 0, isLegal: false, runsBatter: 4, runsExtras: 1, extraType: 'no_ball' }),
      makeBall({ seq: 3, overNum: 0, ballInOver: 1, isLegal: true, runsBatter: 0 }),
      makeBall({ seq: 4, overNum: 0, ballInOver: 2, isLegal: true, runsBatter: 0 }),
      makeBall({ seq: 5, overNum: 0, ballInOver: 3, isLegal: true, runsBatter: 0 }),
      makeBall({ seq: 6, overNum: 0, ballInOver: 4, isLegal: true, runsBatter: 0 }),
      makeBall({ seq: 7, overNum: 0, ballInOver: 5, isLegal: true, runsExtras: 1, extraType: 'leg_bye' }),
      makeBall({ seq: 8, overNum: 0, ballInOver: 6, isLegal: true, isWicket: true, wicketKind: 'bowled' }),

      // Over 1 by J. Hazlewood: 6 legal balls, 1 leg-bye only -> counts as a maiden!
      makeBall({ seq: 9, overNum: 1, ballInOver: 1, bowler: 'J. Hazlewood', batter: 'R. Sharma', nonStriker: 'S. Yadav' }),
      makeBall({ seq: 10, overNum: 1, ballInOver: 2, bowler: 'J. Hazlewood', batter: 'R. Sharma', nonStriker: 'S. Yadav' }),
      makeBall({ seq: 11, overNum: 1, ballInOver: 3, bowler: 'J. Hazlewood', batter: 'R. Sharma', nonStriker: 'S. Yadav', runsExtras: 1, extraType: 'leg_bye' }),
      makeBall({ seq: 12, overNum: 1, ballInOver: 4, bowler: 'J. Hazlewood', batter: 'S. Yadav', nonStriker: 'R. Sharma' }),
      makeBall({ seq: 13, overNum: 1, ballInOver: 5, bowler: 'J. Hazlewood', batter: 'S. Yadav', nonStriker: 'R. Sharma' }),
      makeBall({ seq: 14, overNum: 1, ballInOver: 6, bowler: 'J. Hazlewood', batter: 'S. Yadav', nonStriker: 'R. Sharma' }),
    ];

    const sc = computeScorecard(baseMatch, balls);
    // Total runs: 1 (wd) + 5 (nb+4) + 1 (lb) + 1 (lb) = 8
    expect(sc.innings1.runs).toBe(8);
    expect(sc.innings1.wickets).toBe(1);
    expect(sc.innings1.legalBalls).toBe(12);
    expect(sc.innings1.overs).toBe('2.0');
    expect(sc.innings1.runRate).toBe(4);
    expect(sc.innings1.extras).toEqual({
      total: 4,
      wide: 1,
      noBall: 1,
      bye: 0,
      legBye: 2,
    });

    const kohli = sc.innings1.batters.find((b) => b.name === 'V. Kohli');
    // Faced nb + 6 legal balls = 7 balls (wide does not count as ball faced)
    expect(kohli).toMatchObject({
      runs: 4,
      balls: 7,
      fours: 1,
      isOut: true,
      wicketKind: 'bowled',
    });

    const starc = sc.innings1.bowlers.find((b) => b.name === 'M. Starc');
    // Starc conceded 1 (wd) + 5 (nb+4) = 6 (leg-bye excluded from bowler runs)
    expect(starc).toMatchObject({
      overs: '1.0',
      runs: 6,
      wickets: 1,
      maidens: 0,
    });

    const hazlewood = sc.innings1.bowlers.find((b) => b.name === 'J. Hazlewood');
    expect(hazlewood).toMatchObject({
      overs: '1.0',
      runs: 0,
      wickets: 0,
      maidens: 1,
    });

    expect(sc.innings1.fallOfWickets).toHaveLength(1);
    expect(sc.innings1.fallOfWickets[0]).toMatchObject({
      wicketNum: 1,
      overs: '1.0',
      batter: 'V. Kohli',
    });
  });

  it('computes 2nd innings chase target, RRR, and winner', () => {
    const match2: Match = {
      ...baseMatch,
      oversLimit: 1,
      currentInnings: 2,
      targetRuns: 7,
    };

    const balls: Ball[] = [
      // Innings 1: 6 runs in 1 over
      makeBall({ seq: 1, innings: 1, overNum: 0, ballInOver: 1, runsBatter: 6 }),
      makeBall({ seq: 2, innings: 1, overNum: 0, ballInOver: 2 }),
      makeBall({ seq: 3, innings: 1, overNum: 0, ballInOver: 3 }),
      makeBall({ seq: 4, innings: 1, overNum: 0, ballInOver: 4 }),
      makeBall({ seq: 5, innings: 1, overNum: 0, ballInOver: 5 }),
      makeBall({ seq: 6, innings: 1, overNum: 0, ballInOver: 6 }),
      // Innings 2: 4 runs in 3 balls -> needs 3 from 3 balls (RRR = 6.00)
      makeBall({ seq: 7, innings: 2, overNum: 0, ballInOver: 1, runsBatter: 4, batter: 'T. Head', nonStriker: 'M. Marsh', bowler: 'J. Bumrah' }),
      makeBall({ seq: 8, innings: 2, overNum: 0, ballInOver: 2, runsBatter: 0, batter: 'T. Head', nonStriker: 'M. Marsh', bowler: 'J. Bumrah' }),
      makeBall({ seq: 9, innings: 2, overNum: 0, ballInOver: 3, runsBatter: 0, batter: 'T. Head', nonStriker: 'M. Marsh', bowler: 'J. Bumrah' }),
    ];

    const mid = computeScorecard(match2, balls);
    expect(mid.innings2?.targetRuns).toBe(7);
    expect(mid.innings2?.requiredRunRate).toBe(6);
    expect(mid.resultText).toBeNull();

    // Chase completed on ball 4 with a 4!
    balls.push(
      makeBall({ seq: 10, innings: 2, overNum: 0, ballInOver: 4, runsBatter: 4, batter: 'T. Head', nonStriker: 'M. Marsh', bowler: 'J. Bumrah' }),
    );
    const done = computeScorecard(match2, balls);
    expect(done.innings2?.isCompleted).toBe(true);
    expect(done.resultText).toBe('Australia won by 10 wickets');
  });
});
