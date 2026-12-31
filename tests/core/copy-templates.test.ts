import { describe, expect, it } from 'vitest';
import type { ClarifyingQuestion } from '@/lib/contracts';
import {
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import { maskPii } from '@/lib/pii';

const SAMPLE_QUESTIONS: ClarifyingQuestion[] = [
  {
    id: 'q-budget',
    rank: 1,
    prompt: 'Which ballpark budget bracket are you targeting?',
    whyItMatters: 'Determines scope and template vs custom build.',
    linkedGapIds: ['miss-budget'],
    options: [
      { id: 'opt-a', label: 'A', text: 'Under ₹25,000', impact: 'Lean template setup' },
      { id: 'opt-b', label: 'B', text: '₹25,000–₹60,000', impact: 'Custom storefront' },
      { id: 'opt-c', label: 'C', text: '₹60,000+', impact: 'Full custom build' },
    ],
    selectedOptionId: null,
    resolvedValue: null,
  },
  {
    id: 'q-timeline',
    rank: 2,
    prompt: 'When do you want the initial design preview?',
    whyItMatters: 'Sets delivery schedule.',
    linkedGapIds: ['miss-timeline'],
    options: [
      { id: 'opt-ta', label: 'A', text: 'Within 1 week', impact: 'Prioritize homepage' },
      { id: 'opt-tb', label: 'B', text: 'Within 2 weeks', impact: 'Full preview flow' },
      { id: 'opt-tc', label: 'C', text: 'Flexible', impact: 'Standard cadence' },
    ],
    selectedOptionId: null,
    resolvedValue: null,
  },
];

describe('copy-templates', () => {
  it('formats WhatsApp follow-up sorted by rank with bold markers and A/B/C lines', () => {
    const shuffled = [...SAMPLE_QUESTIONS].reverse();
    const text = formatWhatsAppFollowUp(shuffled, {
      projectTitle: 'Sneaker Shop Site',
      projectType: 'website',
    });

    expect(text).toContain('*Quick questions to finalize Sneaker Shop Site*');
    expect(text).toContain('*1. Which ballpark budget bracket');
    expect(text).toContain('A) Under ₹25,000');
    expect(text).toContain('B) ₹25,000–₹60,000');
    expect(text).toContain('C) ₹60,000+');
    // Ensure rank 1 comes before rank 2
    expect(text.indexOf('*1. Which ballpark budget')).toBeLessThan(
      text.indexOf('*2. When do you want'),
    );
  });

  it('formats Email follow-up with Subject line and clean A/B/C bullets', () => {
    const text = formatEmailFollowUp(
      [
        {
          id: 'q-clash',
          rank: 1,
          prompt: 'Your brief asks for a full delivery clone by Friday for ₹15,000. Which trade-off works?',
          whyItMatters: 'Current budget and timeline clash with requested scope.',
          linkedGapIds: ['clash-1'],
          options: [
            { id: 'c-a', label: 'A', text: 'Keep Friday + ₹15,000', impact: 'Clickable demo only' },
            { id: 'c-b', label: 'B', text: 'Revise timeline to 3–5 weeks', impact: 'MVP web flow' },
            { id: 'c-c', label: 'C', text: 'Keep full scope', impact: 'Requires higher budget' },
          ],
          selectedOptionId: null,
          resolvedValue: null,
        },
      ],
      { projectType: 'mobile_app' },
    );

    expect(text.startsWith('Subject: Quick questions to finalize your mobile app brief')).toBe(
      true,
    );
    expect(text).toContain('• 1. Your brief asks for a full delivery clone');
    expect(text).toContain('  - A: Keep Friday + ₹15,000');
    expect(text).toContain('  - B: Revise timeline to 3–5 weeks');
    expect(text).toContain('  - C: Keep full scope');
  });

  it('omits resolved questions and renumbers remaining open ones', () => {
    const questions = SAMPLE_QUESTIONS.map((q) =>
      q.rank === 1
        ? { ...q, selectedOptionId: q.options[0].id, resolvedValue: q.options[0].text }
        : q,
    );

    const wa = formatWhatsAppFollowUp(questions);
    expect(wa).not.toContain('Which ballpark budget bracket');
    expect(wa).toContain('*1. When do you want the initial design preview');

    const email = formatEmailFollowUp(questions);
    expect(email).not.toContain('Which ballpark budget bracket');
    expect(email).toContain('• 1. When do you want the initial design preview');
  });

  it('returns a clean message when zero open questions remain', () => {
    const resolved = SAMPLE_QUESTIONS.map((q) => ({
      ...q,
      selectedOptionId: q.options[0].id,
      resolvedValue: q.options[0].text,
    }));

    const wa = formatWhatsAppFollowUp(resolved, { projectTitle: 'Gym App' });
    expect(wa).toContain('No open clarifying questions left');
    expect(wa).toContain('Gym App');

    const email = formatEmailFollowUp([], { projectType: 'ui_ux_design' });
    expect(email.startsWith('Subject:')).toBe(true);
    expect(email).toContain('no open clarifying questions remaining');
  });

  it('restores PII placeholders locally so zero tokens leak into copied messages', () => {
    const raw = 'Send updates to rohan.demo@example.com or +91 98765 43210.';
    const { piiEntries } = maskPii(raw);

    const questions: ClarifyingQuestion[] = [
      {
        id: 'q-pii',
        rank: 1,
        prompt: 'Should launch alerts go to [EMAIL_1]?',
        whyItMatters: 'Needed for handover',
        linkedGapIds: [],
        options: [
          {
            id: 'opt-a',
            label: 'A',
            text: 'Email [EMAIL_1]',
            impact: 'Uses email',
          },
          {
            id: 'opt-b',
            label: 'B',
            text: 'WhatsApp [PHONE_1]',
            impact: 'Uses phone',
          },
          {
            id: 'opt-c',
            label: 'C',
            text: 'Both [EMAIL_1] and [PHONE_1]',
            impact: 'Uses both',
          },
        ],
        selectedOptionId: null,
        resolvedValue: null,
      },
    ];

    const wa = formatWhatsAppFollowUp(questions, {
      piiEntries,
      projectTitle: 'Contact for [EMAIL_1]',
      intro: 'Confirm for [PHONE_1]:',
    });
    expect(wa).not.toContain('[EMAIL_1]');
    expect(wa).not.toContain('[PHONE_1]');
    expect(wa).toContain('rohan.demo@example.com');
    expect(wa).toContain('+91 98765 43210');

    const email = formatEmailFollowUp(questions, { piiEntries });
    expect(email).not.toContain('[EMAIL_1]');
    expect(email).not.toContain('[PHONE_1]');
    expect(email).toContain('rohan.demo@example.com');
    expect(email).toContain('+91 98765 43210');
  });
});
