import { describe, expect, it, vi } from 'vitest';
import {
  callSarvamPrism,
  evaluateUpdateWithPrism,
} from '@/lib/server/sarvam-prism';
import type { UpdateRequest, UpdateResponse } from '@/lib/update-contracts';

const BASE_REQUEST: UpdateRequest = {
  entry: {
    rawText: 'Use Razorpay. Budget ₹50k. Good seio please.',
    projectType: 'website',
    piiCount: 0,
  },
  context: [
    { ref: 'r0', kind: 'question', label: 'Which payment gateway?' },
    { ref: 'r1', kind: 'question', label: 'What performance metrics matter? [Options: SEO, Speed]' },
  ],
};

function makeVerifiedResponse(): UpdateResponse {
  return {
    changes: [
      {
        kind: 'field',
        field: 'budget',
        value: '₹50k',
        quote: 'Budget ₹50k',
        targets: [],
        correction: false,
        span: {
          id: 'sp-budget',
          quote: 'Budget ₹50k',
          offsetHint: null,
          start: 14,
          end: 25,
          verificationStatus: 'exact',
          kind: 'fact',
          linkedItemIds: [],
        },
      },
      {
        kind: 'answer',
        field: null,
        value: 'Good seio',
        quote: 'Good seio please',
        targets: [],
        correction: false,
        span: {
          id: 'sp-seo',
          quote: 'Good seio please',
          offsetHint: null,
          start: 27,
          end: 43,
          verificationStatus: 'exact',
          kind: 'fact',
          linkedItemIds: [],
        },
      },
    ],
    needsReview: [
      {
        quote: 'Unmatched drone delivery',
        reason: 'Could not verify this quote in your update message.',
        span: {
          id: 'sp-bad',
          quote: 'Unmatched drone delivery',
          offsetHint: null,
          start: null,
          end: null,
          verificationStatus: 'unverified',
          kind: 'ambiguous',
          linkedItemIds: [],
        },
      },
    ],
    newMissing: [],
  };
}

describe('sarvam-prism', () => {
  it('returns null when apiKey is missing without calling fetch', async () => {
    const fetchImpl = vi.fn();
    const res = await callSarvamPrism(
      'state',
      { q: { type: 'noul', instructions: 'Yes?' } },
      { apiKey: '   ', fetchImpl },
    );
    expect(res).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends noul and choice (with criteria) and parses answers schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          model: 'sarvam-prism',
          answers: {
            firm: { type: 'noul', noul: 0.91 },
            kind: {
              type: 'choice',
              choice: 'website',
              confidence: 0.82,
              probabilities: { website: 0.9, mobile_app: 0.1 },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await callSarvamPrism(
      'Build a website',
      {
        firm: { type: 'noul', instructions: 'Committed?' },
        kind: {
          type: 'choice',
          instructions: 'Type?',
          criteria: { website: 'Web', mobile_app: 'App' },
        },
      },
      { apiKey: 'test-key', fetchImpl },
    );
    expect(fetchImpl).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.questions.kind.criteria).toEqual({ website: 'Web', mobile_app: 'App' });
    expect(res?.answers.firm).toEqual({ type: 'noul', noul: 0.91 });
    expect(res?.answers.kind).toMatchObject({ type: 'choice', choice: 'website' });
  });

  it('downgrades low-firmness candidates, flags corrections, attaches typo question matches, and never upgrades unverified items', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          model: 'sarvam-prism',
          answers: {
            firm_0: { type: 'noul', noul: 0.55 }, // < 0.80 -> downgrade to needsReview
            corr_0: { type: 'noul', noul: 0.95 }, // ignored because downgraded
            firm_1: { type: 'noul', noul: 0.88 }, // >= 0.80 -> keep
            ans_1_r0: { type: 'noul', noul: 0.12 },
            ans_1_r1: { type: 'noul', noul: 0.81 }, // >= 0.75 -> attach r1
          },
        }),
        { status: 200 },
      ),
    );

    const result = await evaluateUpdateWithPrism(BASE_REQUEST, makeVerifiedResponse(), {
      apiKey: 'test-key',
      fetchImpl,
    });

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toMatchObject({
      value: 'Good seio',
      targets: ['r1'],
    });
    // Original unverified quote remains untouched + downgraded budget item added
    expect(result.needsReview).toHaveLength(2);
    expect(result.needsReview[0].quote).toBe('Unmatched drone delivery');
    expect(result.needsReview[0].span.verificationStatus).toBe('unverified');
    expect(result.needsReview[1].quote).toBe('Budget ₹50k');
    expect(result.needsReview[1].span.kind).toBe('ambiguous');
  });

  it('promotes explicit correction when firm >= 0.80 and corr >= 0.80', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          model: 'sarvam-prism',
          answers: {
            firm_0: { type: 'noul', noul: 0.92 },
            corr_0: { type: 'noul', noul: 0.86 },
            firm_1: { type: 'noul', noul: 0.9 },
          },
        }),
        { status: 200 },
      ),
    );

    const result = await evaluateUpdateWithPrism(BASE_REQUEST, makeVerifiedResponse(), {
      apiKey: 'test-key',
      fetchImpl,
    });
    expect(result.changes.find((c) => c.field === 'budget')?.correction).toBe(true);
  });

  it('fails safe to verified response on HTTP errors, bad JSON, or timeout', async () => {
    const verified = makeVerifiedResponse();

    const errFetch = vi.fn(async () => new Response('boom', { status: 503 }));
    expect(
      await evaluateUpdateWithPrism(BASE_REQUEST, verified, {
        apiKey: 'test-key',
        fetchImpl: errFetch,
      }),
    ).toEqual(verified);

    const badShapeFetch = vi.fn(async () =>
      new Response(JSON.stringify({ results: {} }), { status: 200 }),
    );
    expect(
      await evaluateUpdateWithPrism(BASE_REQUEST, verified, {
        apiKey: 'test-key',
        fetchImpl: badShapeFetch,
      }),
    ).toEqual(verified);

    const slowFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    expect(
      await evaluateUpdateWithPrism(BASE_REQUEST, verified, {
        apiKey: 'test-key',
        timeoutMs: 10,
        fetchImpl: slowFetch,
      }),
    ).toEqual(verified);
  });
});
