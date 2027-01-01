import { describe, expect, it, vi } from 'vitest';
import type { UpdateExtraction, UpdateRequest } from '@/lib/contracts';
import { LlmProviderError, type ServerEnv } from '@/lib/server/env';
import { runUpdatePipeline } from '@/lib/server/update';

function makeTestEnv(): ServerEnv {
  return {
    sarvamApiKey: 'test-sarvam-key',
    adaptionApiKey: 'test-adaption-key',
    sarvamPrimaryModel: 'glm5.3-flash',
    sarvamFallbackModel: 'sarvam-105b',
    sarvamPrismModel: 'sarvam-prism',
    adaptionModel: 'qwen4-35b-a3b',
  };
}

function makeUpdateRequest(overrides: Partial<UpdateRequest> = {}): UpdateRequest {
  return {
    sourceId: 'src-2',
    rawText: 'Budget aadha lakh. No admin panel. Launch Friday.',
    piiCount: 0,
    openQuestions: [
      {
        id: 'q-launch',
        rank: 1,
        prompt: 'When should we launch?',
        linkedGapIds: ['miss-timeline'],
        options: [
          { id: 'opt-a', label: 'A', text: 'This Friday' },
          { id: 'opt-b', label: 'B', text: 'Next month' },
          { id: 'opt-c', label: 'C', text: 'Flexible' },
        ],
      },
    ],
    existingFields: [],
    existingChecklist: [
      { id: 'chk-admin', label: 'Admin panel', status: 'confirmed' },
    ],
    activeGapIds: ['miss-timeline', 'miss-budget'],
    ...overrides,
  };
}

function makeExtraction(overrides: Partial<UpdateExtraction> = {}): UpdateExtraction {
  return {
    spans: [
      {
        id: 'sp-budget',
        quote: 'aadha lakh',
        offsetHint: 7,
        kind: 'fact',
        linkedItemIds: ['fld-budget'],
      },
      {
        id: 'sp-excl',
        quote: 'No admin panel',
        offsetHint: 19,
        kind: 'fact',
        linkedItemIds: ['chk-admin'],
      },
      {
        id: 'sp-time',
        quote: 'Launch Friday',
        offsetHint: 35,
        kind: 'fact',
        linkedItemIds: ['fld-time'],
      },
    ],
    fields: [
      {
        id: 'fld-budget',
        key: 'budget',
        label: 'Budget',
        value: '50,000',
        origin: 'quote',
        spanIds: ['sp-budget'],
        currencyConfirmed: null,
      },
    ],
    checklist: [],
    exclusions: [
      {
        targetLabel: 'Admin panel',
        matchedChecklistId: 'chk-admin',
        reason: 'Client explicitly excluded admin panel.',
        spanId: 'sp-excl',
      },
    ],
    answerCandidates: [
      {
        questionId: 'q-launch',
        optionId: 'opt-a',
        value: 'This Friday',
        confidence: 'high',
        spanId: 'sp-time',
      },
    ],
    ambiguousItems: [],
    conflicts: [],
    ...overrides,
  };
}

