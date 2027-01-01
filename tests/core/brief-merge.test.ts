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
  BUDGET_CEILING_GAP_ID,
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

  it('resolves Contradictory Email scope clash on ₹15,000+, surfaces ceiling TBC, and reopens on new conflicting fixed budget', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'mobile_app',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-goal',
          key: 'goal',
          label: 'Goal',
          value: 'Full Swiggy-like food delivery clone',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-budget',
          key: 'budget',
          label: 'Budget',
          value: '₹15,000 fixed',
          origin: 'quote',
          spanIds: [],
        },
      ],
      checklist: [
        {
          id: 'chk-app',
          label: 'Customer app',
          category: 'Platform',
          origin: 'quote',
          status: 'confirmed',
          spanIds: [],
        },
      ],
      questions: [
        {
          id: 'q-clash',
          rank: 1,
          prompt: 'Budget ₹15,000 fixed conflicts with full multi-app scope. How should we proceed?',
          kind: 'clash',
          tag: 'Scope-Clash',
          linkedGapIds: ['cf-budget-scope'],
          options: [
            {
              id: 'opt-keep-flex',
              label: 'A',
              text: 'Keep full multi-app scope and increase budget above ₹15,000',
              effects: [
                { target: 'budget', action: 'set_field', value: '₹15,000+' },
                { target: 'chk-app', action: 'include_checklist', value: 'Customer app' },
              ],
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      conflicts: [
        {
          id: 'cf-budget-scope',
          type: 'budget_vs_scope',
          title: 'Budget vs. Scope Clash',
          summary: '₹15,000 fixed is too low for multi-app food delivery scope.',
          rawClaims: [
            { claim: 'Full Swiggy-like food delivery clone', spanId: null },
            { claim: '₹15,000 fixed', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
      pendingConflicts: [],
    };

    // Turn 1: User selects flexible budget option.
    const turn1 = mergeBriefTurn({
      analysis,
      stagedSelections: { 'q-clash': 'opt-keep-flex' },
      now: '2027-01-01T09:00:00.000Z',
    });
    const budget1 = turn1.analysis.fields.find((f) => f.key === 'budget');
    const app1 = turn1.analysis.checklist.find((c) => c.id === 'chk-app');
    expect(budget1?.value).toBe('₹15,000+');
    expect(budget1?.origin).toBe('user_override');
    expect(app1?.origin).toBe('user_override');
    expect(turn1.analysis.conflicts).toHaveLength(0);

    const active1 = activeGaps(turn1.analysis);
    expect(active1.conflicts).toHaveLength(0);
    expect(active1.missingItems.some((m) => m.id === BUDGET_CEILING_GAP_ID)).toBe(true);
    expect(turn1.isReady).toBe(false);

    // Turn 2: Unrelated follow-up edit keeps the clash suppressed.
    const turn2 = mergeBriefTurn({
      analysis: turn1.analysis,
      updateDelta: makeUpdateDelta({
        spans: [
          {
            id: 'sp-aud',
            quote: 'Delhi foodies',
            start: 0,
            end: 13,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-aud'],
            verificationStatus: 'exact',
            sourceId: 'src-2',
          },
        ],
        fields: [
          {
            id: 'f-aud',
            key: 'audience',
            label: 'Audience',
            value: 'Delhi foodies',
            origin: 'quote',
            spanIds: ['sp-aud'],
          },
        ],
      }),
      now: '2027-01-01T09:01:00.000Z',
    });
    expect(activeGaps(turn2.analysis).conflicts).toHaveLength(0);

    // Turn 3: User commits a conflicting fixed budget via PendingConflict "use_new".
    const conflictingUpdate = mergeBriefTurn({
      analysis: turn2.analysis,
      updateDelta: makeUpdateDelta({
        sourceId: 'src-3',
        spans: [
          {
            id: 'sp-bud',
            quote: '₹10,000 fixed',
            start: 0,
            end: 13,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-bud'],
            verificationStatus: 'exact',
            sourceId: 'src-3',
          },
        ],
        fields: [
          {
            id: 'f-bud',
            key: 'budget',
            label: 'Budget',
            value: '₹10,000 fixed',
            origin: 'quote',
            spanIds: ['sp-bud'],
          },
        ],
        prismFlags: {
          available: false,
          missedInfo: false,
          missedInfoScore: null,
          currencyExplicit: true,
          retriedForMissedInfo: false,
          tentativeSpanIds: [],
          correctionSpanIds: ['sp-bud'],
        },
      }),
      now: '2027-01-01T09:02:00.000Z',
    });
    expect(conflictingUpdate.analysis.pendingConflicts).toHaveLength(1);

    const reopened = resolvePendingConflict(
      conflictingUpdate.analysis,
      conflictingUpdate.analysis.pendingConflicts![0].id,
      'use_new',
      { now: '2027-01-01T09:03:00.000Z' },
    );
    const activeReopened = activeGaps(reopened.analysis);
    expect(activeReopened.conflicts).toHaveLength(1);
    expect(activeReopened.conflicts[0].type).toBe('budget_vs_scope');
    expect(activeReopened.missingItems.some((m) => m.id === BUDGET_CEILING_GAP_ID)).toBe(false);
  });

  it('deduplicates follow-up conflicts by claims instead of title', () => {
    const base: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'mobile_app',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [],
      checklist: [],
      questions: [],
      conflicts: [
        {
          id: 'cf-1',
          type: 'budget_vs_scope',
          title: 'Budget vs. Scope Clash',
          summary: '₹15,000 fixed is low.',
          rawClaims: [
            { claim: 'Swiggy clone', spanId: null },
            { claim: '₹15,000 fixed', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
      pendingConflicts: [],
    };

    const res = mergeBriefTurn({
      analysis: base,
      updateDelta: makeUpdateDelta({
        conflicts: [
          // Renamed duplicate — should collapse
          {
            id: 'cf-dup',
            type: 'budget_vs_scope',
            title: 'Low budget warning',
            summary: 'Same ₹15,000 fixed issue.',
            rawClaims: [
              { claim: 'Swiggy clone', spanId: null },
              { claim: '₹15,000', spanId: null },
            ],
            severity: 'blocker',
          },
          // Same generic title, different conflicting figures — should be kept
          {
            id: 'cf-new',
            type: 'budget_vs_scope',
            title: 'Budget vs. Scope Clash',
            summary: '₹5,000 vs ₹2,00,000 mismatch.',
            rawClaims: [
              { claim: '₹5,000', spanId: null },
              { claim: '₹2,00,000', spanId: null },
            ],
            severity: 'blocker',
          },
        ],
      }),
      now: '2027-01-01T09:04:00.000Z',
    });

    expect(res.analysis.conflicts.map((c) => c.id)).toEqual(['cf-1', 'cf-new']);
  });

  it('keeps missing-budget-ceiling open when selecting Keep flexible / TBC and settles it only with a bounded budget', () => {
    const base: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'mobile_app',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-goal',
          key: 'goal',
          label: 'Goal',
          value: 'Full Swiggy clone',
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-del',
          key: 'deliverables',
          label: 'Deliverables',
          value: 'Customer + rider apps',
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-plat',
          key: 'platform',
          label: 'Platform',
          value: 'iOS & Android',
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-time',
          key: 'timeline',
          label: 'Timeline',
          value: '6 weeks',
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-bud',
          key: 'budget',
          label: 'Budget',
          value: '₹15,000+',
          origin: 'user_override',
          spanIds: [],
          currencyConfirmed: true,
        },
      ],
      checklist: [],
      questions: [
        {
          id: 'q-ceiling',
          rank: 1,
          prompt: 'What is your revised upper budget ceiling?',
          kind: 'missing',
          tag: 'Budget',
          linkedGapIds: [BUDGET_CEILING_GAP_ID],
          options: [
            {
              id: 'opt-range',
              label: 'A',
              text: '₹50,000–₹1,00,000',
              effects: [
                { target: 'budget', action: 'set_field', value: '₹50,000–₹1,00,000' },
              ],
            },
            {
              id: 'opt-tbc',
              label: 'B',
              text: 'Keep flexible / confirm ceiling later',
            },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      conflicts: [],
      pendingConflicts: [],
    };

    const tbcRes = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-ceiling': 'opt-tbc' },
      now: '2027-01-01T10:00:00.000Z',
    });
    expect(tbcRes.analysis.questions[0].settledGapIds).toEqual([]);
    expect(
      activeGaps(tbcRes.analysis).missingItems.some(
        (m) => m.id === BUDGET_CEILING_GAP_ID,
      ),
    ).toBe(true);
    expect(tbcRes.isReady).toBe(false);

    // Selecting a bounded budget settles missing-budget-ceiling and makes brief ready.
    const boundedRes = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-ceiling': 'opt-range' },
      now: '2027-01-01T10:01:00.000Z',
    });
    expect(boundedRes.analysis.questions[0].settledGapIds).toEqual([
      BUDGET_CEILING_GAP_ID,
    ]);
    expect(
      activeGaps(boundedRes.analysis).missingItems.some(
        (m) => m.id === BUDGET_CEILING_GAP_ID,
      ),
    ).toBe(false);
    expect(boundedRes.isReady).toBe(true);

    // resolvePendingConflict with an open-ended incoming value keeps the ceiling gap open.
    const pendingRes = resolvePendingConflict(
      {
        ...base,
        pendingConflicts: [
          {
            id: 'pc-ceiling',
            targetType: 'question',
            targetId: 'q-ceiling',
            fieldKey: null,
            label: 'Budget',
            currentValue: 'Open',
            incomingValue: 'Keep flexible / confirm ceiling later',
            incomingAction: 'answer',
            incomingSpanId: null,
            questionIds: ['q-ceiling'],
            gapIds: [BUDGET_CEILING_GAP_ID],
            incomingOrigin: 'quote',
          },
        ],
      },
      'pc-ceiling',
      'use_new',
      { now: '2027-01-01T10:02:00.000Z' },
    );
    expect(pendingRes.analysis.questions[0].settledGapIds).toEqual([]);
    expect(
      activeGaps(pendingRes.analysis).missingItems.some(
        (m) => m.id === BUDGET_CEILING_GAP_ID,
      ),
    ).toBe(true);
  });

  it('tracks sourceQuestionId across option chips, shorthand spans, direct quotes, free-text answers, and conflict resolution', () => {
    const base = makeBaseAnalysis();

    // 1. Staged option chips set sourceQuestionId
    const chipRes = mergeBriefTurn({
      analysis: base,
      stagedSelections: { 'q-curr': 'opt-inr', 'q-time': 'opt-4w' },
      now: '2027-01-01T10:00:00.000Z',
    });
    expect(chipRes.analysis.fields.find((f) => f.key === 'budget')?.sourceQuestionId).toBe(
      'q-curr',
    );
    expect(chipRes.analysis.fields.find((f) => f.key === 'timeline')?.sourceQuestionId).toBe(
      'q-time',
    );

    // 2. Shorthand reply captures exact offsets and creates a verified span on sourceId
    const snapshot = buildCopiedQuestionsSnapshot(base.questions);
    const shorthand = parseShorthandReplies('1B, 2A', snapshot, base.questions);
    expect(shorthand?.ambiguous).toBe(false);
    expect(shorthand?.matched[0]).toMatchObject({ token: '1B', start: 0, end: 2 });
    expect(shorthand?.matched[1]).toMatchObject({ token: '2A', start: 4, end: 6 });

    const shRes = mergeBriefTurn({
      analysis: base,
      shorthandSelections: shorthand?.matched,
      sourceId: 'src-2',
      now: '2027-01-01T10:01:00.000Z',
    });
    const shSpans = shRes.analysis.spans.filter((s) => s.sourceId === 'src-2');
    expect(shSpans).toHaveLength(2);
    expect(shSpans[0]).toMatchObject({
      quote: '1B',
      start: 0,
      end: 2,
      verificationStatus: 'exact',
    });
    const qCurrSh = shRes.analysis.questions.find((q) => q.id === 'q-curr');
    expect(qCurrSh?.answerSpanIds).toEqual([shSpans[0].id]);
    expect(shRes.analysis.fields.find((f) => f.key === 'budget')?.sourceQuestionId).toBe(
      'q-curr',
    );

    // 3. Direct follow-up quote (no question verdict) clears sourceQuestionId
    const directRes = mergeBriefTurn({
      analysis: base,
      updateDelta: makeUpdateDelta({
        sourceId: 'src-3',
        spans: [
          {
            id: 'sp-direct',
            sourceId: 'src-3',
            quote: 'Timeline is 6 weeks',
            start: 0,
            end: 19,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-timeline'],
            verificationStatus: 'exact',
          },
        ],
        fields: [
          {
            id: 'f-timeline',
            key: 'timeline',
            label: 'Timeline',
            value: '6 weeks',
            origin: 'quote',
            spanIds: ['sp-direct'],
          },
        ],
      }),
      now: '2027-01-01T10:02:00.000Z',
    });
    const directTimeline = directRes.analysis.fields.find((f) => f.key === 'timeline');
    expect(directTimeline?.sourceQuestionId).toBeUndefined();
    expect(directTimeline?.spanIds).toContain('sp-direct');

    // 4. Free-text custom answer sharing the same span links field.sourceQuestionId
    const freeRes = mergeBriefTurn({
      analysis: base,
      updateDelta: makeUpdateDelta({
        sourceId: 'src-4',
        spans: [
          {
            id: 'sp-time-free',
            sourceId: 'src-4',
            quote: 'Need it before Diwali',
            start: 0,
            end: 21,
            offsetHint: 0,
            kind: 'fact',
            linkedItemIds: ['f-timeline'],
            verificationStatus: 'exact',
          },
        ],
        fields: [
          {
            id: 'f-timeline',
            key: 'timeline',
            label: 'Timeline',
            value: 'Before Diwali',
            origin: 'quote',
            spanIds: ['sp-time-free'],
          },
        ],
        answerVerdicts: [
          {
            questionId: 'q-time',
            optionId: null,
            value: 'Before Diwali',
            spanId: 'sp-time-free',
            verdict: 'accepted',
            isCorrection: false,
            note: null,
          },
        ],
      }),
      now: '2027-01-01T10:03:00.000Z',
    });
    expect(freeRes.analysis.fields.find((f) => f.key === 'timeline')?.sourceQuestionId).toBe(
      'q-time',
    );

    // 5. Resolving a raw quote conflict clears stale sourceQuestionId
    const conflictCleared = resolvePendingConflict(
      {
        ...chipRes.analysis,
        pendingConflicts: [
          {
            id: 'pc-raw',
            targetType: 'field',
            targetId: 'f-budget',
            fieldKey: 'budget',
            label: 'Budget',
            currentValue: '50,000 (INR)',
            incomingValue: '₹90k',
            incomingAction: 'set',
            incomingSpanId: 'sp-1',
            questionIds: [],
            gapIds: [],
            incomingOrigin: 'quote',
          },
        ],
      },
      'pc-raw',
      'use_new',
    );
    expect(
      conflictCleared.analysis.fields.find((f) => f.key === 'budget')?.sourceQuestionId,
    ).toBeUndefined();
  });
});
