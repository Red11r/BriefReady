import { describe, expect, it, vi } from 'vitest';
import {
  callSarvamPrism,
  evaluatePhaseAPrism,
  evaluateReadyCheckPrism,
  evaluateUpdatePrism,
  getNoulScore,
  PRISM_ANSWERS_QUESTION_THRESHOLD,
  PRISM_CORRECTION_THRESHOLD,
  PRISM_CURRENCY_EXPLICIT_THRESHOLD,
  PRISM_FIRM_THRESHOLD,
  PRISM_MISSED_INFO_THRESHOLD,
  PRISM_READY_CHECK_THRESHOLD,
} from '@/lib/server/sarvam-prism';

describe('sarvam-prism client (/v2/systemone contract)', () => {
  it('sends Bearer auth, model, state, and questions and parses top-level answers (noul + choice)', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          model: 'sarvam-prism',
          answers: {
            missed_info: { type: 'noul', noul: 0.22 },
            routing: {
              type: 'choice',
              choice: 'currency',
              confidence: 0.91,
              probabilities: { currency: 0.91, scope: 0.09 },
            },
          },
          usage: { input_tokens: 42, output_tokens: 0 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const result = await callSarvamPrism({
      apiKey: 'sk-prism-test',
      model: 'sarvam-prism',
      state: { brief: 'test' },
      questions: {
        missed_info: { type: 'noul', instructions: 'Anything missed?' },
        routing: {
          type: 'choice',
          instructions: 'Pick category',
          criteria: {
            currency: 'Missing currency symbol',
            scope: 'Missing deliverable',
          },
        },
      },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.sarvam.ai/v2/systemone');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Bearer sk-prism-test',
    );
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.model).toBe('sarvam-prism');
    expect(sentBody.questions.routing.criteria).toEqual({
      currency: 'Missing currency symbol',
      scope: 'Missing deliverable',
    });

    expect(getNoulScore(result, 'missed_info')).toBe(0.22);
    expect(result?.answers.routing).toEqual({
      type: 'choice',
      choice: 'currency',
      confidence: 0.91,
      probabilities: { currency: 0.91, scope: 0.09 },
    });
  });

  it('is strictly fail-safe on missing key, HTTP error, malformed JSON, and timeout/abort', async () => {
    const missingKeyFetch = vi.fn();
    expect(
      await callSarvamPrism({
        apiKey: '   ',
        state: 'x',
        questions: { q: { type: 'noul', instructions: 'Test?' } },
        fetchImpl: missingKeyFetch as unknown as typeof fetch,
      }),
    ).toBeNull();
    expect(missingKeyFetch).not.toHaveBeenCalled();

    expect(
      await callSarvamPrism({
        apiKey: 'sk-test',
        state: 'x',
        questions: { q: { type: 'noul', instructions: 'Test?' } },
        fetchImpl: (async () =>
          new Response('Service Unavailable', { status: 503 })) as typeof fetch,
      }),
    ).toBeNull();

    // Wrong top-level key ("results" instead of "answers") must return null
    expect(
      await callSarvamPrism({
        apiKey: 'sk-test',
        state: 'x',
        questions: { q: { type: 'noul', instructions: 'Test?' } },
        fetchImpl: (async () =>
          new Response(JSON.stringify({ results: { q: { type: 'noul', noul: 0.9 } } }), {
            status: 200,
          })) as typeof fetch,
      }),
    ).toBeNull();

    // Timeout / rejection must never throw
    expect(
      await callSarvamPrism({
        apiKey: 'sk-test',
        state: 'x',
        questions: { q: { type: 'noul', instructions: 'Test?' } },
        fetchImpl: (async () => {
          throw new DOMException('Aborted', 'AbortError');
        }) as typeof fetch,
      }),
    ).toBeNull();

    // Out-of-range probability is dropped cleanly
    const outOfRange = await callSarvamPrism({
      apiKey: 'sk-test',
      state: 'x',
      questions: { q: { type: 'noul', instructions: 'Test?' } },
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ answers: { q: { type: 'noul', noul: 1.5 } } }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(getNoulScore(outOfRange, 'q')).toBeNull();
  });

  it('applies exact Phase A, Update, and Ready Check decision thresholds', async () => {
    expect(PRISM_FIRM_THRESHOLD).toBe(0.8);
    expect(PRISM_CORRECTION_THRESHOLD).toBe(0.8);
    expect(PRISM_ANSWERS_QUESTION_THRESHOLD).toBe(0.75);
    expect(PRISM_CURRENCY_EXPLICIT_THRESHOLD).toBe(0.8);
    expect(PRISM_MISSED_INFO_THRESHOLD).toBe(0.75);
    expect(PRISM_READY_CHECK_THRESHOLD).toBe(0.8);

    const phaseA = await evaluatePhaseAPrism({
      apiKey: 'sk-test',
      maskedBrief: 'Budget aadha lakh, ek mahina',
      extractedSummary: {
        fields: [{ key: 'budget', value: '50,000 (currency TBC)' }],
        checklist: [],
        ambiguousTerms: [],
        missingFields: [],
      },
      budgetQuotes: ['aadha lakh'],
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            answers: {
              missed_info: { type: 'noul', noul: 0.78 },
              currency_explicit: { type: 'noul', noul: 0.12 },
            },
          }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(phaseA.available).toBe(true);
    expect(phaseA.missedInfoFlagged).toBe(true);
    expect(phaseA.currencyExplicit).toBe(false);

    const update = await evaluateUpdatePrism({
      apiKey: 'sk-test',
      maskedMessage: 'Maybe Friday, actually INR',
      extractedSummary: {
        fields: [{ key: 'timeline', value: 'Friday' }],
        checklist: [],
        exclusions: [],
        ambiguousTerms: [],
      },
      budgetQuotes: ['INR'],
      hasFieldUpdates: true,
      answerCandidates: [
        {
          id: 'cand-1',
          questionPrompt: 'When is launch?',
          candidateValue: 'Friday',
          quote: 'Maybe Friday',
        },
      ],
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            answers: {
              missed_info: { type: 'noul', noul: 0.2 },
              currency_explicit: { type: 'noul', noul: 0.95 },
              firm: { type: 'noul', noul: 0.35 },
              correction: { type: 'noul', noul: 0.85 },
              ans_cand_1: { type: 'noul', noul: 0.74 },
            },
          }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(update.missedInfoFlagged).toBe(false);
    expect(update.currencyExplicit).toBe(true);
    expect(update.firm).toBe(false);
    expect(update.correction).toBe(true);
    expect(update.candidateFlags['cand-1'].answersQuestion).toBe(false);

    const ready = await evaluateReadyCheckPrism({
      apiKey: 'sk-test',
      structuredState: { fields: [], missingItems: [] },
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            answers: { ready_check: { type: 'noul', noul: 0.79 } },
          }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(ready.available).toBe(true);
    expect(ready.ready).toBe(false);
  });
});
