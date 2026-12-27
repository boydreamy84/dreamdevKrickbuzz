import type { Ball, PredictionBucket } from '@krikbuzz/shared';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) {
    return '0-5';
  }
  if (runs <= 10) {
    return '6-10';
  }
  return '11+';
}

/**
 * Scores a fan prediction:
 * - Exact bucket match: 10 points
 * - Adjacent bucket (diff === 1): 3 points
 * - Opposite bucket (diff === 2): 0 points
 */
export function scorePrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Checks whether an over has already started (any delivery recorded for `(innings, over)`).
 */
export function isOverLocked(
  balls: Ball[],
  innings: number,
  over: number,
  currentInnings: number,
  matchStatus: string,
): boolean {
  if (matchStatus === 'completed') {
    return true;
  }
  if (innings < currentInnings) {
    return true;
  }
  return balls.some((b) => b.innings === innings && b.overNum === over);
}

/**
 * Computes total runs in an over and returns its actual bucket if the over is complete (6 legal balls).
 */
export function evaluateCompletedOver(
  balls: Ball[],
  innings: number,
  over: number,
): { isComplete: boolean; totalRuns: number; actualBucket: PredictionBucket } {
  const overBalls = balls.filter((b) => b.innings === innings && b.overNum === over);
  const legalCount = overBalls.filter((b) => b.isLegal).length;
  const totalRuns = overBalls.reduce((sum, b) => sum + b.runsBatter + b.runsExtras, 0);

  return {
    isComplete: legalCount >= 6,
    totalRuns,
    actualBucket: runsToBucket(totalRuns),
  };
}