describe('runUpdatePipeline', () => {
  it('verifies quotes strictly against THIS new message only and stamps sourceId', async () => {
    const res = await runUpdatePipeline(makeUpdateRequest(), {
      env: makeTestEnv(),
      callSarvamUpdate: vi.fn(async () =>
        makeExtraction({
          spans: [
            ...makeExtraction().spans,
            {
              id: 'sp-old',
              quote: 'Quote from earlier message not in src-2',
              offsetHint: 0,
              kind: 'fact',
              linkedItemIds: ['chk-old'],
            },
          ],
          checklist: [
            {
              id: 'chk-old',
              label: 'Old feature',
              category: 'Core',
              origin: 'quote',
              spanIds: ['sp-old'],
              status: 'confirmed',
            },
          ],
        }),
      ),
      evaluateUpdatePrism: vi.fn(async () => ({
        available: true,
        missedInfoScore: 0.1,
        missedInfoFlagged: false,
        currencyExplicitScore: 0.05,
        currencyExplicit: false,
        firmScore: 0.92,
        firm: true,
        correctionScore: 0.15,
        correction: false,
        candidateFlags: {
          'q-launch_0': {
            firmScore: 0.92,
            firm: true,
            correctionScore: 0.15,
            correction: false,
            answersQuestionScore: 0.91,
            answersQuestion: true,
          },
        },
      })),
    });

    expect(res.sourceId).toBe('src-2');
    expect(res.spans.every((s) => s.sourceId === 'src-2')).toBe(true);
    // Unmatched quote from earlier message downgraded to unverified/needs_review
    expect(res.spans.find((s) => s.id === 'sp-old')?.verificationStatus).toBe('unverified');
    expect(res.checklist.find((c) => c.id === 'chk-old')?.origin).toBe('needs_review');
    // Unstated currency keeps (currency TBC) with NO retry
    expect(res.fields[0].currencyConfirmed).toBe(false);
    expect(res.fields[0].value).toContain('(currency TBC)');
    expect(res.answerVerdicts[0].verdict).toBe('accepted');
    expect(res.exclusions[0].origin).toBe('quote');
    expect(res.exclusions[0].matchedChecklistId).toBe('chk-admin');
  });

  it('on tentative firm < 0.80 or answers_question < 0.75: NO retry, downgrades safely', async () => {
    const callSarvamUpdate = vi.fn(async () => makeExtraction());
    const res = await runUpdatePipeline(
      makeUpdateRequest({ rawText: 'Maybe Friday, aadha lakh, No admin panel.' }),
      {
        env: makeTestEnv(),
        callSarvamUpdate,
        evaluateUpdatePrism: vi.fn(async () => ({
          available: true,
          missedInfoScore: 0.1,
          missedInfoFlagged: false,
          currencyExplicitScore: 0.1,
          currencyExplicit: false,
          firmScore: 0.4,
          firm: false,
          correctionScore: 0.2,
          correction: false,
          candidateFlags: {
            'q-launch_0': {
              firmScore: 0.4,
              firm: false,
              correctionScore: 0.2,
              correction: false,
              answersQuestionScore: 0.5,
              answersQuestion: false,
            },
          },
        })),
      },
    );

    expect(callSarvamUpdate).toHaveBeenCalledTimes(1);
    expect(res.fields[0].origin).toBe('needs_review');
    expect(res.answerVerdicts[0].verdict).toBe('rejected');
    expect(res.prismFlags.tentativeSpanIds.length).toBeGreaterThan(0);
  });

  it('caps missed_info retry at 1 and keeps attempt-1 verified facts even if retry throws', async () => {
    const callSarvamUpdate = vi
      .fn()
      .mockResolvedValueOnce(makeExtraction())
      .mockRejectedValueOnce(
        new LlmProviderError({
          provider: 'sarvam',
          kind: 'timeout',
          retryable: true,
          message: 'timeout',
        }),
      );
    const callAdaptionUpdate = vi.fn(async () => {
      throw new LlmProviderError({
        provider: 'adaption',
        kind: 'timeout',
        retryable: true,
        message: 'timeout',
      });
    });

    const res = await runUpdatePipeline(makeUpdateRequest(), {
      env: makeTestEnv(),
      now: () => 0,
      callSarvamUpdate,
      callAdaptionUpdate,
      evaluateUpdatePrism: vi.fn(async () => ({
        available: true,
        missedInfoScore: 0.85,
        missedInfoFlagged: true,
        currencyExplicitScore: null,
        currencyExplicit: null,
        firmScore: 0.9,
        firm: true,
        correctionScore: 0.1,
        correction: false,
        candidateFlags: {},
      })),
    });

    expect(res.prismFlags.retriedForMissedInfo).toBe(true);
    // Attempt-1 verified exclusions & fields remain intact
    expect(res.exclusions[0].matchedChecklistId).toBe('chk-admin');
    expect(res.fields).toHaveLength(1);
    expect(res.sourceWarning?.kind).toBe('missed_info');
  });

  it('short-circuits sarvam-105b on 401/402/403 from glm5.3-flash -> Adaption', async () => {
    const callSarvamUpdate = vi.fn(async () => {
      throw new LlmProviderError({
        provider: 'sarvam',
        kind: 'server_error',
        retryable: false,
        status: 403,
        message: 'forbidden',
      });
    });
    const callAdaptionUpdate = vi.fn(async () => makeExtraction());

    const res = await runUpdatePipeline(makeUpdateRequest(), {
      env: makeTestEnv(),
      callSarvamUpdate,
      callAdaptionUpdate,
      evaluateUpdatePrism: vi.fn(async () => ({
        available: false,
        missedInfoScore: null,
        missedInfoFlagged: false,
        currencyExplicitScore: null,
        currencyExplicit: null,
        firmScore: null,
        firm: null,
        correctionScore: null,
        correction: null,
        candidateFlags: {},
      })),
    });

    expect(callSarvamUpdate).toHaveBeenCalledTimes(1);
    expect(callAdaptionUpdate).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('live');
  });

  it('uses per-field Prism certainty so a hedged budget does not downgrade a firm timeline', async () => {
    const res = await runUpdatePipeline(
      makeUpdateRequest({
        rawText: 'ceiling baad mein dekhte hain. add full build by tomorrow!!',
        openQuestions: [],
        existingChecklist: [],
      }),
      {
        env: makeTestEnv(),
        callSarvamUpdate: vi.fn(async () => ({
          spans: [
            {
              id: 'sp-bud',
              quote: 'ceiling baad mein dekhte hain',
              offsetHint: 0,
              kind: 'fact' as const,
              linkedItemIds: ['f-bud'],
            },
            {
              id: 'sp-time',
              quote: 'by tomorrow!!',
              offsetHint: 46,
              kind: 'fact' as const,
              linkedItemIds: ['f-time'],
            },
          ],
          fields: [
            {
              id: 'f-bud',
              key: 'budget' as const,
              label: 'Budget',
              value: 'Ceiling TBD',
              origin: 'quote' as const,
              spanIds: ['sp-bud'],
              currencyConfirmed: false,
            },
            {
              id: 'f-time',
              key: 'timeline' as const,
              label: 'Timeline',
              value: 'Tomorrow',
              origin: 'quote' as const,
              spanIds: ['sp-time'],
              currencyConfirmed: null,
            },
          ],
          checklist: [],
          exclusions: [],
          answerCandidates: [],
          ambiguousItems: [],
          conflicts: [],
        })),
        evaluateUpdatePrism: vi.fn(async () => ({
          available: true,
          missedInfoScore: 0.1,
          missedInfoFlagged: false,
          currencyExplicitScore: 0.1,
          currencyExplicit: false,
          firmScore: 0.45,
          firm: false,
          correctionScore: 0.2,
          correction: false,
          candidateFlags: {},
          fieldFirmFlags: {
            budget: false,
            timeline: true,
          },
        })),
      },
    );

    const budget = res.fields.find((f) => f.key === 'budget');
    const timeline = res.fields.find((f) => f.key === 'timeline');
    expect(budget?.origin).toBe('needs_review');
    expect(timeline?.origin).toBe('quote');
    expect(res.prismFlags.tentativeSpanIds).toEqual(['sp-bud']);
  });
});
