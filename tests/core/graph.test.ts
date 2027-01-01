import { describe, expect, it } from 'vitest';
import {
  BriefExportSchema,
  type BriefAnalysis,
  type VerificationMeta,
} from '@/lib/contracts';
import { computeKnowledgeGraphSummary, serializeBriefExport } from '@/lib/graph';
import { computeReadiness } from '@/lib/readiness';

const BASE_META: VerificationMeta = {
  totalSpans: 2,
  exactCount: 1,
  normalizedCount: 0,
  unverifiedCount: 1,
  downgradedItemIds: ['chk-ig'],
  durationMs: 12,
  clashRuleCount: 4,
};

const VALID_SAMPLE_ANALYSIS: BriefAnalysis = {
  isProjectRequest: true,
  detectedProjectType: 'website',
  spans: [
    {
      id: 'sp-goal',
      quote: 'sneaker reselling shop',
      start: 0,
      end: 22,
      offsetHint: 0,
      kind: 'fact',
      linkedItemIds: ['fld-goal'],
      verificationStatus: 'exact',
    },
    {
      id: 'sp-ig',
      quote: 'Instagram sync',
      start: null,
      end: null,
      offsetHint: null,
      kind: 'fact',
      linkedItemIds: ['chk-ig'],
      verificationStatus: 'unverified',
    },
  ],
  ambiguousItems: [],
  missingItems: [
    {
      id: 'miss-budget',
      field: 'budget',
      label: 'Budget',
      reason: 'Not decided yet.',
      severity: 'blocker',
    },
  ],
  fields: [
    {
      id: 'fld-goal',
      key: 'goal',
      label: 'Goal',
      value: 'Sneaker reselling website',
      origin: 'quote',
      spanIds: ['sp-goal'],
    },
  ],
  checklist: [
    {
      id: 'chk-stock',
      category: 'Storefront',
      label: 'Stock tracking',
      status: 'tbc',
      origin: 'ai_suggestion',
      spanIds: [],
    },
    {
      id: 'chk-ig',
      category: 'Integrations',
      label: 'Instagram sync',
      status: 'needs_review',
      origin: 'needs_review',
      spanIds: ['sp-ig'],
    },
  ],
  questions: [
    {
      id: 'q-1',
      rank: 1,
      prompt: 'What is your budget range?',
      whyItMatters: 'Defines build scope.',
      linkedGapIds: ['miss-budget'],
      options: [
        { id: 'o-a', label: 'A', text: 'Under ₹25k', impact: 'Lean template' },
        { id: 'o-b', label: 'B', text: '₹25k–₹60k', impact: 'Custom setup' },
        { id: 'o-c', label: 'C', text: '₹60k+', impact: 'Full custom' },
      ],
      selectedOptionId: null,
      resolvedValue: null,
    },
  ],
  conflicts: [],
};

function assertNoDanglingIds(exported: ReturnType<typeof serializeBriefExport>) {
  const spanIds = new Set(exported.spans.map((s) => s.id));
  const itemIds = new Set<string>([
    ...exported.fields.map((f) => f.id),
    ...exported.checklist.map((c) => c.id),
    ...exported.ambiguousItems.map((a) => a.id),
    ...exported.missingItems.map((m) => m.id),
    ...exported.conflicts.map((cf) => cf.id),
    ...exported.questions.map((q) => q.id),
  ]);
  const gapIds = new Set<string>([
    ...exported.missingItems.map((m) => m.id),
    ...exported.ambiguousItems.map((a) => a.id),
    ...exported.conflicts.map((cf) => cf.id),
    ...exported.checklist.map((c) => c.id),
    ...exported.fields.map((f) => f.id),
  ]);

  for (const span of exported.spans) {
    for (const id of span.linkedItemIds) {
      expect(itemIds.has(id)).toBe(true);
    }
  }
  for (const field of exported.fields) {
    for (const id of field.spanIds) {
      expect(spanIds.has(id)).toBe(true);
    }
  }
  for (const item of exported.checklist) {
    for (const id of item.spanIds) {
      expect(spanIds.has(id)).toBe(true);
    }
  }
  for (const amb of exported.ambiguousItems) {
    if (amb.spanId !== null) {
      expect(spanIds.has(amb.spanId)).toBe(true);
    }
  }
  for (const conflict of exported.conflicts) {
    for (const claim of conflict.rawClaims) {
      if (claim.spanId !== null) {
        expect(spanIds.has(claim.spanId)).toBe(true);
      }
    }
  }
  for (const q of exported.questions) {
    for (const id of q.linkedGapIds) {
      expect(gapIds.has(id)).toBe(true);
    }
  }
}

