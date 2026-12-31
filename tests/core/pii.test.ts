import { describe, expect, it } from 'vitest';
import type { BriefAnalysis } from '@/lib/contracts';
import {
  buildMaskedDisplay,
  maskPii,
  remapAnalysisToOriginal,
  remapSpanToOriginal,
  restorePlaceholders,
} from '@/lib/pii';
import { contradictoryEmailSample } from '@/lib/samples/contradictory-email';
import { hinglishWhatsappSample } from '@/lib/samples/hinglish-whatsapp';

describe('maskPii', () => {
  it('masks emails and +91 / 10-digit phones by default, keeping URLs and names unmasked', () => {
    const raw =
      'Hi Rohan,\nReach me at rohan.demo@example.com or +91 98765 43210 (alt: 9123456789).\nRef: https://example.com/shop';
    const res = maskPii(raw);

    expect(res.counts).toEqual({
      email: 1,
      phone: 2,
      url: 0,
      name: 0,
      total: 3,
    });
    expect(res.maskedText).toContain('[EMAIL_1]');
    expect(res.maskedText).toContain('[PHONE_1]');
    expect(res.maskedText).toContain('[PHONE_2]');
    expect(res.maskedText).not.toContain('rohan.demo@example.com');
    expect(res.maskedText).not.toContain('+91 98765 43210');
    expect(res.maskedText).not.toContain('9123456789');
    // Defaults: URLs and names untouched
    expect(res.maskedText).toContain('https://example.com/shop');
    expect(res.maskedText).toContain('Hi Rohan,');

    // Exact round-trip restoration
    expect(restorePlaceholders(res.maskedText, res.piiEntries)).toBe(raw);
  });

  it('masks the fictional contact info in the hinglish-whatsapp fixture cleanly', () => {
    const res = maskPii(hinglishWhatsappSample.rawText);

    expect(res.counts.email).toBe(1);
    expect(res.counts.phone).toBe(1);
    expect(res.maskedText).not.toContain('rohan.demo@example.com');
    expect(res.maskedText).not.toContain('+91 98765 43210');
    expect(res.maskedText).toContain('🔥');
    expect(res.maskedText).toContain('🙏');
    expect(restorePlaceholders(res.maskedText, res.piiEntries)).toBe(
      hinglishWhatsappSample.rawText,
    );
  });

  it('supports common international and local 10-digit phone formats', () => {
    const raw =
      'India: +91-9876543210, US: +1 (415) 555-0199, Local: 555-123-4567, Grouped: 98765 43210, Paren: (212) 555-0142';
    const res = maskPii(raw);

    expect(res.counts.phone).toBe(5);
    expect(res.maskedText).toBe(
      'India: [PHONE_1], US: [PHONE_2], Local: [PHONE_3], Grouped: [PHONE_4], Paren: [PHONE_5]',
    );
    expect(restorePlaceholders(res.maskedText, res.piiEntries)).toBe(raw);
  });

  it('skips budgets, currencies, dates, version numbers, and long numeric IDs', () => {
    const raw =
      'Budget ₹15,000 fixed, $1,500 USD, Rs. 9876543210, 15000, 9876543210/-, INR 1234567890, 25000k. ' +
      'Dates: 2026-12-29, 12/05/2026, 29-12-2026. ' +
      'Versions: v1.2.3, 16.5.3, Next 16.5.3.0. Order ID: 1234567890123456.';
    const res = maskPii(raw);

    expect(res.counts.total).toBe(0);
    expect(res.piiEntries).toEqual([]);
    expect(res.maskedText).toBe(raw);
  });

  it('masks URLs only when maskUrls is enabled and trims trailing sentence punctuation', () => {
    const raw = 'See https://example.com/demo?a=1. Also check www.briefready.app, please!';

    const off = maskPii(raw);
    expect(off.counts.url).toBe(0);
    expect(off.maskedText).toBe(raw);

    const on = maskPii(raw, { maskUrls: true });
    expect(on.counts.url).toBe(2);
    expect(on.maskedText).toBe('See [URL_1]. Also check [URL_2], please!');
    expect(on.piiEntries[0].original).toBe('https://example.com/demo?a=1');
    expect(on.piiEntries[1].original).toBe('www.briefready.app');
    expect(restorePlaceholders(on.maskedText, on.piiEntries)).toBe(raw);
  });

  it('masks salutation-only names when maskNames is enabled without touching "Hi team,"', () => {
    const raw = 'Hi Rohan,\nPlease review.\nThanks, Priya\nHi team,\nGo ahead.\nRegards,\nAnanya Mehta\nSpiceRoute Foods';
    const off = maskPii(raw);
    expect(off.counts.name).toBe(0);

    const on = maskPii(raw, { maskNames: true });
    expect(on.counts.name).toBe(3);
    expect(on.maskedText).toContain('Hi [NAME_1],');
    expect(on.maskedText).toContain('Thanks, [NAME_2]');
    expect(on.maskedText).toContain('Hi team,');
    expect(on.maskedText).toContain('Regards,\n[NAME_3]\nSpiceRoute Foods');
    expect(restorePlaceholders(on.maskedText, on.piiEntries)).toBe(raw);

    // Confirm real fixture "Hi team," stays unmasked and "Ananya Mehta" masks cleanly.
    const ce = maskPii(contradictoryEmailSample.rawText, { maskNames: true });
    expect(ce.maskedText).toContain('Hi team,');
    expect(ce.maskedText).toContain('Regards,\n[NAME_1]\nSpiceRoute Foods');
    expect(restorePlaceholders(ce.maskedText, ce.piiEntries)).toBe(
      contradictoryEmailSample.rawText,
    );
  });

  it('gives repeated identical tokens distinct sequential placeholders and exact offsets', () => {
    const raw = 'Primary: a@b.com, backup: a@b.com, phone: 9876543210 / 9876543210.';
    const res = maskPii(raw);

    expect(res.counts.email).toBe(2);
    expect(res.counts.phone).toBe(2);
    expect(res.maskedText).toBe(
      'Primary: [EMAIL_1], backup: [EMAIL_2], phone: [PHONE_1] / [PHONE_2].',
    );
    for (const entry of res.piiEntries) {
      expect(raw.slice(entry.origStart, entry.origEnd)).toBe(entry.original);
      expect(res.maskedText.slice(entry.maskedStart, entry.maskedEnd)).toBe(
        entry.placeholder,
      );
    }
    expect(restorePlaceholders(res.maskedText, res.piiEntries)).toBe(raw);
  });

  it('keeps UTF-16 offsets exact across emojis / surrogate pairs', () => {
    const raw = '🔥🔥 Mail me at superlong.client.address@example.co.in 🚀 Call +91 98765 43210 ASAP ✅';
    const res = maskPii(raw);

    expect(res.counts.total).toBe(2);
    for (const entry of res.piiEntries) {
      expect(raw.slice(entry.origStart, entry.origEnd)).toBe(entry.original);
      expect(res.maskedText.slice(entry.maskedStart, entry.maskedEnd)).toBe(
        entry.placeholder,
      );
    }

    const phrase = 'ASAP ✅';
    const mStart = res.maskedText.indexOf(phrase);
    const mEnd = mStart + phrase.length;
    const { origStart, origEnd } = remapSpanToOriginal(mStart, mEnd, res.piiEntries);
    expect(raw.slice(origStart, origEnd)).toBe(phrase);

    const across = res.maskedText.slice(
      res.maskedText.indexOf('Mail'),
      res.maskedText.indexOf('ASAP'),
    );
    const aStart = res.maskedText.indexOf(across);
    const mapped = remapSpanToOriginal(aStart, aStart + across.length, res.piiEntries);
    expect(restorePlaceholders(across, res.piiEntries)).toBe(
      raw.slice(mapped.origStart, mapped.origEnd),
    );
  });

  it('snaps inward-sliced placeholder offsets outward to the full original token', () => {
    const raw = 'Contact: rohan.demo@example.com now';
    const res = maskPii(raw);
    const entry = res.piiEntries[0];

    const mapped = remapSpanToOriginal(
      entry.maskedStart + 2,
      entry.maskedEnd - 2,
      res.piiEntries,
    );
    expect(raw.slice(mapped.origStart, mapped.origEnd)).toBe(entry.original);
  });

  it('leaves unrelated bracketed tokens untouched in restorePlaceholders', () => {
    const raw = 'Send to rohan@example.com';
    const res = maskPii(raw);
    const text = '[TODO] Reach [EMAIL_1] or [EMAIL_99] and keep [TBC] notes.';

    expect(restorePlaceholders(text, res.piiEntries)).toBe(
      '[TODO] Reach rohan@example.com or [EMAIL_99] and keep [TBC] notes.',
    );
  });

  it('remaps analysis spans and restores text while keeping unverified spans null', () => {
    const raw = '🔥 Email rohan.demo@example.com and call +91 98765 43210 for a website build.';
    const { maskedText, piiEntries } = maskPii(raw);

    const emailQuote = 'Email [EMAIL_1] and call [PHONE_1]';
    const emailStart = maskedText.indexOf(emailQuote);
    const emailEnd = emailStart + emailQuote.length;

    const tailQuote = 'website build';
    const tailStart = maskedText.indexOf(tailQuote);
    const tailEnd = tailStart + tailQuote.length;

    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [
        {
          id: 'sp-1',
          quote: emailQuote,
          start: emailStart,
          end: emailEnd,
          offsetHint: emailStart,
          kind: 'fact',
          linkedItemIds: ['fld-1'],
          verificationStatus: 'exact',
        },
        {
          id: 'sp-2',
          quote: tailQuote,
          start: tailStart,
          end: tailEnd,
          offsetHint: tailStart,
          kind: 'fact',
          linkedItemIds: ['chk-1'],
          verificationStatus: 'exact',
        },
        {
          id: 'sp-3',
          quote: 'Hallucinated sync for [EMAIL_1]',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'unverified',
        },
      ],
      ambiguousItems: [
        {
          id: 'amb-1',
          term: 'call [PHONE_1]',
          reason: 'Unclear business hours for [PHONE_1].',
          spanId: 'sp-1',
          origin: 'quote',
        },
      ],
      missingItems: [
        {
          id: 'm-1',
          field: 'budget',
          label: 'Budget',
          reason: 'Confirm with [EMAIL_1].',
          severity: 'blocker',
        },
      ],
      fields: [
        {
          id: 'fld-1',
          key: 'constraints',
          label: 'Contact',
          value: 'Reach [EMAIL_1] / [PHONE_1]',
          origin: 'quote',
          spanIds: ['sp-1'],
        },
      ],
      checklist: [
        {
          id: 'chk-1',
          label: 'Notify [EMAIL_1] on launch',
          category: 'Ops',
          origin: 'quote',
          spanIds: ['sp-2'],
          status: 'confirmed',
        },
      ],
      conflicts: [
        {
          id: 'cf-1',
          type: 'other',
          title: 'Channel conflict',
          summary: 'Verify [EMAIL_1] vs [PHONE_1].',
          rawClaims: [{ claim: 'Use [PHONE_1]', spanId: 'sp-1' }],
          severity: 'warning',
        },
      ],
      questions: [
        {
          id: 'q-1',
          rank: 1,
          prompt: 'Confirm alert recipient [EMAIL_1]?',
          whyItMatters: 'Avoids sending alerts to [PHONE_1] by mistake.',
          linkedGapIds: ['m-1'],
          options: [
            {
              id: 'q-1-a',
              label: 'A',
              text: 'Use [EMAIL_1]',
              impact: 'Email notifications to [EMAIL_1]',
            },
          ],
          selectedOptionId: 'q-1-a',
          resolvedValue: 'Use [EMAIL_1]',
        },
      ],
    };

    const remapped = remapAnalysisToOriginal(analysis, piiEntries);

    expect(remapped.spans[0].start).not.toBeNull();
    expect(remapped.spans[0].end).not.toBeNull();
    expect(raw.slice(remapped.spans[0].start!, remapped.spans[0].end!)).toBe(
      'Email rohan.demo@example.com and call +91 98765 43210',
    );
    expect(remapped.spans[0].quote).toBe(
      'Email rohan.demo@example.com and call +91 98765 43210',
    );

    expect(raw.slice(remapped.spans[1].start!, remapped.spans[1].end!)).toBe(
      'website build',
    );

    // Unverified span stays strictly null!
    expect(remapped.spans[2].start).toBeNull();
    expect(remapped.spans[2].end).toBeNull();
    expect(remapped.spans[2].verificationStatus).toBe('unverified');
    expect(remapped.spans[2].quote).toBe(
      'Hallucinated sync for rohan.demo@example.com',
    );

    expect(remapped.fields[0].value).toBe(
      'Reach rohan.demo@example.com / +91 98765 43210',
    );
    expect(remapped.checklist[0].label).toBe(
      'Notify rohan.demo@example.com on launch',
    );
    expect(remapped.ambiguousItems[0].term).toBe('call +91 98765 43210');
    expect(remapped.ambiguousItems[0].reason).toBe(
      'Unclear business hours for +91 98765 43210.',
    );
    expect(remapped.missingItems[0].reason).toBe(
      'Confirm with rohan.demo@example.com.',
    );
    expect(remapped.conflicts[0].summary).toBe(
      'Verify rohan.demo@example.com vs +91 98765 43210.',
    );
    expect(remapped.conflicts[0].rawClaims[0].claim).toBe('Use +91 98765 43210');
    expect(remapped.questions[0].prompt).toBe(
      'Confirm alert recipient rohan.demo@example.com?',
    );
    expect(remapped.questions[0].options[0].text).toBe(
      'Use rohan.demo@example.com',
    );
    expect(remapped.questions[0].resolvedValue).toBe(
      'Use rohan.demo@example.com',
    );
  });

  it('excludes URLs from phone/email masking when maskUrls is false, guards ID/budget numbers, avoids placeholder collisions, and restores labels/titles', () => {
    const raw =
      'API: https://api.acme.com/v1/org/9876543210/info Order 9876543210 SKU: 9876543210 budget 9876543210/month. ' +
      'Existing [EMAIL_1] token. Real: user@example.com';
    const res = maskPii(raw, { maskUrls: false });

    expect(res.maskedText).toContain('https://api.acme.com/v1/org/9876543210/info');
    expect(res.maskedText).toContain('Order 9876543210');
    expect(res.maskedText).toContain('SKU: 9876543210');
    expect(res.maskedText).toContain('budget 9876543210/month');
    expect(res.maskedText).toContain('Existing [EMAIL_1] token.');
    expect(res.counts.phone).toBe(0);
    expect(res.counts.email).toBe(1);
    expect(res.piiEntries[0].placeholder).toBe('[EMAIL_2]');
    expect(restorePlaceholders(res.maskedText, res.piiEntries)).toBe(raw);

    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [
        { id: 'm1', field: 'budget', label: 'Budget for [EMAIL_2]', reason: 'Missing', severity: 'blocker' },
      ],
      fields: [
        { id: 'f1', key: 'constraints', label: 'Owner [EMAIL_2]', value: 'Yes', origin: 'quote', spanIds: [] },
      ],
      checklist: [],
      questions: [],
      conflicts: [
        { id: 'cf1', type: 'other', title: 'Mismatch for [EMAIL_2]', summary: 'Check', rawClaims: [], severity: 'warning' },
      ],
    };
    const remapped = remapAnalysisToOriginal(analysis, res.piiEntries);
    expect(remapped.missingItems[0].label).toBe('Budget for user@example.com');
    expect(remapped.fields[0].label).toBe('Owner user@example.com');
    expect(remapped.conflicts[0].title).toBe('Mismatch for user@example.com');
  });

  it('does not match signoff names across blank lines (LIB-4)', () => {
    const raw = 'Thanks,\n\nPlease.\n\nRegards,\n\nMonday\nWe need a website.';
    const res = maskPii(raw, { maskNames: true });
    expect(res.counts.name).toBe(0);
    expect(res.maskedText).toBe(raw);
  });
});

