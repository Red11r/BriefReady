import { describe, expect, it } from 'vitest';
import { CLASH_RULE_COUNT, detectScopeClashes } from '@/lib/scope-clash';
import { contradictoryEmailSample } from './fixtures/samples/contradictory-email';
import { hinglishWhatsappSample } from './fixtures/samples/hinglish-whatsapp';
import { oneLinerSample } from './fixtures/samples/one-liner';
import { richBriefSample } from './fixtures/samples/rich-brief';

describe('detectScopeClashes', () => {
  it('detects budget and timeline clashes on contradictory-email and links verified spans', () => {
    const sample = contradictoryEmailSample;
    const result = detectScopeClashes({
      analyzedText: sample.rawText,
      spans: sample.response.analysis.spans,
      fields: sample.response.analysis.fields,
      checklist: sample.response.analysis.checklist,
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

  it('deduplicates against existingConflicts on contradictory-email without duplicating clashes', () => {
    const sample = contradictoryEmailSample;
    const existing = sample.response.analysis.conflicts;

    const result = detectScopeClashes({
      analyzedText: sample.rawText,
      spans: sample.response.analysis.spans,
      fields: sample.response.analysis.fields,
      checklist: sample.response.analysis.checklist,
      existingConflicts: existing,
    });

    expect(result.clashRuleCount).toBe(4);
    expect(result.conflicts).toHaveLength(existing.length);
    expect(result.conflicts.map((c) => c.id)).toEqual(existing.map((c) => c.id));
  });

  it('produces zero false-positive clashes on rich-brief, one-liner, and hinglish-whatsapp', () => {
    for (const sample of [richBriefSample, oneLinerSample, hinglishWhatsappSample]) {
      const result = detectScopeClashes({
        analyzedText: sample.rawText,
        spans: sample.response.analysis.spans,
        fields: sample.response.analysis.fields,
        checklist: sample.response.analysis.checklist,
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