describe('serializeBriefExport', () => {
  it('serializes a valid analysis cleanly with zero dangling IDs', () => {
    const readiness = computeReadiness(VALID_SAMPLE_ANALYSIS);
    const exported = serializeBriefExport({
      analysis: VALID_SAMPLE_ANALYSIS,
      verificationMeta: BASE_META,
      source: 'live',
      projectType: VALID_SAMPLE_ANALYSIS.detectedProjectType,
      readinessScore: readiness.score,
      exportedAt: '2026-12-29T12:00:00.000Z',
    });

    expect(() => BriefExportSchema.parse(exported)).not.toThrow();
    assertNoDanglingIds(exported);
  });

  it('prunes intentionally injected dangling IDs across all entity collections', () => {
    const dirtyAnalysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [
        {
          id: 'sp-1',
          quote: 'clinic website',
          start: 0,
          end: 14,
          offsetHint: 0,
          kind: 'fact',
          linkedItemIds: ['fld-1', 'ghost-item'],
          verificationStatus: 'exact',
        },
      ],
      ambiguousItems: [
        {
          id: 'amb-1',
          term: 'modern',
          reason: 'Subjective',
          spanId: 'ghost-span',
          origin: 'quote',
        },
      ],
      missingItems: [
        {
          id: 'miss-1',
          field: 'budget',
          label: 'Budget',
          reason: 'Not specified',
          severity: 'blocker',
        },
      ],
      fields: [
        {
          id: 'fld-1',
          key: 'goal',
          label: 'Goal',
          value: 'Clinic website',
          origin: 'quote',
          spanIds: ['sp-1', 'ghost-span'],
        },
      ],
      checklist: [
        {
          id: 'chk-1',
          label: 'Booking flow',
          category: 'Core',
          origin: 'needs_review',
          spanIds: ['ghost-span'],
          status: 'needs_review',
        },
      ],
      questions: [
        {
          id: 'q-1',
          rank: 1,
          prompt: 'What budget?',
          whyItMatters: 'Scoping',
          linkedGapIds: ['miss-1', 'ghost-gap'],
          options: [
            { id: 'opt-a', label: 'A', text: 'Under ₹50k', impact: 'MVP' },
          ],
          selectedOptionId: 'ghost-option',
          resolvedValue: 'Stale resolved value',
        },
      ],
      conflicts: [
        {
          id: 'cf-1',
          type: 'budget_vs_scope',
          title: 'Clash',
          summary: 'Conflict',
          rawClaims: [{ claim: 'cheap clone', spanId: 'ghost-span' }],
          severity: 'blocker',
        },
      ],
    };

    const exported = serializeBriefExport({
      analysis: dirtyAnalysis,
      verificationMeta: {
        totalSpans: 1,
        exactCount: 1,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: ['chk-1', 'ghost-downgraded'],
        durationMs: 2,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: 'website',
      readinessScore: 25,
      exportedAt: '2026-12-29T12:00:00.000Z',
    });

    assertNoDanglingIds(exported);
    expect(exported.spans[0].linkedItemIds).toEqual(['fld-1']);
    expect(exported.fields[0].spanIds).toEqual(['sp-1']);
    expect(exported.checklist[0].spanIds).toEqual([]);
    expect(exported.ambiguousItems[0].spanId).toBeNull();
    expect(exported.ambiguousItems[0].origin).toBe('needs_review');
    expect(exported.conflicts[0].rawClaims[0].spanId).toBeNull();
    expect(exported.questions[0].linkedGapIds).toEqual(['miss-1']);
    expect(exported.questions[0].selectedOptionId).toBeNull();
    expect(exported.questions[0].resolvedValue).toBeNull();
    expect(exported.verificationMeta.downgradedItemIds).toEqual(
      expect.arrayContaining(['chk-1', 'amb-1']),
    );
    expect(exported.verificationMeta.downgradedItemIds).not.toContain('ghost-downgraded');
    expect(exported.openQuestionIds).toEqual(['q-1']);
  });

  it('excludes needs_review, ai_suggestion, and tbc items from confirmedFieldIds', () => {
    const exported = serializeBriefExport({
      analysis: VALID_SAMPLE_ANALYSIS,
      verificationMeta: BASE_META,
      source: 'live',
      projectType: VALID_SAMPLE_ANALYSIS.detectedProjectType,
      readinessScore: computeReadiness(VALID_SAMPLE_ANALYSIS).score,
    });

    // chk-stock (ai_suggestion / tbc) and chk-ig (needs_review) are unresolved
    expect(exported.unresolvedItemIds).toContain('chk-stock');
    expect(exported.unresolvedItemIds).toContain('chk-ig');
    expect(exported.unresolvedItemIds).toContain('miss-budget');
    expect(exported.confirmedFieldIds).not.toContain('chk-stock');
    expect(exported.confirmedFieldIds).not.toContain('chk-ig');
    expect(exported.confirmedFieldIds).toContain('fld-goal');
  });

  it('handles empty / non-project briefs validly', () => {
    const exported = serializeBriefExport({
      analysis: {
        isProjectRequest: false,
        detectedProjectType: null,
        spans: [],
        ambiguousItems: [],
        missingItems: [],
        fields: [],
        checklist: [],
        questions: [],
        conflicts: [],
      },
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 0,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: null,
      readinessScore: 0,
    });

    expect(exported.isProjectRequest).toBe(false);
    expect(exported.readinessScore).toBe(0);
    expect(exported.confirmedFieldIds).toEqual([]);
    expect(exported.unresolvedItemIds).toEqual([]);
    expect(exported.openQuestionIds).toEqual([]);
  });

  it('downgrades span-less quote items, adds needs_review ambiguousItems, and filters conflict spanIds against verified spans', () => {
    const exported = serializeBriefExport({
      analysis: {
        isProjectRequest: true,
        detectedProjectType: 'website',
        spans: [
          {
            id: 'sp-unv',
            quote: 'invented quote',
            start: null,
            end: null,
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: ['f-q', 'c-q'],
            verificationStatus: 'unverified',
          },
        ],
        ambiguousItems: [
          {
            id: 'amb-unv',
            term: 'modern',
            reason: 'Unverified',
            spanId: 'sp-unv',
            origin: 'needs_review',
          },
          {
            id: 'amb-quote',
            term: 'classic',
            reason: 'Needs clarification',
            spanId: null,
            origin: 'quote',
          },
        ],
        missingItems: [],
        fields: [
          {
            id: 'f-q',
            key: 'goal',
            label: 'Goal',
            value: 'Invented',
            origin: 'quote',
            spanIds: ['sp-unv', 'ghost'],
          },
        ],
        checklist: [
          {
            id: 'c-q',
            label: 'Feature',
            category: 'Core',
            origin: 'quote',
            spanIds: ['sp-unv'],
            status: 'confirmed',
          },
        ],
        questions: [],
        conflicts: [
          {
            id: 'cf-1',
            type: 'other',
            title: 'Notice',
            summary: 'Check',
            rawClaims: [{ claim: 'invented', spanId: 'sp-unv' }],
            severity: 'warning',
          },
        ],
      },
      verificationMeta: {
        totalSpans: 1,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 1,
        downgradedItemIds: [],
        durationMs: 1,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: 'website',
      readinessScore: 0,
    });

    expect(exported.fields[0].origin).toBe('needs_review');
    expect(exported.fields[0].spanIds).toEqual([]);
    expect(exported.checklist[0].origin).toBe('needs_review');
    expect(exported.checklist[0].status).toBe('needs_review');
    expect(exported.ambiguousItems[1].origin).toBe('needs_review');
    expect(exported.conflicts[0].rawClaims[0].spanId).toBeNull();
    expect(exported.verificationMeta.downgradedItemIds).toEqual(
      expect.arrayContaining(['f-q', 'c-q', 'amb-quote']),
    );
    expect(exported.confirmedFieldIds).toEqual([]);
    expect(exported.unresolvedItemIds).toEqual(
      expect.arrayContaining(['f-q', 'c-q', 'amb-unv', 'amb-quote', 'cf-1']),
    );
  });

  it('excludes user_override ambiguousItems from unresolvedItemIds', () => {
    const exported = serializeBriefExport({
      analysis: {
        isProjectRequest: true,
        detectedProjectType: 'website',
        spans: [],
        ambiguousItems: [
          {
            id: 'amb-confirmed',
            term: 'modern',
            reason: 'Confirmed by user',
            spanId: null,
            origin: 'user_override',
          },
          {
            id: 'amb-open',
            term: 'fast',
            reason: 'Still ambiguous',
            spanId: null,
            origin: 'needs_review',
          },
        ],
        missingItems: [],
        fields: [],
        checklist: [],
        questions: [],
        conflicts: [],
      },
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 0,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: 'website',
      readinessScore: 0,
    });

    expect(exported.unresolvedItemIds).not.toContain('amb-confirmed');
    expect(exported.unresolvedItemIds).toContain('amb-open');
  });

  it('sanitizes dangling sourceQuestionId and counts valid question provenance edges', () => {
    const analysis = {
      isProjectRequest: true,
      detectedProjectType: 'website' as const,
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-budget',
          key: 'budget' as const,
          label: 'Budget',
          value: '50,000 (INR)',
          origin: 'user_override' as const,
          spanIds: [],
          sourceQuestionId: 'q-1',
        },
        {
          id: 'f-timeline',
          key: 'timeline' as const,
          label: 'Timeline',
          value: '4 weeks',
          origin: 'user_override' as const,
          spanIds: [],
          sourceQuestionId: 'q-missing',
        },
      ],
      checklist: [
        {
          id: 'chk-1',
          label: 'Admin dashboard',
          category: 'Scope',
          origin: 'user_override' as const,
          spanIds: [],
          status: 'confirmed' as const,
          sourceQuestionId: 'q-1',
        },
      ],
      questions: [
        {
          id: 'q-1',
          rank: 1,
          prompt: 'Which currency?',
          linkedGapIds: [],
          options: [
            { id: 'q-1-a', label: 'A' as const, text: 'INR' },
            { id: 'q-1-b', label: 'B' as const, text: 'USD' },
          ],
          selectedOptionId: 'q-1-a',
          resolvedValue: 'INR',
        },
      ],
      conflicts: [],
    };

    const exported = serializeBriefExport({
      analysis,
      verificationMeta: {
        totalSpans: 0,
        exactCount: 0,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 0,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: 'website',
      readinessScore: 100,
    });

    expect(exported.fields.find((f) => f.id === 'f-budget')?.sourceQuestionId).toBe(
      'q-1',
    );
    expect(
      exported.fields.find((f) => f.id === 'f-timeline')?.sourceQuestionId,
    ).toBeUndefined();
    expect(exported.checklist[0].sourceQuestionId).toBe('q-1');
    expect(computeKnowledgeGraphSummary(analysis).totalEdges).toBe(2);
  });
});
