import { describe, expect, it } from 'vitest';
import {
  mergeBriefTurn,
  parseShorthandReplies,
  resolvePendingConflict,
} from '@/lib/brief-merge';
import type { BriefAnalysis, UpdateResponse } from '@/lib/contracts';
import { buildCopiedQuestionsSnapshot, formatBriefSummary } from '@/lib/copy-templates';
import { computeKnowledgeGraphSummary, serializeBriefExport } from '@/lib/graph';
import {
  activeGaps,
  computeReadiness,
  isBriefEstimateReady,
  uncoveredGaps,
} from '@/lib/readiness';

function makeBaseAnalysis(): BriefAnalysis {
  return {
    isProjectRequest: true,
    detectedProjectType: 'website',
    spans: [
      {
        id: 'sp-1',
        sourceId: 'src-1',
        quote: 'aadha lakh',
        start: 0,
        end: 10,
        offsetHint: 0,
        kind: 'fact',
        linkedItemIds: ['f-budget'],
        verificationStatus: 'exact',
      },
    ],
    ambiguousItems: [
      {
        id: 'amb-curr',
        term: 'aadha lakh',
        reason: 'Currency not specified',
        spanId: 'sp-1',
        origin: 'quote',
      },
    ],
    missingItems: [
      {
        id: 'miss-timeline',
        field: 'timeline',
        label: 'Timeline',
        reason: 'Not specified',
        severity: 'blocker',
      },
    ],
    fields: [
      {
        id: 'f-budget',
        key: 'budget',
        label: 'Budget',
        value: '50,000 (currency TBC)',
        origin: 'quote',
        spanIds: ['sp-1'],
        currencyConfirmed: false,
      },
    ],
    checklist: [
      {
        id: 'chk-ig',
        label: 'Instagram sync',
        category: 'Integrations',
        origin: 'quote',
        spanIds: [],
        status: 'confirmed',
      },
    ],
    questions: [
      {
        id: 'q-curr',
        rank: 1,
        prompt: 'Which currency is 50,000 in?',
        kind: 'currency',
        tag: 'Currency',
        linkedGapIds: ['amb-curr'],
        options: [
          {
            id: 'opt-inr',
            label: 'A',
            text: 'INR (₹)',
            effects: [{ target: 'budget', action: 'set_currency', value: 'INR' }],
          },
          {
            id: 'opt-usd',
            label: 'B',
            text: 'USD ($)',
            effects: [{ target: 'budget', action: 'set_currency', value: 'USD' }],
          },
          {
            id: 'opt-other',
            label: 'C',
            text: 'Other — specify',
          },
        ],
        selectedOptionId: null,
        resolvedValue: null,
      },
      {
        id: 'q-time',
        rank: 2,
        prompt: 'Target launch window?',
        kind: 'missing',
        tag: 'Timeline',
        linkedGapIds: ['miss-timeline'],
        options: [
          {
            id: 'opt-2w',
            label: 'A',
            text: '2 weeks',
            effects: [{ target: 'timeline', action: 'set_field', value: '2 weeks' }],
          },
          {
            id: 'opt-4w',
            label: 'B',
            text: '1 month',
            effects: [{ target: 'timeline', action: 'set_field', value: '1 month' }],
          },
        ],
        selectedOptionId: null,
        resolvedValue: null,
      },
    ],
    conflicts: [],
    pendingConflicts: [],
  };
}

function makeUpdateDelta(overrides: Partial<UpdateResponse> = {}): UpdateResponse {
  return {
    sourceId: 'src-2',
    spans: [],
    fields: [],
    checklist: [],
    exclusions: [],
    ambiguousItems: [],
    conflicts: [],
    answerVerdicts: [],
    prismFlags: {
      available: true,
      missedInfo: false,
      missedInfoScore: 0.1,
      currencyExplicit: true,
      retriedForMissedInfo: false,
      tentativeSpanIds: [],
      correctionSpanIds: [],
    },
    sourceWarning: null,
    verificationMeta: {
      totalSpans: 0,
      exactCount: 0,
      normalizedCount: 0,
      unverifiedCount: 0,
      downgradedItemIds: [],
      durationMs: 2,
      clashRuleCount: 4,
    },
    source: 'live',
    ...overrides,
  };
}

