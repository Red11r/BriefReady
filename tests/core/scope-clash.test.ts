import { describe, expect, it } from 'vitest';
import { CLASH_RULE_COUNT, detectScopeClashes } from '@/lib/scope-clash';
import type { BriefAnalysis } from '@/lib/contracts';

const CONTRADICTORY_TEXT =
  'We need a full Swiggy-like food delivery clone with customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates. ' +
  'This needs to be live in production by this Friday for our investor demo. ' +
  'Total budget is ₹15,000 fixed. Works on both iOS and Android.';

const CONTRADICTORY_SPANS: BriefAnalysis['spans'] = [
  {
    id: 'ce-sp-clone',
    quote: 'full Swiggy-like food delivery clone with customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates',
    start: CONTRADICTORY_TEXT.indexOf('full Swiggy-like'),
    end: CONTRADICTORY_TEXT.indexOf('live order updates') + 'live order updates'.length,
    offsetHint: 0,
    kind: 'fact',
    linkedItemIds: ['f-goal'],
    verificationStatus: 'exact',
  },
  {
    id: 'ce-sp-friday',
    quote: 'live in production by this Friday',
    start: CONTRADICTORY_TEXT.indexOf('live in production by this Friday'),
    end: CONTRADICTORY_TEXT.indexOf('live in production by this Friday') + 'live in production by this Friday'.length,
    offsetHint: 140,
    kind: 'fact',
    linkedItemIds: ['f-time'],
    verificationStatus: 'exact',
  },
  {
    id: 'ce-sp-budget',
    quote: '₹15,000 fixed',
    start: CONTRADICTORY_TEXT.indexOf('₹15,000 fixed'),
    end: CONTRADICTORY_TEXT.indexOf('₹15,000 fixed') + '₹15,000 fixed'.length,
    offsetHint: 220,
    kind: 'fact',
    linkedItemIds: ['f-bud'],
    verificationStatus: 'exact',
  },
];

const CONTRADICTORY_FIELDS: BriefAnalysis['fields'] = [
  { id: 'f-goal', key: 'goal', label: 'Goal', value: 'Swiggy-like delivery clone', origin: 'quote', spanIds: ['ce-sp-clone'] },
  { id: 'f-time', key: 'timeline', label: 'Timeline', value: 'live in production by this Friday', origin: 'quote', spanIds: ['ce-sp-friday'] },
  { id: 'f-bud', key: 'budget', label: 'Budget', value: '₹15,000 fixed', origin: 'quote', spanIds: ['ce-sp-budget'] },
];

const CONTRADICTORY_CHECKLIST: BriefAnalysis['checklist'] = [
  { id: 'c-1', category: 'Platform', label: 'Customer app', status: 'confirmed', origin: 'quote', spanIds: ['ce-sp-clone'] },
  { id: 'c-2', category: 'Platform', label: 'Restaurant partner dashboard', status: 'confirmed', origin: 'quote', spanIds: ['ce-sp-clone'] },
  { id: 'c-3', category: 'Features', label: 'Delivery rider GPS tracking', status: 'confirmed', origin: 'quote', spanIds: ['ce-sp-clone'] },
  { id: 'c-4', category: 'Features', label: 'Live order updates', status: 'confirmed', origin: 'quote', spanIds: ['ce-sp-clone'] },
];

