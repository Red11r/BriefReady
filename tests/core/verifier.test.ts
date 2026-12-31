import { describe, expect, it } from 'vitest';
import type { PhaseAExtraction, Span } from '@/lib/contracts';
import { buildRenderRuns, verifyExtraction } from '@/lib/verifier';

function emptyExtraction(overrides: Partial<PhaseAExtraction> = {}): PhaseAExtraction {
  return {
    isProjectRequest: true,
    detectedProjectType: 'website',
    spans: [],
    ambiguousItems: [],
    missingItems: [],
    fields: [],
    checklist: [],
    conflicts: [],
    ...overrides,
  };
}

describe('verifyExtraction', () => {
  it('matches exact verbatim quotes and initializes questions to []', () => {
    const text = 'Need a React website with Razorpay checkout and admin panel.';
    const { analysis, verificationMeta } = verifyExtraction(
      emptyExtraction({
        spans: [
          {
            id: 's1',
            quote: 'Razorpay checkout',
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: ['f1'],
          },
        ],
        fields: [
          {
            id: 'f1',
            key: 'deliverables',
            label: 'Deliverables',
            value: 'Razorpay checkout',
            origin: 'quote',
            spanIds: ['s1'],
            currencyConfirmed: null,
          },
        ],
      }),
      text,
    );

    expect(analysis.questions).toEqual([]);
    expect(analysis.spans[0].verificationStatus).toBe('exact');
    expect(analysis.spans[0].start).toBe(text.indexOf('Razorpay checkout'));
    expect(analysis.spans[0].end).toBe(
      text.indexOf('Razorpay checkout') + 'Razorpay checkout'.length,
    );
    expect(text.slice(analysis.spans[0].start!, analysis.spans[0].end!)).toBe('Razorpay checkout');
    expect(analysis.fields[0].origin).toBe('quote');
    expect(verificationMeta.totalSpans).toBe(1);
    expect(verificationMeta.exactCount).toBe(1);
    expect(verificationMeta.normalizedCount).toBe(0);
    expect(verificationMeta.unverifiedCount).toBe(0);
    expect(verificationMeta.downgradedItemIds).toEqual([]);
    expect(verificationMeta.clashRuleCount).toBe(0);
    expect(verificationMeta.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('resolves repeated quotes using offsetHint and non-overlapping fallback', () => {
    const text = 'Phase 1 needs payment. Phase 2 also needs payment. Final QA checks payment.';
    const first = text.indexOf('payment');
    const second = text.indexOf('payment', first + 1);
    const third = text.indexOf('payment', second + 1);

    const { analysis } = verifyExtraction(
      emptyExtraction({
        spans: [
          { id: 's-third', quote: 'payment', offsetHint: third + 1, kind: 'fact', linkedItemIds: [] },
          { id: 's-first', quote: 'payment', offsetHint: null, kind: 'fact', linkedItemIds: [] },
          { id: 's-second', quote: 'payment', offsetHint: null, kind: 'fact', linkedItemIds: [] },
        ],
      }),
      text,
    );

    expect(analysis.spans[0].start).toBe(third);
    expect(analysis.spans[1].start).toBe(first);
    expect(analysis.spans[2].start).toBe(second);
    for (const s of analysis.spans) {
      expect(s.verificationStatus).toBe('exact');
      expect(text.slice(s.start!, s.end!)).toBe('payment');
    }
  });

  it('falls back to normalized matching for CRLF, CR, whitespace collapse, and case', () => {
    const text = 'Build a\r\n   Modern\rE-Commerce   Store';
    const { analysis, verificationMeta } = verifyExtraction(
      emptyExtraction({
        spans: [
          {
            id: 's1',
            quote: 'build a modern e-commerce store',
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: ['f1'],
          },
        ],
        fields: [
          {
            id: 'f1',
            key: 'goal',
            label: 'Goal',
            value: 'Modern e-commerce store',
            origin: 'quote',
            spanIds: ['s1'],
            currencyConfirmed: null,
          },
        ],
      }),
      text,
    );

    expect(analysis.spans[0].verificationStatus).toBe('normalized');
    expect(text.slice(analysis.spans[0].start!, analysis.spans[0].end!)).toBe(text);
    expect(analysis.fields[0].origin).toBe('quote');
    expect(verificationMeta.normalizedCount).toBe(1);
    expect(verificationMeta.downgradedItemIds).toEqual([]);
  });

  it('normalizes smart quotes, Unicode dashes, and zero-width characters accurately', () => {
    const text = 'Client said \u201cLaunch\u200B\u2014fast\u201d with \u2018clean\uFEFF\u2019 UX – 2\u22123 weeks.';
    const { analysis } = verifyExtraction(
      emptyExtraction({
        spans: [
          {
            id: 's1',
            quote: '"launch-fast" with \'clean\' ux - 2-3 weeks',
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: [],
          },
        ],
      }),
      text,
    );

    const span = analysis.spans[0];
    expect(span.verificationStatus).toBe('normalized');
    expect(text.slice(span.start!, span.end!)).toBe(
      '\u201cLaunch\u200B\u2014fast\u201d with \u2018clean\uFEFF\u2019 UX – 2\u22123 weeks',
    );
  });

  it('preserves exact UTF-16 offsets around emojis and surrogate pairs', () => {
    const text = 'Hey bro 🔥🚀 need mast sa website + Razorpay 💳 asap!';
    const { analysis } = verifyExtraction(
      emptyExtraction({
        spans: [
          { id: 's1', quote: '🔥🚀 need mast sa website', offsetHint: null, kind: 'ambiguous', linkedItemIds: [] },
          { id: 's2', quote: 'razorpay 💳 asap', offsetHint: null, kind: 'fact', linkedItemIds: [] },
        ],
      }),
      text,
    );

    expect(analysis.spans[0].verificationStatus).toBe('exact');
    expect(text.slice(analysis.spans[0].start!, analysis.spans[0].end!)).toBe(
      '🔥🚀 need mast sa website',
    );
    expect(analysis.spans[1].verificationStatus).toBe('normalized');
    expect(text.slice(analysis.spans[1].start!, analysis.spans[1].end!)).toBe('Razorpay 💳 asap');
  });

  it('downgrades paraphrased/missing quotes and propagates needs_review to linked items', () => {
    const text = 'Need a simple gym booking app with class schedule.';
    const { analysis, verificationMeta } = verifyExtraction(
      emptyExtraction({
        spans: [
          {
            id: 's-bad',
            quote: 'fitness app with diet tracker and AI coach',
            offsetHint: 12,
            kind: 'fact',
            linkedItemIds: ['f-bad', 'c-bad', 'a-bad'],
          },
          {
            id: 's-good',
            quote: 'class schedule',
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: ['c-good'],
          },
        ],
        fields: [
          {
            id: 'f-bad',
            key: 'deliverables',
            label: 'Deliverables',
            value: 'Diet tracker & AI coach',
            origin: 'quote',
            spanIds: ['s-bad'],
            currencyConfirmed: null,
          },
          {
            id: 'f-empty',
            key: 'budget',
            label: 'Budget',
            value: '50k',
            origin: 'quote',
            spanIds: [],
            currencyConfirmed: null,
          },
        ],
        checklist: [
          {
            id: 'c-bad',
            label: 'AI coach',
            category: 'features',
            origin: 'quote',
            spanIds: ['s-bad'],
            status: 'confirmed',
          },
          {
            id: 'c-good',
            label: 'Class schedule',
            category: 'features',
            origin: 'quote',
            spanIds: ['s-good'],
            status: 'confirmed',
          },
        ],
        ambiguousItems: [
          {
            id: 'a-bad',
            term: 'AI coach',
            reason: 'Hallucinated span does not exist.',
            spanId: 's-bad',
          },
          {
            id: 'a-null',
            term: 'simple',
            reason: 'No span attached.',
            spanId: null,
          },
          {
            id: 'a-good',
            term: 'class schedule',
            reason: 'Unclear if recurring or one-off.',
            spanId: 's-good',
          },
        ],
      }),
      text,
    );

    const badSpan = analysis.spans.find((s) => s.id === 's-bad')!;
    expect(badSpan.verificationStatus).toBe('unverified');
    expect(badSpan.start).toBeNull();
    expect(badSpan.end).toBeNull();

    // Downgraded fields/checklist/ambiguous items
    expect(analysis.fields.find((f) => f.id === 'f-bad')!.origin).toBe('needs_review');
    expect(analysis.fields.find((f) => f.id === 'f-empty')!.origin).toBe('needs_review');
    expect(analysis.checklist.find((c) => c.id === 'c-bad')!.origin).toBe('needs_review');
    expect(analysis.checklist.find((c) => c.id === 'c-bad')!.status).toBe('needs_review');
    expect(analysis.ambiguousItems.find((a) => a.id === 'a-bad')!.origin).toBe('needs_review');
    expect(analysis.ambiguousItems.find((a) => a.id === 'a-null')!.origin).toBe('needs_review');

    // Verified items stay verified
    expect(analysis.checklist.find((c) => c.id === 'c-good')!.origin).toBe('quote');
    expect(analysis.checklist.find((c) => c.id === 'c-good')!.status).toBe('confirmed');
    expect(analysis.ambiguousItems.find((a) => a.id === 'a-good')!.origin).toBe('quote');

    // Deduped downgraded IDs + accurate counts
    expect(verificationMeta.unverifiedCount).toBe(1);
    expect(verificationMeta.exactCount).toBe(1);
    expect(verificationMeta.downgradedItemIds).toEqual(
      expect.arrayContaining(['f-bad', 'f-empty', 'c-bad', 'a-bad', 'a-null']),
    );
    expect(new Set(verificationMeta.downgradedItemIds).size).toBe(
      verificationMeta.downgradedItemIds.length,
    );
    expect(verificationMeta.downgradedItemIds).not.toContain('c-good');
    expect(verificationMeta.downgradedItemIds).not.toContain('a-good');
  });

  it('sanitizes negative offsetHint to null and clamps needs_review checklist away from confirmed', () => {
    const { analysis } = verifyExtraction(
      emptyExtraction({
        spans: [
          { id: 's1', quote: 'website', offsetHint: -5, kind: 'fact', linkedItemIds: [] },
        ],
        checklist: [
          {
            id: 'c1',
            label: 'Unverified item',
            category: 'scope',
            origin: 'needs_review',
            spanIds: [],
            status: 'confirmed',
          },
        ],
      }),
      'Need a website',
    );

    expect(analysis.spans[0].offsetHint).toBeNull();
    expect(analysis.checklist[0].status).toBe('needs_review');
  });

  it('completes verification in under 50ms on a 15,000-char brief', () => {
    const chunk =
      'Client email note: we need a responsive website with Stripe payments, admin dashboard, and mobile polish. ';
    const text = chunk.repeat(Math.ceil(15_000 / chunk.length)).slice(0, 15_000);
    const spans = Array.from({ length: 40 }, (_, i) => ({
      id: `s-${i}`,
      quote:
        i % 4 === 0
          ? 'totally fabricated requirement that is not present anywhere'
          : i % 3 === 0
            ? 'stripe  payments,   admin dashboard'
            : 'responsive website',
      offsetHint: (i * 300) % 14_000,
      kind: 'fact' as const,
      linkedItemIds: [`f-${i}`],
    }));

    const { verificationMeta } = verifyExtraction(emptyExtraction({ spans }), text);
    expect(verificationMeta.totalSpans).toBe(40);
    expect(verificationMeta.durationMs).toBeLessThan(50);
  });

  it('downgrades partial unverified spanIds, dedups span IDs, clamps ai_suggestion, checks empty quote fields, and clears bad conflict spanIds', () => {
    const text = 'Need a website with Razorpay checkout.';
    const { analysis, verificationMeta } = verifyExtraction(
      emptyExtraction({
        spans: [
          { id: 'sp', quote: 'website', offsetHint: 0, kind: 'fact', linkedItemIds: ['f-mix'] },
          { id: 'sp', quote: 'Razorpay checkout', offsetHint: 20, kind: 'fact', linkedItemIds: [] },
          { id: 'sp-bad', quote: 'cryptocurrency wallet', offsetHint: null, kind: 'fact', linkedItemIds: ['f-mix', 'c-mix'] },
        ],
        fields: [
          { id: 'f-mix', key: 'goal', label: 'Goal', value: 'Web + crypto', origin: 'quote', spanIds: ['sp', 'sp-bad'], currencyConfirmed: null },
          { id: 'f-blank', key: 'budget', label: 'Budget', value: '   ', origin: 'quote', spanIds: ['sp'], currencyConfirmed: null },
        ],
        checklist: [
          { id: 'c-mix', label: 'Crypto', category: 'Scope', origin: 'quote', spanIds: ['sp', 'sp-bad'], status: 'confirmed' },
          { id: 'c-ai', label: 'Blog', category: 'Scope', origin: 'ai_suggestion', spanIds: [], status: 'confirmed' },
        ],
        conflicts: [
          {
            id: 'cf-1',
            type: 'budget_vs_scope',
            title: 'Clash',
            summary: 'Check claim',
            rawClaims: [
              { claim: 'website', spanId: 'sp' },
              { claim: 'crypto', spanId: 'sp-bad' },
              { claim: 'ghost', spanId: 'does-not-exist' },
            ],
            severity: 'blocker',
          },
        ],
      }),
      text,
    );

    expect(analysis.spans.map((s) => s.id)).toEqual(['sp', 'sp-2', 'sp-bad']);
    expect(analysis.fields.find((f) => f.id === 'f-mix')?.origin).toBe('needs_review');
    expect(analysis.fields.find((f) => f.id === 'f-blank')?.origin).toBe('needs_review');
    expect(analysis.checklist.find((c) => c.id === 'c-mix')?.origin).toBe('needs_review');
    expect(analysis.checklist.find((c) => c.id === 'c-mix')?.status).toBe('needs_review');
    expect(analysis.checklist.find((c) => c.id === 'c-ai')?.status).toBe('tbc');
    expect(analysis.conflicts[0].rawClaims.map((rc) => rc.spanId)).toEqual(['sp', null, null]);
    expect(verificationMeta.downgradedItemIds).toEqual(
      expect.arrayContaining(['f-mix', 'f-blank', 'c-mix']),
    );
  });
});

describe('buildRenderRuns', () => {
  it('merges overlapping verified spans with clash > ambiguous > verified priority and excludes unverified', () => {
    const spans: Span[] = [
      {
        id: 's-fact',
        quote: '0..20',
        start: 0,
        end: 20,
        offsetHint: null,
        kind: 'fact',
        linkedItemIds: ['f1'],
        verificationStatus: 'exact',
      },
      {
        id: 's-amb',
        quote: '10..30',
        start: 10,
        end: 30,
        offsetHint: null,
        kind: 'ambiguous',
        linkedItemIds: ['a1'],
        verificationStatus: 'normalized',
      },
      {
        id: 's-clash',
        quote: '15..25',
        start: 15,
        end: 25,
        offsetHint: null,
        kind: 'clash',
        linkedItemIds: ['x1'],
        verificationStatus: 'exact',
      },
      {
        id: 's-unverified',
        quote: 'missing',
        start: null,
        end: null,
        offsetHint: null,
        kind: 'fact',
        linkedItemIds: ['bad'],
        verificationStatus: 'unverified',
      },
    ];

    const runs = buildRenderRuns(40, spans);
    expect(runs).toEqual([
      { start: 0, end: 10, highlight: 'verified', spanIds: ['s-fact'], linkedItemIds: ['f1'] },
      {
        start: 10,
        end: 15,
        highlight: 'ambiguous',
        spanIds: ['s-fact', 's-amb'],
        linkedItemIds: ['f1', 'a1'],
      },
      {
        start: 15,
        end: 20,
        highlight: 'clash',
        spanIds: ['s-fact', 's-amb', 's-clash'],
        linkedItemIds: ['f1', 'a1', 'x1'],
      },
      {
        start: 20,
        end: 25,
        highlight: 'clash',
        spanIds: ['s-amb', 's-clash'],
        linkedItemIds: ['a1', 'x1'],
      },
      { start: 25, end: 30, highlight: 'ambiguous', spanIds: ['s-amb'], linkedItemIds: ['a1'] },
      { start: 30, end: 40, highlight: 'none', spanIds: [], linkedItemIds: [] },
    ]);
  });

  it('returns empty array for zero length and single none run when no verified spans exist', () => {
    expect(buildRenderRuns(0, [])).toEqual([]);
    expect(
      buildRenderRuns(12, [
        {
          id: 'u1',
          quote: 'nope',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'unverified',
        },
      ]),
    ).toEqual([{ start: 0, end: 12, highlight: 'none', spanIds: [], linkedItemIds: [] }]);
  });
});
