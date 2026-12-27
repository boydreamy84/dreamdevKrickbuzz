export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string, nowMs?: number): Promise<RateLimitDecision>;
}

/**
 * Exact sliding-window rate limiter (e.g. 5 messages per 10 seconds).
 */
export class InMemorySlidingWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number = 5,
    private readonly windowMs: number = 10_000,
  ) {}

  async consume(key: string, nowMs = Date.now()): Promise<RateLimitDecision> {
    const cutoff = nowMs - this.windowMs;
    const timestamps = this.buckets.get(key) ?? [];

    // Drop timestamps strictly outside the active sliding window.
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= this.maxRequests) {
      const oldestActive = timestamps[0];
      const retryMs = Math.max(1, oldestActive + this.windowMs - nowMs);
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }

    timestamps.push(nowMs);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  }
}