describe('detectScopeClashes', () => {
  it('detects budget and timeline clashes on contradictory requirements and links verified spans', () => {
    const result = detectScopeClashes({
      analyzedText: CONTRADICTORY_TEXT,
      spans: CONTRADICTORY_SPANS,
      fields: CONTRADICTORY_FIELDS,
      checklist: CONTRADICTORY_CHECKLIST,
    });

    expect(result.clashRuleCount).toBe(CLASH_RULE_COUNT);
    expect(CLASH_RULE_COUNT).toBe(4);

    const budgetClash = result.conflicts.find((c) => c.type === 'budget_vs_scope');
    const timelineClash = result.conflicts.find((c) => c.type === 'timeline_vs_scope');

    expect(budgetClash).toBeDefined();
    expect(timelineClash).toBeDefined();

    // Preserves verbatim claims and links matching verified spans
    expect(budgetClash!.rawClaims.some((c) => c.claim.includes('15,000'))).toBe(true);
    expect(budgetClash!.rawClaims.some((c) => c.spanId !== null)).toBe(true);
    expect(timelineClash!.rawClaims.some((c) => /friday/i.test(c.claim))).toBe(true);
    expect(timelineClash!.rawClaims.some((c) => c.spanId !== null)).toBe(true);
  });

  it('deduplicates against existingConflicts without duplicating clashes', () => {
    const initial = detectScopeClashes({
      analyzedText: CONTRADICTORY_TEXT,
      spans: CONTRADICTORY_SPANS,
      fields: CONTRADICTORY_FIELDS,
      checklist: CONTRADICTORY_CHECKLIST,
    });
    const existing = initial.conflicts;

    const result = detectScopeClashes({
      analyzedText: CONTRADICTORY_TEXT,
      spans: CONTRADICTORY_SPANS,
      fields: CONTRADICTORY_FIELDS,
      checklist: CONTRADICTORY_CHECKLIST,
      existingConflicts: existing,
    });

    expect(result.clashRuleCount).toBe(4);
    expect(result.conflicts).toHaveLength(existing.length);
    expect(result.conflicts.map((c) => c.id)).toEqual(existing.map((c) => c.id));
  });

  it('produces zero false-positive clashes on realistic non-clashing briefs', () => {
    const cases: Array<{ id: string; text: string; fields: BriefAnalysis['fields'] }> = [
      {
        id: 'rich-brief',
        text: 'Redesign clinic marketing website. Budget ₹2,80,000 to ₹3,20,000. Launch by June 27.',
        fields: [
          { id: 'r-bud', key: 'budget', label: 'Budget', value: '₹2,80,000 to ₹3,20,000', origin: 'quote', spanIds: [] },
          { id: 'r-time', key: 'timeline', label: 'Timeline', value: 'Launch by June 27', origin: 'quote', spanIds: [] },
        ],
      },
      {
        id: 'one-liner',
        text: 'Need an app for my gym',
        fields: [
          { id: 'o-goal', key: 'goal', label: 'Goal', value: 'Gym app', origin: 'quote', spanIds: [] },
        ],
      },
      {
        id: 'hinglish-whatsapp',
        text: 'Bhai sneaker reselling shop ke liye site chahiye. Razorpay se payment. Budget dekhte hain.',
        fields: [
          { id: 'h-goal', key: 'goal', label: 'Goal', value: 'Sneaker shop site', origin: 'quote', spanIds: [] },
        ],
      },
    ];

    for (const sample of cases) {
      const result = detectScopeClashes({
        analyzedText: sample.text,
        spans: [],
        fields: sample.fields,
        checklist: [],
      });

      expect(result.clashRuleCount).toBe(4);
      expect(result.conflicts, `Unexpected clash in ${sample.id}`).toHaveLength(0);
    }
  });

  it('triggers platform_vs_constraint when requesting mobile/backend alongside static/figma-only constraints', () => {
    const text =
      'We need an iOS and Android mobile app with a backend API, but please keep it Figma only with no coding.';

    const result = detectScopeClashes({
      analyzedText: text,
      spans: [],
      fields: [],
      checklist: [],
    });

    const clash = result.conflicts.find((c) => c.type === 'platform_vs_constraint');
    expect(clash).toBeDefined();
    expect(clash!.rawClaims).toHaveLength(2);
    expect(clash!.rawClaims[0].spanId).toBeNull();
    expect(clash!.rawClaims[1].spanId).toBeNull();
    expect(text).toContain(clash!.rawClaims[0].claim);
    expect(text).toContain(clash!.rawClaims[1].claim);
  });

  it('does not self-contradict when a brief simply states "no backend" or "no native app"', () => {
    const result = detectScopeClashes({
      analyzedText: 'Build a marketing website, static website only, no backend and no native app needed.',
      spans: [],
      fields: [],
      checklist: [],
    });

    expect(result.conflicts).toHaveLength(0);
  });

  it('triggers internal budget contradiction when two non-range figures differ by >= 2x', () => {
    const text =
      'Initially our budget is ₹15k for the landing page. Later in the mail we approved ₹2 lakh for the build.';

    const result = detectScopeClashes({
      analyzedText: text,
      spans: [],
      fields: [],
      checklist: [],
    });

    const clash = result.conflicts.find((c) => c.type === 'budget_vs_scope');
    expect(clash).toBeDefined();
    expect(clash!.title).toBe('Conflicting Budget Figures');
    expect(clash!.rawClaims.map((c) => c.claim)).toEqual(['₹15k', '₹2 lakh']);
  });

  it('does not flag explicit range expressions like ₹1L–₹1.5L or between ₹1L and ₹2L', () => {
    const rangeA = detectScopeClashes({
      analyzedText: 'Budget is ₹1L–₹1.5L for the redesign.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(rangeA.conflicts).toHaveLength(0);

    const rangeB = detectScopeClashes({
      analyzedText: 'Budget is between ₹1L and ₹2L for the website.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(rangeB.conflicts).toHaveLength(0);
  });

  it('ignores non-currency counts like users 5000 / orders 100 and routine weekdays', () => {
    const result = detectScopeClashes({
      analyzedText:
        'We expect users 5000 and orders 100 in month one, with customers 200 and partners 15000 later. ' +
        'Team standups every Monday and support closed on Sunday. Build a full Swiggy clone marketplace.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(result.conflicts).toHaveLength(0);
  });

  it('ignores negated payment / mobile platform keywords and installment/deposit budgets', () => {
    const negated = detectScopeClashes({
      analyzedText:
        'Budget is ₹15,000 for a landing page with no payment, no iOS, and no Android app. Launch by Friday.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(negated.conflicts).toHaveLength(0);

    const installment = detectScopeClashes({
      analyzedText:
        'Deposit ₹15,000 to start a Swiggy clone marketplace, remaining ₹1,50,000 installment on launch.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(installment.conflicts).toHaveLength(0);
  });

  it('does not treat explicitly excluded high-complexity scope as requested scope', () => {
    const negatedClone = detectScopeClashes({
      analyzedText:
        'Budget is ₹15,000. No Swiggy clone; just a landing page.',
      spans: [],
      fields: [],
      checklist: [],
    });
    const negatedComposite = detectScopeClashes({
      analyzedText:
        'Budget is ₹15,000. No admin panel or checkout; just a landing page.',
      spans: [],
      fields: [],
      checklist: [],
    });

    expect(negatedClone.conflicts).toHaveLength(0);
    expect(negatedComposite.conflicts).toHaveLength(0);
  });

  it('does not treat a negated tight deadline as an active timeline constraint', () => {
    const result = detectScopeClashes({
      analyzedText:
        'Build a full Swiggy clone with a ₹2 lakh budget, but we are not launching today; target next month.',
      spans: [],
      fields: [],
      checklist: [],
    });

    expect(result.conflicts).toHaveLength(0);
  });

  it('does not falsely negate real platform/scope/deadline clashes after unrelated no/not phrases', () => {
    expect(
      detectScopeClashes({
        analyzedText: 'No coding for iOS app.',
        spans: [],
        fields: [],
        checklist: [],
      }).conflicts.some((c) => c.type === 'platform_vs_constraint'),
    ).toBe(true);

    expect(
      detectScopeClashes({
        analyzedText: 'No backend for mobile apps.',
        spans: [],
        fields: [],
        checklist: [],
      }).conflicts.some((c) => c.type === 'platform_vs_constraint'),
    ).toBe(true);

    expect(
      detectScopeClashes({
        analyzedText: 'No problem launch tomorrow, build a Swiggy clone.',
        spans: [],
        fields: [],
        checklist: [],
      }).conflicts.some((c) => c.type === 'timeline_vs_scope'),
    ).toBe(true);

    expect(
      detectScopeClashes({
        analyzedText: 'Budget ₹15,000. Not sure need Swiggy clone.',
        spans: [],
        fields: [],
        checklist: [],
      }).conflicts.some((c) => c.type === 'budget_vs_scope'),
    ).toBe(true);
  });

  it('does not let an unrelated LLM budget_vs_scope conflict suppress Rule 4 internal contradiction', () => {
    const result = detectScopeClashes({
      analyzedText:
        'Client wrote ₹15,000 fixed at the top and later approved ₹2,00,000 for the build.',
      spans: [],
      fields: [],
      checklist: [],
      existingConflicts: [
        {
          id: 'llm-cf-1',
          type: 'budget_vs_scope',
          title: 'Low budget vs scope',
          summary: 'Budget may not cover requested features.',
          rawClaims: [{ claim: '₹15,000 fixed', spanId: null }],
          severity: 'blocker',
        },
      ],
    });
    expect(result.conflicts.some((c) => c.id === 'llm-cf-1')).toBe(true);
    expect(result.conflicts.some((c) => c.id === 'rule-cf-budget-internal')).toBe(
      true,
    );
  });

  it('treats "no need for" phrases as negated (LIB-5)', () => {
    const platformIos = detectScopeClashes({
      analyzedText: 'Static website only, no need for iOS.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(platformIos.conflicts).toHaveLength(0);

    const platformBackend = detectScopeClashes({
      analyzedText: 'Static website only, no need for a backend.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(platformBackend.conflicts).toHaveLength(0);

    const scope = detectScopeClashes({
      analyzedText: 'Budget ₹15,000. No need for a Swiggy clone; just a contact page.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(scope.conflicts).toHaveLength(0);
  });

  it('detects Hinglish tight timelines/hazaar amounts and multiple distinct Rule 4 budget contradictions', () => {
    const hinglish = detectScopeClashes({
      analyzedText:
        'Swiggy clone chahiye agle friday tak, budget ₹15 hazaar max.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(hinglish.conflicts.some((c) => c.type === 'budget_vs_scope')).toBe(true);
    expect(hinglish.conflicts.some((c) => c.type === 'timeline_vs_scope')).toBe(true);

    const multiBudget = detectScopeClashes({
      analyzedText:
        'First mail said ₹15,000. Next mail said ₹60,000. Final call mentioned ₹2,00,000.',
      spans: [],
      fields: [],
      checklist: [],
    });
    const internal = multiBudget.conflicts.filter((c) =>
      c.id.startsWith('rule-cf-budget-internal'),
    );
    expect(internal.length).toBeGreaterThanOrEqual(2);
  });
});