describe('buildMaskedDisplay', () => {
  it('projects original text and spans to masked offsets while guarding stale/overlapping entries', () => {
    const raw = 'Mail rohan.demo@example.com for a website build.';
    const { piiEntries } = maskPii(raw);
    const quote = 'website build';
    const qStart = raw.indexOf(quote);
    const display = buildMaskedDisplay(
      raw,
      [
        {
          id: 'sp-1',
          quote,
          start: qStart,
          end: qStart + quote.length,
          offsetHint: qStart,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'exact',
        },
        {
          id: 'sp-unv',
          quote: 'invented',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'unverified',
        },
      ],
      [
        ...piiEntries,
        // Overlapping entry and out-of-bounds stale entry should be skipped cleanly
        {
          ...piiEntries[0],
          id: 'pii-dup',
          origStart: piiEntries[0].origStart + 1,
        },
        {
          ...piiEntries[0],
          id: 'pii-oob',
          origStart: raw.length + 5,
          origEnd: raw.length + 10,
        },
      ],
    );

    expect(display.text).toBe('Mail [EMAIL_1] for a website build.');
    expect(
      display.text.slice(display.spans[0].start!, display.spans[0].end!),
    ).toBe(quote);
    expect(display.spans[1].start).toBeNull();
    expect(display.spans[1].end).toBeNull();
  });
});
