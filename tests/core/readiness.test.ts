import { describe, expect, it } from 'vitest';
import type { BriefAnalysis } from '@/lib/contracts';
import {
  activeGaps,
  BUDGET_CEILING_GAP_ID,
  computeReadiness,
  getReadinessTone,
  hasUnresolvedGaps,
  isBriefEstimateReady,
} from '@/lib/readiness';

const CORE_KEYS = [
  'goal',
  'audience',
  'platform',
  'deliverables',
  'budget',
  'timeline',
  'tech_stack',
  'constraints',
] as const;

const ONE_LINER_ANALYSIS: BriefAnalysis = {
  isProjectRequest: true,
  detectedProjectType: 'mobile_app',
  spans: [{ id: 'ol-sp-1', quote: 'Need an app for my gym', start: 0, end: 22, offsetHint: 0, kind: 'fact', linkedItemIds: ['ol-f-goal', 'ol-f-plat'], verificationStatus: 'exact' }],
  ambiguousItems: [],
  missingItems: [
    { id: 'ol-m-goal', field: 'goal', label: 'Goal', reason: 'Too vague', severity: 'blocker' },
    { id: 'ol-m-aud', field: 'audience', label: 'Audience', reason: 'Missing', severity: 'info' },
    { id: 'ol-m-del', field: 'deliverables', label: 'Deliverables', reason: 'Missing', severity: 'blocker' },
    { id: 'ol-m-bud', field: 'budget', label: 'Budget', reason: 'Missing', severity: 'blocker' },
    { id: 'ol-m-time', field: 'timeline', label: 'Timeline', reason: 'Missing', severity: 'blocker' },
  ],
  fields: [
    { id: 'ol-f-goal', key: 'goal', label: 'Goal', value: 'Gym app', origin: 'quote', spanIds: ['ol-sp-1'] },
    { id: 'ol-f-plat', key: 'platform', label: 'Platform', value: 'Mobile app', origin: 'quote', spanIds: ['ol-sp-1'] },
  ],
  checklist: [],
  questions: [],
  conflicts: [],
};

const RICH_ANALYSIS: BriefAnalysis = {
  isProjectRequest: true,
  detectedProjectType: 'website',
  spans: [],
  ambiguousItems: [],
  missingItems: [],
  fields: CORE_KEYS.map((key) => ({
    id: `rb-f-${key}`,
    key,
    label: key,
    value: `Confirmed ${key}`,
    origin: 'quote',
    spanIds: [],
  })),
  checklist: [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `rb-c-${i}`,
      category: 'Pages',
      label: `Page ${i + 1}`,
      status: 'confirmed' as const,
      origin: 'quote' as const,
      spanIds: [],
    })),
    {
      id: 'rb-c-sugg',
      category: 'SEO',
      label: 'Schema markup',
      status: 'tbc' as const,
      origin: 'ai_suggestion' as const,
      spanIds: [],
    },
  ],
  questions: [],
  conflicts: [],
};

const HINGLISH_ANALYSIS: BriefAnalysis = {
  isProjectRequest: true,
  detectedProjectType: 'website',
  spans: [{ id: 'hw-sp-unv', quote: 'Instagram sync', start: null, end: null, offsetHint: null, kind: 'fact', linkedItemIds: ['hw-chk-ig'], verificationStatus: 'unverified' }],
  ambiguousItems: [],
  missingItems: [],
  fields: [
    { id: 'hw-f-goal', key: 'goal', label: 'Goal', value: 'Sneaker shop site', origin: 'quote', spanIds: [] },
  ],
  checklist: [
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `hw-c-${i}`,
      category: 'Store',
      label: `Feature ${i + 1}`,
      status: 'confirmed' as const,
      origin: 'quote' as const,
      spanIds: [],
    })),
    { id: 'hw-chk-stock', category: 'Store', label: 'Stock tracking', status: 'tbc', origin: 'ai_suggestion', spanIds: [] },
    { id: 'hw-chk-ig', category: 'Integrations', label: 'Instagram sync', status: 'needs_review', origin: 'needs_review', spanIds: ['hw-sp-unv'] },
  ],
  questions: [],
  conflicts: [],
};

const CONTRADICTORY_ANALYSIS: BriefAnalysis = {
  ...ONE_LINER_ANALYSIS,
  conflicts: [
    {
      id: 'ce-cf-1',
      type: 'budget_vs_scope',
      title: 'Budget vs scope',
      summary: 'Too much scope for ₹15k',
      severity: 'blocker',
      rawClaims: [],
    },
    {
      id: 'ce-cf-2',
      type: 'timeline_vs_scope',
      title: 'Timeline vs scope',
      summary: 'Friday is unrealistic',
      severity: 'blocker',
      rawClaims: [],
    },
  ],
};

