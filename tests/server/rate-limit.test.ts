import { describe, expect, it } from 'vitest';
import { createRateLimiter, extractClientIp } from '@/lib/server/rate-limit';

describe('rate-limit', () => {
  it('allows up to maxRequests, throttles per IP, and resets after window expires', () => {
    let clock = 1_000;
    const limiter = createRateLimiter({
      maxRequests: 2,
      windowMs: 10_000,
      now: () => clock,
    });

    const r1 = limiter.check('1.1.1.1');
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    clock += 1_000;
    const r2 = limiter.check('1.1.1.1');
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);

    const r3 = limiter.check('1.1.1.1');
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSec).toBeGreaterThan(0);

    expect(limiter.check('2.2.2.2').allowed).toBe(true);

    clock += 11_000;
    const reset = limiter.check('1.1.1.1');
    expect(reset.allowed).toBe(true);
    expect(reset.remaining).toBe(1);
  });

  it('extractClientIp picks first x-forwarded-for address, then x-real-ip, then unknown', () => {
    expect(
      extractClientIp(
        new Request('http://localhost/api/analyze', {
          headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
        }),
      ),
    ).toBe('203.0.113.10');

    expect(
      extractClientIp(
        new Request('http://localhost/api/analyze', {
          headers: { 'x-real-ip': '198.51.100.7' },
        }),
      ),
    ).toBe('198.51.100.7');

    expect(extractClientIp(new Request('http://localhost/api/analyze'))).toBe(
      'unknown',
    );
  });
});
