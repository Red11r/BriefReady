import { describe, expect, it } from 'vitest';
import type { ClarifyingQuestion } from '@/lib/contracts';
import {
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import { maskPii } from '@/lib/pii';
import { contradictoryEmailSample } from './fixtures/samples/contradictory-email';
import { hinglishWhatsappSample } from './fixtures/samples/hinglish-whatsapp';

describe('copy-templates', () => {
  it('formats WhatsApp follow-up sorted by rank with bold markers and A/B/C lines', () => {
    const shuffled = [...hinglishWhatsappSample.response.analysis.questions].reverse();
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
      contradictoryEmailSample.response.analysis.questions,
      { projectType: 'mobile_app' },
    );

    expect(text.startsWith('Subject: Quick questions to finalize your mobile app brief')).toBe(
      true,
    );
    expect(text).toContain('• 1. Your brief asks for a full Swiggy-like');
    expect(text).toContain('  - A: Keep Friday + ₹15,000');
    expect(text).toContain('  - B: Revise timeline to 3–5 weeks');
    expect(text).toContain('  - C: Keep full Swiggy-like scope');
  });

  it('omits resolved questions and renumbers remaining open ones', () => {
    const questions = hinglishWhatsappSample.response.analysis.questions.map((q) =>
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
    const resolved = hinglishWhatsappSample.response.analysis.questions.map((q) => ({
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
