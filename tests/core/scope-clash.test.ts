import { describe, expect, it } from 'vitest';
import {
  CLASH_RULE_COUNT,
  detectScopeClashes,
  hasOpenEndedBudget,
  recheckClashes,
} from '@/lib/scope-clash';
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

  it('treats open-ended lower-bound budgets as flexible rather than fixed low budgets', () => {
    const flexibleValues = [
      '₹15,000+',
      '₹15k+',
      'above ₹15,000',
      'over ₹15k',
      'more than ₹15,000',
      'at least ₹15,000',
      'minimum ₹15,000',
      '>= ₹15,000',
      '₹15,000 or more',
      '₹15k onwards',
      '₹15,000+ (INR)',
      '15000+',
      '₹ 15,000+',
      '15,000+ INR',
      '15k+ INR',
      '15,000 INR+',
      '15,000+ (INR)',
      '15000+ (currency TBC)',
      '$ 1,000+',
      '1000+ USD',
    ];

    for (const budget of flexibleValues) {
      expect(hasOpenEndedBudget(budget), budget).toBe(true);
      const res = detectScopeClashes({
        analyzedText: `Build a full Swiggy-like food delivery clone. Budget is ${budget}.`,
        spans: [],
        fields: [],
        checklist: [],
      });
      expect(
        res.conflicts.some((c) => c.type === 'budget_vs_scope'),
        `Unexpected clash for ${budget}`,
      ).toBe(false);
    }
  });

  it('does not misclassify arithmetic sums, ranges, fixed budgets, or negated caps as lower bounds', () => {
    const nonLowerBounds = [
      '₹15,000 fixed',
      'up to ₹15,000',
      'no more than ₹15,000',
      'not above ₹15,000',
      'from ₹15,000 to ₹25,000',
      'between ₹15,000 and ₹25,000',
      '₹15,000 + ₹5,000',
      '₹ 15,000 + ₹ 5,000',
      '15,000 + 5,000 INR',
      '15000',
      'from 15000 to 25000',
      'no more than 15000',
      '₹15,000–₹25,000',
    ];

    for (const budget of nonLowerBounds) {
      expect(hasOpenEndedBudget(budget), budget).toBe(false);
    }

    // Bare "50000+ users" in full brief text must not be extracted as a budget.
    const bareUsers = detectScopeClashes({
      analyzedText: 'Build a Swiggy clone for 50000+ users with budget ₹15,000 fixed.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(bareUsers.conflicts.some((c) => c.type === 'budget_vs_scope')).toBe(true);

    const fixed = detectScopeClashes({
      analyzedText: 'Build a full Swiggy-like food delivery clone. Budget is no more than ₹15,000.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(fixed.conflicts.some((c) => c.type === 'budget_vs_scope')).toBe(true);
  });

  it('evaluates Rule 4 internal budget contradictions cleanly with lower-bound budgets', () => {
    const compatible = detectScopeClashes({
      analyzedText: 'Initial floor ₹15,000+, revised estimate ₹2,00,000.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(compatible.conflicts).toHaveLength(0);

    const incompatible = detectScopeClashes({
      analyzedText: 'Initial floor ₹15,000+, later capped at ₹10,000 fixed.',
      spans: [],
      fields: [],
      checklist: [],
    });
    expect(
      incompatible.conflicts.some((c) => c.id.startsWith('rule-cf-budget-internal')),
    ).toBe(true);
  });

  it('preserves AI conflict ID on unchanged amount (currency confirm), clears on scope narrowing, and reopens with a fresh ID on new fixed conflict', () => {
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
      checklist: [],
      questions: [
        {
          id: 'q-clash',
          rank: 1,
          prompt: 'Budget vs scope?',
          kind: 'clash',
          tag: 'Scope-Clash',
          linkedGapIds: ['cf-budget-scope'],
          options: [
            { id: 'opt-flex', label: 'A', text: 'Increase budget above ₹15,000' },
          ],
          selectedOptionId: 'opt-flex',
          resolvedValue: 'Increase budget above ₹15,000',
          responseStatus: 'answered_option',
          settledGapIds: ['cf-budget-scope'],
        },
      ],
      conflicts: [
        {
          id: 'cf-budget-scope',
          type: 'budget_vs_scope',
          title: 'Budget vs. Scope Clash',
          summary: '₹15,000 fixed is too low for a Swiggy-like clone.',
          rawClaims: [
            { claim: 'Full Swiggy-like food delivery clone', spanId: null },
            { claim: '₹15,000 fixed', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
    };

    // Currency confirmation keeps the exact same conflict ID.
    const confirmedCurrency = recheckClashes(
      {
        ...base,
        fields: base.fields.map((f) =>
          f.key === 'budget' ? { ...f, value: '₹15,000 (INR)', currencyConfirmed: true } : f,
        ),
      },
      new Set(['budget']),
    );
    expect(confirmedCurrency).toHaveLength(1);
    expect(confirmedCurrency[0].id).toBe('cf-budget-scope');

    // Narrowing scope drops the AI-authored conflict symmetrically.
    const narrowedScope = recheckClashes(
      {
        ...base,
        fields: base.fields.map((f) =>
          f.key === 'goal' ? { ...f, value: 'Simple landing page' } : f,
        ),
      },
      new Set(['goal']),
    );
    expect(narrowedScope).toHaveLength(0);

    // Changing to a genuinely different conflicting fixed budget reopens with a fresh ID.
    const lowerFixed = recheckClashes(
      {
        ...base,
        fields: base.fields.map((f) =>
          f.key === 'budget' ? { ...f, value: '₹10,000 fixed', origin: 'user_override' } : f,
        ),
      },
      new Set(['budget']),
    );
    expect(lowerFixed).toHaveLength(1);
    expect(lowerFixed[0].id).not.toBe('cf-budget-scope');

    // Reopening after a settled rule-cf-budget-scope also mints a fresh unsuppressed ID.
    const afterRuleResolved = recheckClashes(
      {
        ...base,
        questions: [
          {
            ...base.questions[0],
            linkedGapIds: ['rule-cf-budget-scope'],
            settledGapIds: ['rule-cf-budget-scope'],
          },
        ],
        conflicts: [],
        fields: base.fields.map((f) =>
          f.key === 'budget' ? { ...f, value: '₹15,000 fixed', origin: 'user_override' } : f,
        ),
      },
      new Set(['budget']),
      { dismissedGapIds: ['rule-cf-budget-scope-2'] },
    );
    expect(afterRuleResolved).toHaveLength(1);
    expect(afterRuleResolved[0].id).toBe('rule-cf-budget-scope-3');
  });

  it('preserves AI-detected conflicts on unrelated checklist edits and re-evaluates only when a cited item is excluded', () => {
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
          value: 'Food delivery platform',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-budget',
          key: 'budget',
          label: 'Budget',
          value: '₹60,000',
          origin: 'quote',
          spanIds: [],
        },
      ],
      checklist: [
        {
          id: 'chk-gps',
          label: 'Delivery rider GPS tracking',
          category: 'Features',
          origin: 'quote',
          status: 'confirmed',
          spanIds: [],
        },
        {
          id: 'chk-email',
          label: 'Email receipts',
          category: 'Features',
          origin: 'user_override',
          status: 'confirmed',
          spanIds: [],
        },
      ],
      questions: [],
      conflicts: [
        {
          id: 'ai-cf-custom',
          type: 'budget_vs_scope',
          title: 'Complex logistics vs budget',
          summary: 'Custom AI-detected contradiction.',
          rawClaims: [
            { claim: 'Delivery rider GPS tracking', spanId: null },
            { claim: '₹60,000', spanId: null },
          ],
          severity: 'blocker',
        },
        {
          id: 'ai-cf-timeline',
          type: 'timeline_vs_scope',
          title: 'Aggressive rollout vs scope',
          summary: 'Custom AI-detected timeline contradiction.',
          rawClaims: [
            { claim: 'Delivery rider GPS tracking', spanId: null },
            { claim: 'next Tuesday', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
    };

    // Unrelated checklist change keeps both AI conflicts intact.
    const afterUnrelated = recheckClashes(base, new Set(['checklist']));
    expect(afterUnrelated.map((c) => c.id)).toEqual([
      'ai-cf-custom',
      'ai-cf-timeline',
    ]);

    // Excluding an unrelated checklist item still keeps both AI conflicts.
    const afterUnrelatedExclude = recheckClashes(
      {
        ...base,
        checklist: base.checklist.map((c) =>
          c.id === 'chk-email' ? { ...c, excluded: true } : c,
        ),
      },
      new Set(['checklist']),
    );
    expect(afterUnrelatedExclude.map((c) => c.id)).toEqual([
      'ai-cf-custom',
      'ai-cf-timeline',
    ]);

    // Excluding a cited checklist item re-evaluates and drops the affected AI conflicts.
    const afterCitedExclude = recheckClashes(
      {
        ...base,
        checklist: base.checklist.map((c) =>
          c.id === 'chk-gps' ? { ...c, excluded: true } : c,
        ),
      },
      new Set(['checklist']),
    );
    expect(afterCitedExclude).toHaveLength(0);

    // Excluding 1 sub-feature from a 4-feature composite claim must NOT drop the entire conflict.
    const compositeAi: BriefAnalysis = {
      ...base,
      checklist: base.checklist.map((c) =>
        c.id === 'chk-gps' ? { ...c, excluded: true } : c,
      ),
      conflicts: [
        {
          id: 'ai-cf-composite',
          type: 'budget_vs_scope',
          title: 'Multi-app clone vs ₹15,000',
          summary: 'Composite scope clash.',
          rawClaims: [
            {
              claim:
                'full Swiggy-like food delivery clone with customer app, restaurant partner dashboard, delivery rider GPS tracking, and live order updates',
              spanId: null,
            },
            { claim: '₹15,000 fixed', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
    };
    const afterSubfeatureExclude = recheckClashes(
      compositeAi,
      new Set(['checklist']),
    );
    expect(afterSubfeatureExclude.map((c) => c.id)).toEqual(['ai-cf-composite']);
  });

  it('does not let a budget_vs_scope conflict on scalability suppress rule-cf-budget-scope sharing the same budget', () => {
    const res = detectScopeClashes({
      analyzedText: 'Build a full Swiggy-like food delivery clone. Total budget is ₹15,000 fixed.',
      spans: [],
      fields: [],
      checklist: [],
      existingConflicts: [
        {
          id: 'cf-scale',
          type: 'budget_vs_scope',
          title: '50,000-user scalability vs ₹15,000 budget',
          summary: 'Scalability requirement exceeds budget.',
          rawClaims: [
            { claim: 'scales to 50,000 users on day one', spanId: null },
            { claim: 'Total budget is ₹15,000 fixed', spanId: null },
          ],
          severity: 'blocker',
        },
      ],
    });
    expect(res.conflicts.some((c) => c.id === 'cf-scale')).toBe(true);
    expect(res.conflicts.some((c) => c.id === 'rule-cf-budget-scope')).toBe(true);
  });
});