describe('hasUnresolvedGaps', () => {
  it('includes unresolved fields and checklist items, but ignores fully confirmed items', () => {
    const sample = RICH_ANALYSIS;
    const confirmed = {
      ...sample,
      missingItems: [],
      ambiguousItems: [],
      conflicts: [],
      fields: sample.fields.map((field) => ({
        ...field,
        value: field.value ?? 'Confirmed by user',
        origin: 'quote' as const,
      })),
      checklist: sample.checklist.map((item) => ({
        ...item,
        origin: 'quote' as const,
        status: 'confirmed' as const,
      })),
    };

    expect(hasUnresolvedGaps(confirmed)).toBe(false);
    expect(
      hasUnresolvedGaps({
        ...confirmed,
        fields: confirmed.fields.map((field, index) =>
          index === 0 ? { ...field, origin: 'needs_review' as const } : field,
        ),
      }),
    ).toBe(true);
    expect(
      hasUnresolvedGaps({
        ...confirmed,
        checklist: confirmed.checklist.map((item, index) =>
          index === 0 ? { ...item, status: 'tbc' as const } : item,
        ),
      }),
    ).toBe(true);
  });
});

describe('computeReadiness', () => {
  it('scores one-liner low (~10-25%) with zero invented facts', () => {
    const result = computeReadiness(ONE_LINER_ANALYSIS);
    expect(result.score).toBeGreaterThanOrEqual(10);
    expect(result.score).toBeLessThanOrEqual(25);
    expect(result.confirmedFields).toBe(2);
    // one-liner also lists `goal` in missingItems, deduplicated by activeGaps()
    expect(result.openBlockers).toBe(3);
    expect(result.conflictCount).toBe(0);
  });

  it('scores rich-brief high (>=85%)', () => {
    const result = computeReadiness(RICH_ANALYSIS);
    expect(result.score).toBeGreaterThanOrEqual(85);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.confirmedFields).toBe(8);
    expect(result.totalFields).toBe(8);
    // ai_suggestion checklist item is excluded from confirmed count
    expect(result.confirmedChecklist).toBe(8);
    expect(result.totalChecklist).toBe(9);
  });

  it('excludes needs_review and ai_suggestion items on hinglish-whatsapp', () => {
    const result = computeReadiness(HINGLISH_ANALYSIS);
    // 5 quote checklist items, 1 ai_suggestion, 1 needs_review
    expect(result.confirmedChecklist).toBe(5);
    expect(result.totalChecklist).toBe(7);
    expect(result.unverifiedCount).toBeGreaterThan(0);
  });

  it('scores contradictory-email clearly lower than rich-brief', () => {
    const contradictory = computeReadiness(CONTRADICTORY_ANALYSIS);
    const rich = computeReadiness(RICH_ANALYSIS);
    expect(contradictory.conflictCount).toBe(2);
    expect(contradictory.score).toBeLessThan(rich.score - 20);
  });

  it('returns score 0 when isProjectRequest is false', () => {
    const nonProject: BriefAnalysis = {
      isProjectRequest: false,
      detectedProjectType: null,
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f1',
          key: 'goal',
          label: 'Goal',
          value: 'Happy birthday!',
          origin: 'quote',
          spanIds: [],
        },
      ],
      checklist: [],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(nonProject);
    expect(result.score).toBe(0);
  });

  it('excludes needs_review, ai_suggestion, and null-value fields from confirmed counts', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-quote',
          key: 'goal',
          label: 'Goal',
          value: 'Booking site',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-empty',
          key: 'budget',
          label: 'Budget',
          value: '   ',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-null',
          key: 'timeline',
          label: 'Timeline',
          value: null,
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-ai',
          key: 'audience',
          label: 'Audience',
          value: 'Maybe families',
          origin: 'ai_suggestion',
          spanIds: [],
        },
        {
          id: 'f-unverified',
          key: 'platform',
          label: 'Platform',
          value: 'Native app',
          origin: 'needs_review',
          spanIds: [],
        },
      ],
      checklist: [
        {
          id: 'c-unv',
          label: 'Unverified item',
          category: 'Scope',
          origin: 'quote',
          spanIds: [],
          status: 'needs_review',
        },
        {
          id: 'c-ai',
          label: 'Suggested item',
          category: 'Scope',
          origin: 'ai_suggestion',
          spanIds: [],
          status: 'confirmed',
        },
        {
          id: 'c-ok',
          label: 'Confirmed item',
          category: 'Scope',
          origin: 'user_override',
          spanIds: [],
          status: 'confirmed',
        },
      ],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(analysis);
    expect(result.confirmedFields).toBe(1);
    expect(result.confirmedChecklist).toBe(1);
    expect(result.unverifiedCount).toBe(1);
  });

  it('excludes tbc quote checklist items and avoids double-counting unverified spans vs linked items', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [
        {
          id: 'sp-unv-linked',
          quote: 'unverified quote',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: ['f-unv'],
          verificationStatus: 'unverified',
        },
        {
          id: 'sp-unv-orphan',
          quote: 'orphan unverified',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'unverified',
        },
      ],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-unv',
          key: 'goal',
          label: 'Goal',
          value: 'Some goal',
          origin: 'needs_review',
          spanIds: ['sp-unv-linked'],
        },
      ],
      checklist: [
        {
          id: 'c-tbc',
          label: 'Maybe SSO',
          category: 'Auth',
          origin: 'quote',
          spanIds: [],
          status: 'tbc',
        },
      ],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(analysis);
    expect(result.confirmedChecklist).toBe(0);
    // f-unv + orphan unverified span = 2 (sp-unv-linked is NOT double-counted)
    expect(result.unverifiedCount).toBe(2);
  });

  it('drops unverifiedCount when confirming a downgraded item linked to an unverified span (LIB-1)', () => {
    const before = computeReadiness(HINGLISH_ANALYSIS);
    expect(before.unverifiedCount).toBe(1);

    const updatedAnalysis: BriefAnalysis = {
      ...HINGLISH_ANALYSIS,
      checklist: HINGLISH_ANALYSIS.checklist.map((item) =>
        item.id === 'hw-chk-ig'
          ? { ...item, origin: 'user_override' as const, status: 'confirmed' as const }
          : item,
      ),
    };

    const after = computeReadiness(updatedAnalysis);
    expect(after.unverifiedCount).toBe(0);
  });

  it('maps readiness scores to threshold tones', () => {
    expect(getReadinessTone(100)).toBe('verified');
    expect(getReadinessTone(75)).toBe('verified');
    expect(getReadinessTone(74)).toBe('unverified');
    expect(getReadinessTone(40)).toBe('unverified');
    expect(getReadinessTone(39)).toBe('clash');
    expect(getReadinessTone(0)).toBe('clash');
  });

  it('activeGaps hides missingItems duplicated by a verified quote field even without sourceId', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [
        {
          id: 'sp-budget',
          quote: '50000 dunga',
          start: 0,
          end: 11,
          offsetHint: 0,
          kind: 'fact',
          linkedItemIds: ['f-budget'],
          verificationStatus: 'exact',
        },
      ],
      ambiguousItems: [
        {
          id: 'amb-budget',
          term: '50000 dunga',
          reason: 'currency unclear',
          spanId: 'sp-budget',
          origin: 'quote',
        },
      ],
      missingItems: [
        {
          id: 'miss-budget',
          field: 'budget',
          label: 'Budget',
          reason: 'currency unclear',
          severity: 'warning',
        },
        {
          id: 'miss-timeline',
          field: 'timeline',
          label: 'Timeline',
          reason: 'not specified',
          severity: 'info',
        },
      ],
      fields: [
        {
          id: 'f-budget',
          key: 'budget',
          label: 'Budget',
          value: '50000 dunga',
          origin: 'quote',
          spanIds: ['sp-budget'],
        },
      ],
      checklist: [],
      questions: [],
      conflicts: [],
    };
    const active = activeGaps(analysis);
    expect(active.missingItems.map((m) => m.field)).toContain('timeline');
    expect(active.missingItems.map((m) => m.field)).toContain('audience');
    expect(active.missingItems.map((m) => m.field)).not.toContain('budget');
    expect(active.ambiguousItems.map((a) => a.id)).toEqual(['amb-budget']);
  });

  it('keeps open-ended lower-bound budget confirmed while surfacing revised ceiling gap as TBC', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'mobile_app',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: CORE_KEYS.map((key) => ({
        id: `f-${key}`,
        key,
        label: key,
        value: key === 'budget' ? '₹15,000+' : `Confirmed ${key}`,
        origin: key === 'budget' ? ('user_override' as const) : ('quote' as const),
        spanIds: [],
      })),
      checklist: [],
      questions: [],
      conflicts: [],
    };

    const active = activeGaps(analysis);
    const ceilingGap = active.missingItems.find(
      (m) => m.id === BUDGET_CEILING_GAP_ID,
    );
    expect(ceilingGap).toBeDefined();
    expect(ceilingGap?.label).toBe('Revised budget ceiling');
    expect(ceilingGap?.severity).toBe('warning');
    expect(isBriefEstimateReady(analysis)).toBe(false);

    const readiness = computeReadiness(analysis);
    expect(readiness.confirmedFields).toBe(8);
    expect(readiness.unverifiedCount).toBe(0);
    expect(readiness.openBlockers).toBe(0);

    // Dismissing the ceiling gap marks the brief ready.
    expect(
      isBriefEstimateReady(analysis, { dismissedGapIds: [BUDGET_CEILING_GAP_ID] }),
    ).toBe(true);
  });
});