describe('brief-merge', () => {
  it('applies staged option chips as user_override including currency confirmation', () => {
    const base = makeBaseAnalysis();
    const res = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-curr': 'opt-inr', 'q-time': 'opt-4w' },
      now: '2026-12-31T12:00:00.000Z',
    });

    const budget = res.analysis.fields.find((f) => f.key === 'budget');
    expect(budget?.value).toBe('50,000 (INR)');
    expect(budget?.currencyConfirmed).toBe(true);
    expect(budget?.origin).toBe('user_override');

    const timeline = res.analysis.fields.find((f) => f.key === 'timeline');
    expect(timeline?.value).toBe('1 month');
    expect(timeline?.origin).toBe('user_override');

    expect(res.appliedOptionCount).toBe(2);
    expect(res.pendingConflictsAdded).toBe(0);
    expect(res.answeredQuestionIds).toEqual(['q-curr', 'q-time']);
  });

  it('creates PendingConflict instead of silently overwriting a staged chip / user_override', () => {
    const base = makeBaseAnalysis();
    const delta = makeUpdateDelta({
      spans: [
        {
          id: 'sp-bud-2',
          sourceId: 'src-2',
          quote: 'Budget is ₹80k',
          start: 0,
          end: 14,
          offsetHint: 0,
          kind: 'fact',
          linkedItemIds: ['f-bud-2'],
          verificationStatus: 'exact',
        },
        {
          id: 'sp-plat-2',
          sourceId: 'src-2',
          quote: 'web app',
          start: 16,
          end: 23,
          offsetHint: 16,
          kind: 'fact',
          linkedItemIds: ['f-plat-2'],
          verificationStatus: 'exact',
        },
      ],
      fields: [
        {
          id: 'f-bud-2',
          key: 'budget',
          label: 'Budget',
          value: '₹80,000',
          origin: 'quote',
          spanIds: ['sp-bud-2'],
          currencyConfirmed: true,
        },
        {
          id: 'f-plat-2',
          key: 'platform',
          label: 'Platform',
          value: 'Web app',
          origin: 'quote',
          spanIds: ['sp-plat-2'],
        },
      ],
    });

    const res = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-curr': 'opt-inr' },
      updateDelta: delta,
    });

    // Protected budget stays at user_override value; conflict opened
    expect(res.analysis.fields.find((f) => f.key === 'budget')?.value).toBe('50,000 (INR)');
    expect(res.analysis.pendingConflicts).toHaveLength(1);
    expect(res.analysis.pendingConflicts?.[0].targetType).toBe('field');
    expect(res.analysis.pendingConflicts?.[0].incomingValue).toBe('₹80,000');

    // Unrelated verified fact commits normally!
    expect(res.analysis.fields.find((f) => f.key === 'platform')?.value).toBe('Web app');
    expect(res.analysis.fields.find((f) => f.key === 'platform')?.origin).toBe('quote');

    // Resolving with 'use_new' updates field as user_override and clears conflict
    const resolved = resolvePendingConflict(
      res.analysis,
      res.analysis.pendingConflicts![0].id,
      'use_new',
    );
    expect(resolved.analysis.pendingConflicts).toHaveLength(0);
    expect(resolved.analysis.fields.find((f) => f.key === 'budget')?.value).toBe('₹80,000');
    expect(resolved.analysis.fields.find((f) => f.key === 'budget')?.origin).toBe(
      'user_override',
    );
  });

  it('keeps currency TBC when Prism flags currencyExplicit=false on budget delta', () => {
    const base = makeBaseAnalysis();
    const res = mergeBriefTurn({
      analysis: { ...base, fields: [], ambiguousItems: [] },
      updateDelta: makeUpdateDelta({
        spans: [
          {
            id: 'sp-b',
            sourceId: 'src-2',
            quote: '50k',
            start: 0,
            end: 3,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-b'],
            verificationStatus: 'exact',
          },
        ],
        fields: [
          {
            id: 'f-b',
            key: 'budget',
            label: 'Budget',
            value: '50,000',
            origin: 'quote',
            spanIds: ['sp-b'],
          },
        ],
        prismFlags: {
          available: true,
          missedInfo: false,
          missedInfoScore: 0.2,
          currencyExplicit: false,
          retriedForMissedInfo: false,
          tentativeSpanIds: [],
          correctionSpanIds: [],
        },
      }),
    });

    const budget = res.analysis.fields.find((f) => f.key === 'budget');
    expect(budget?.value).toBe('50,000 (currency TBC)');
    expect(budget?.currencyConfirmed).toBe(false);
  });

  it('marks checklist items excluded instead of deleting and excludes them from readiness denominator', () => {
    const base = makeBaseAnalysis();
    const res = mergeBriefTurn({
      analysis: base,
      updateDelta: makeUpdateDelta({
        spans: [
          {
            id: 'sp-ex',
            sourceId: 'src-2',
            quote: 'skip Instagram sync',
            start: 0,
            end: 19,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: [],
            verificationStatus: 'exact',
          },
        ],
        exclusions: [
          {
            targetLabel: 'Instagram sync',
            matchedChecklistId: 'chk-ig',
            reason: 'Client dropped it',
            spanId: 'sp-ex',
            origin: 'quote',
          },
        ],
      }),
    });

    expect(res.analysis.checklist).toHaveLength(1);
    expect(res.analysis.checklist[0].excluded).toBe(true);
    expect(res.readiness.totalChecklist).toBe(0);
    expect(res.readiness.confirmedChecklist).toBe(0);
  });

  it('resolves copied-order shorthand "1B, 2A" strictly against snapshot and rejects edited options', () => {
    const base = makeBaseAnalysis();
    const snapshot = buildCopiedQuestionsSnapshot(base.questions, '2026-12-31T10:00:00.000Z');

    // Reorder current questions — snapshot must still resolve 1->q-curr, 2->q-time!
    const reordered = [...base.questions].reverse();
    const parsed = parseShorthandReplies('1B, 2A', snapshot, reordered);
    expect(parsed?.ambiguous).toBe(false);
    expect(parsed?.matched.map((m) => [m.questionId, m.optionId])).toEqual([
      ['q-curr', 'opt-usd'],
      ['q-time', 'opt-2w'],
    ]);

    // Natural sentence returns null (not shorthand)
    expect(parseShorthandReplies('We want 1B apartment photos', snapshot, reordered)).toBeNull();

    // Edited option text invalidates snapshot match safely
    const edited = base.questions.map((q) =>
      q.id === 'q-curr'
        ? {
            ...q,
            options: q.options.map((o) =>
              o.id === 'opt-usd' ? { ...o, text: 'EUR (€)' } : o,
            ),
          }
        : q,
    );
    expect(parseShorthandReplies('1B', snapshot, edited)?.ambiguous).toBe(true);
  });

  it('keeps tentative needs_confirmation replies unsettled and never credits needs_review deltas', () => {
    const base = makeBaseAnalysis();
    const res = mergeBriefTurn({
      analysis: base,
      updateDelta: makeUpdateDelta({
        spans: [
          {
            id: 'sp-unv',
            sourceId: 'src-2',
            quote: 'invented quote',
            start: null,
            end: null,
            offsetHint: null,
            kind: 'fact',
            linkedItemIds: ['f-plat'],
            verificationStatus: 'unverified',
          },
        ],
        fields: [
          {
            id: 'f-plat',
            key: 'platform',
            label: 'Platform',
            value: 'iOS app',
            origin: 'needs_review',
            spanIds: ['sp-unv'],
          },
        ],
        answerVerdicts: [
          {
            questionId: 'q-time',
            optionId: null,
            value: 'maybe Friday',
            spanId: null,
            verdict: 'needs_confirmation',
            isCorrection: false,
            note: 'Tentative timeline reply.',
          },
        ],
      }),
    });

    const platform = res.analysis.fields.find((f) => f.key === 'platform');
    expect(platform?.origin).toBe('needs_review');
    expect(res.readiness.confirmedFields).toBe(1); // only budget quote

    const qTime = res.analysis.questions.find((q) => q.id === 'q-time');
    expect(qTime?.responseStatus).toBe('needs_confirmation');
    expect(qTime?.prismNote).toBe('Tentative timeline reply.');
  });

  it('honors dismissedGapIds in activeGaps and isBriefEstimateReady', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [
        {
          id: 'miss-budget',
          field: 'budget',
          label: 'Budget',
          reason: 'Missing',
          severity: 'blocker',
        },
        {
          id: 'miss-aud',
          field: 'audience',
          label: 'Audience',
          reason: 'Optional',
          severity: 'info',
        },
      ],
      fields: [],
      checklist: [],
      questions: [],
      conflicts: [],
      pendingConflicts: [],
    };

    expect(isBriefEstimateReady(analysis)).toBe(false);

    // Dismissing blocker + synthesized core warning fields yields Ready even with info missing.
    const dismissed = [
      'miss-budget',
      'missing-core-goal',
      'missing-core-deliverables',
      'missing-core-timeline',
      'missing-core-platform',
    ];
    expect(activeGaps(analysis, { dismissedGapIds: dismissed }).missingItems.map((m) => m.id)).not.toContain('miss-budget');
    expect(isBriefEstimateReady(analysis, { dismissedGapIds: dismissed })).toBe(true);

    // Pending conflict blocks Ready even if all gaps are dismissed.
    expect(
      isBriefEstimateReady(
        {
          ...analysis,
          pendingConflicts: [
            {
              id: 'pc-1',
              targetType: 'field',
              targetId: 'f-1',
              fieldKey: 'budget',
              label: 'Budget',
              currentValue: '₹50k',
              incomingValue: '₹80k',
              incomingAction: 'set',
              incomingSpanId: null,
              questionIds: [],
              gapIds: [],
              incomingOrigin: 'quote',
            },
          ],
        },
        { dismissedGapIds: dismissed },
      ),
    ).toBe(false);
  });

  it('exports additive Round 2 metadata cleanly in brief.json with masked sources', () => {
    const base = makeBaseAnalysis();
    const readiness = computeReadiness(base);
    const exported = serializeBriefExport({
      analysis: base,
      verificationMeta: {
        totalSpans: 1,
        exactCount: 1,
        normalizedCount: 0,
        unverifiedCount: 0,
        downgradedItemIds: [],
        durationMs: 3,
        clashRuleCount: 4,
      },
      source: 'live',
      projectType: 'website',
      readinessScore: readiness.score,
      readinessBreakdown: readiness,
      sources: [
        {
          id: 'src-1',
          label: 'Source 1: Original brief',
          text: 'Contact me at boss@example.com for aadha lakh',
          submittedAt: '2026-12-31T10:00:00.000Z',
          piiEntries: [
            {
              id: 'pii-email-1',
              kind: 'email',
              placeholder: '[EMAIL_1]',
              original: 'boss@example.com',
              origStart: 14,
              origEnd: 30,
              maskedStart: 14,
              maskedEnd: 23,
            },
          ],
        },
      ],
      sourceMode: 'masked',
      turns: [
        {
          id: 'turn-1',
          sourceId: 'src-1',
          submittedAt: '2026-12-31T10:00:00.000Z',
          summary: 'Initial brief',
          appliedOptionCount: 0,
          addedFactsCount: 1,
          pendingConflictCount: 0,
          answeredQuestionIds: [],
        },
      ],
    });

    expect(exported.sources?.[0].text).toContain('[EMAIL_1]');
    expect(exported.sources?.[0].text).not.toContain('boss@example.com');
    expect(exported.turns).toHaveLength(1);
    expect(exported.readinessBreakdown?.score).toBe(readiness.score);
    expect(computeKnowledgeGraphSummary(base).totalNodes).toBeGreaterThan(0);
    expect(formatBriefSummary(base, readiness)).toContain('Readiness:');
  });

  it('does NOT settle a missing core-field gap when selecting a meta-option without set_field', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [
        {
          id: 'miss-budget',
          field: 'budget',
          label: 'Budget',
          reason: 'Client deferred budget until design.',
          severity: 'blocker',
        },
      ],
      fields: [],
      checklist: [],
      questions: [
        {
          id: 'q-budget-meta',
          rank: 1,
          prompt: 'Can you give a rough budget range now, or proceed design-first and price later?',
          kind: 'missing',
          tag: 'Budget',
          linkedGapIds: ['miss-budget'],
          options: [
            {
              id: 'opt-range-now',
              label: 'A',
              text: 'Provide a rough range now (e.g., ₹50k–₹1L) so scope can be sized accordingly',
              effects: [],
            },
            {
              id: 'opt-concrete',
              label: 'B',
              text: '₹50k–₹1L',
              effects: [{ target: 'budget', action: 'set_field', value: '₹50k–₹1L' }],
            },
            {
              id: 'opt-defer',
              label: 'C',
              text: 'Design-first, price later',
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      conflicts: [],
      pendingConflicts: [],
    };

    const metaRes = mergeBriefTurn({
      analysis,
      stagedSelections: { 'q-budget-meta': 'opt-range-now' },
      now: '2026-12-31T12:00:00.000Z',
    });
    const answered = metaRes.analysis.questions[0];
    expect(answered.selectedOptionId).toBe('opt-range-now');
    expect(answered.responseStatus).toBe('answered_option');
    expect(answered.settledGapIds).toEqual([]);
    expect(metaRes.analysis.fields.find((f) => f.key === 'budget')).toBeUndefined();
    expect(metaRes.readiness.confirmedFields).toBe(0);
    expect(activeGaps(metaRes.analysis).missingItems.map((m) => m.id)).toContain('miss-budget');
    expect(uncoveredGaps(metaRes.analysis).missingItems.map((m) => m.id)).toContain('miss-budget');
    expect(isBriefEstimateReady(metaRes.analysis)).toBe(false);

    // Concrete value option DOES settle miss-budget and credit Readiness.
    const concreteRes = mergeBriefTurn({
      analysis,
      stagedSelections: { 'q-budget-meta': 'opt-concrete' },
      now: '2026-12-31T12:01:00.000Z',
    });
    expect(concreteRes.analysis.questions[0].settledGapIds).toEqual(['miss-budget']);
    expect(concreteRes.analysis.fields.find((f) => f.key === 'budget')?.value).toBe('₹50k–₹1L');
    expect(concreteRes.readiness.confirmedFields).toBe(1);
    expect(activeGaps(concreteRes.analysis).missingItems.map((m) => m.id)).not.toContain('miss-budget');
    expect(uncoveredGaps(concreteRes.analysis).missingItems.map((m) => m.id)).not.toContain('miss-budget');
  });

  it('keeps currency ambiguity unsettled when picking "Other — specify" without set_currency', () => {
    const base = makeBaseAnalysis();
    const otherRes = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-curr': 'opt-other' },
      now: '2026-12-31T12:00:00.000Z',
    });
    expect(otherRes.analysis.questions.find((q) => q.id === 'q-curr')?.settledGapIds).toEqual([]);
    expect(activeGaps(otherRes.analysis).ambiguousItems.map((a) => a.id)).toContain('amb-curr');

    const inrRes = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-curr': 'opt-inr' },
      now: '2026-12-31T12:01:00.000Z',
    });
    expect(inrRes.analysis.questions.find((q) => q.id === 'q-curr')?.settledGapIds).toEqual(['amb-curr']);
    expect(activeGaps(inrRes.analysis).ambiguousItems.map((a) => a.id)).not.toContain('amb-curr');
  });

  it('surfaces needs_review/tentative budget over an empty or unconfirmed existing budget without crediting Readiness', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-budget-empty',
          key: 'budget',
          label: 'Budget',
          value: null,
          origin: 'needs_review',
          spanIds: [],
        },
      ],
      checklist: [],
      questions: [],
      conflicts: [],
      pendingConflicts: [],
    };

    const res = mergeBriefTurn({
      analysis,
      updateDelta: {
        sourceId: 'src-2',
        spans: [
          {
            id: 'sp-2',
            sourceId: 'src-2',
            quote: 'aadha lakh',
            start: 0,
            end: 10,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-b2'],
            verificationStatus: 'exact',
          },
        ],
        fields: [
          {
            id: 'f-b2',
            key: 'budget',
            label: 'Budget',
            value: '50,000',
            origin: 'needs_review',
            spanIds: ['sp-2'],
            currencyConfirmed: false,
          },
        ],
        checklist: [],
        exclusions: [],
        ambiguousItems: [],
        conflicts: [],
        answerVerdicts: [],
        prismFlags: {
          available: true,
          missedInfo: false,
          missedInfoScore: 0.1,
          currencyExplicit: false,
          retriedForMissedInfo: false,
          tentativeSpanIds: ['sp-2'],
          correctionSpanIds: [],
        },
        sourceWarning: null,
        verificationMeta: {
          totalSpans: 1,
          exactCount: 1,
          normalizedCount: 0,
          unverifiedCount: 0,
          downgradedItemIds: [],
          durationMs: 1,
          clashRuleCount: 4,
        },
        source: 'live',
      },
      now: '2026-12-31T12:05:00.000Z',
    });

    const budget = res.analysis.fields.find((f) => f.key === 'budget');
    expect(budget?.value).toBe('50,000 (currency TBC)');
    expect(budget?.origin).toBe('needs_review');
    expect(budget?.currencyConfirmed).toBe(false);
    expect(res.readiness.confirmedFields).toBe(0);

    // Still never overwrites a confirmed user_override budget with needs_review.
    const confirmedAnalysis: BriefAnalysis = {
      ...analysis,
      fields: [
        {
          id: 'f-budget-ok',
          key: 'budget',
          label: 'Budget',
          value: '₹80,000',
          origin: 'user_override',
          spanIds: [],
          currencyConfirmed: true,
        },
      ],
    };
    const protectedRes = mergeBriefTurn({
      analysis: confirmedAnalysis,
      updateDelta: {
        sourceId: 'src-2',
        spans: [],
        fields: [
          {
            id: 'f-b3',
            key: 'budget',
            label: 'Budget',
            value: '50,000',
            origin: 'needs_review',
            spanIds: [],
            currencyConfirmed: false,
          },
        ],
        checklist: [],
        exclusions: [],
        ambiguousItems: [],
        conflicts: [],
        answerVerdicts: [],
        prismFlags: {
          available: true,
          missedInfo: false,
          missedInfoScore: 0.1,
          currencyExplicit: false,
          retriedForMissedInfo: false,
          tentativeSpanIds: [],
          correctionSpanIds: [],
        },
        sourceWarning: null,
        verificationMeta: {
          totalSpans: 0,
          exactCount: 0,
          normalizedCount: 0,
          unverifiedCount: 0,
          downgradedItemIds: [],
          durationMs: 1,
          clashRuleCount: 4,
        },
        source: 'live',
      },
      now: '2026-12-31T12:06:00.000Z',
    });
    expect(protectedRes.analysis.fields.find((f) => f.key === 'budget')?.value).toBe('₹80,000');
  });

  it('preserves option.text when set_currency runs with no existing budget value', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [
        {
          id: 'amb-curr',
          term: 'aadha lakh',
          reason: 'Currency not specified.',
          spanId: null,
          origin: 'needs_review',
        },
      ],
      missingItems: [],
      fields: [],
      checklist: [],
      questions: [
        {
          id: 'q-curr',
          rank: 1,
          prompt: 'Which currency for 50,000?',
          kind: 'currency',
          tag: 'Currency',
          linkedGapIds: ['amb-curr'],
          options: [
            {
              id: 'opt-inr',
              label: 'A',
              text: 'INR (₹50,000)',
              effects: [{ target: 'budget', action: 'set_currency', value: 'INR' }],
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      conflicts: [],
      pendingConflicts: [],
    };

    const res = mergeBriefTurn({
      analysis,
      stagedSelections: { 'q-curr': 'opt-inr' },
      now: '2026-12-31T12:07:00.000Z',
    });
    const budget = res.analysis.fields.find((f) => f.key === 'budget');
    expect(budget?.value).toBe('INR (₹50,000)');
    expect(budget?.currencyConfirmed).toBe(true);
    expect(budget?.origin).toBe('user_override');
  });
});
