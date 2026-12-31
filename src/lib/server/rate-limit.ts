/**
 * Lightweight in-memory sliding-window per-IP rate limiter for API routes.
 *
 * Server-only: zero external dependencies, bounded key map with expired-entry pruning.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

/**
 * Create a sliding-window per-key rate limiter with bounded memory.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const maxRequests = Math.max(1, Math.floor(options.maxRequests));
  const windowMs = Math.max(1, Math.floor(options.windowMs));
  const maxKeys = Math.max(1, Math.floor(options.maxKeys ?? 500));
  const now = options.now ?? (() => Date.now());

  const buckets = new Map<string, number[]>();

  function pruneExpired(cutoff: number): void {
    for (const [k, timestamps] of buckets) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        buckets.delete(k);
      } else if (active.length !== timestamps.length) {
        buckets.set(k, active);
      }
    }
  }

  return {
    check(rawKey: string): RateLimitResult {
      const key = rawKey.trim() || 'unknown';
      const current = now();
      const cutoff = current - windowMs;

      const existing = buckets.get(key);
      const active = existing ? existing.filter((ts) => ts > cutoff) : [];

      if (active.length >= maxRequests) {
        // Refresh recency so spoofed traffic cannot evict actively throttled keys first.
        buckets.delete(key);
        buckets.set(key, active);
        const oldest = active[0];
        const retryAfterMs = Math.max(1, oldest + windowMs - current);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: Math.ceil(retryAfterMs / 1000),
        };
      }

      if (!existing && buckets.size >= maxKeys) {
        pruneExpired(cutoff);
        if (buckets.size >= maxKeys) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }

      active.push(current);
      // Re-insert so iteration order reflects most-recently-seen keys.
      buckets.delete(key);
      buckets.set(key, active);

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - active.length),
        retryAfterSec: 0,
      };
    },
  };
}

/**
 * Extract the best-effort client IP from standard proxy headers.
 */
export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

export const analyzeRateLimiter = createRateLimiter({
  maxRequests: 12,
  windowMs: 60_000,
});

export const questionsRateLimiter = createRateLimiter({
  maxRequests: 20,
  windowMs: 60_000,
});

export const updateRateLimiter = createRateLimiter({
  maxRequests: 24,
  windowMs: 60_000,
});
