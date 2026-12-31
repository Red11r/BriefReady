import { describe, expect, it, vi } from 'vitest';
import {
  ApiErrorSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '@/lib/contracts';
import { LlmProviderError, type ServerEnv } from '@/lib/server/env';
import type { AdaptionCallInput } from '@/lib/server/llm-adaption';
import type { SarvamCallInput } from '@/lib/server/llm-sarvam';
import {
  PipelineError,
  runAnalyzePipeline,
  runQuestionsPipeline,
} from '@/lib/server/pipeline';

function makeTestEnv(overrides: Partial<ServerEnv> = {}): ServerEnv {
  return {
    sarvamApiKey: 'test-sarvam-secret-key',
    adaptionApiKey: 'test-adaption-secret-key',
    sarvamPrimaryModel: 'glm5.3-flash',
    sarvamFallbackModel: 'sarvam-105b',
    sarvamPrismModel: 'sarvam-prism',
    adaptionModel: 'qwen4-35b-a3b',
    ...overrides,
  };
}

function makePhaseAExtraction(
  overrides: Partial<PhaseAExtraction> = {},
): PhaseAExtraction {
  return {
    isProjectRequest: true,
    detectedProjectType: 'website',
    spans: [
      {
        id: 'sp-1',
        quote: 'sneaker store website',
        offsetHint: 10,
        kind: 'fact',
        linkedItemIds: ['fld-goal'],
      },
      {
        id: 'sp-2',
        quote: 'Razorpay checkout',
        offsetHint: 37,
        kind: 'fact',
        linkedItemIds: ['chk-pay'],
      },
    ],
    ambiguousItems: [],
    missingItems: [
      {
        id: 'miss-budget',
        field: 'budget',
        label: 'Budget range',
        reason: 'No budget mentioned.',
        severity: 'blocker',
      },
    ],
    fields: [
      {
        id: 'fld-goal',
        key: 'goal',
        label: 'Goal',
        value: 'Build a sneaker store website',
        origin: 'quote',
        spanIds: ['sp-1'],
        currencyConfirmed: null,
      },
    ],
    checklist: [
      {
        id: 'chk-pay',
        label: 'Razorpay checkout integration',
        category: 'Payments',
        origin: 'quote',
        spanIds: ['sp-2'],
        status: 'confirmed',
      },
    ],
    conflicts: [],
    ...overrides,
  };
}

function makePhaseBQuestions(
  overrides: Partial<PhaseBQuestions> = {},
): PhaseBQuestions {
  return {
    questions: [
      {
        id: 'q-1',
        rank: 1,
        prompt: 'What budget range is available?',
        kind: 'missing',
        tag: 'Budget',
        linkedGapIds: ['miss-budget', 'miss-1', 'ghost-gap-id'],
        options: [
          {
            id: 'q-1-a',
            label: 'A',
            text: 'Under ₹25k (lean catalog MVP)',
            effects: [{ target: 'budget', action: 'set_field', value: 'Under ₹25k' }],
          },
          {
            id: 'q-1-b',
            label: 'B',
            text: '₹25k–₹60k (full checkout flow)',
            effects: [{ target: 'budget', action: 'set_field', value: '₹25k–₹60k' }],
          },
          {
            id: 'q-1-c',
            label: 'C',
            text: '₹60k+ (custom inventory admin)',
            effects: [{ target: 'budget', action: 'set_field', value: '₹60k+' }],
          },
        ],
      },
    ],
    ...overrides,
  };
}

const neutralPrism = async () => ({
  available: false,
  missedInfoScore: null,
  missedInfoFlagged: false,
  currencyExplicitScore: null,
  currencyExplicit: null,
});

const SAMPLE_BRIEF = 'We need a sneaker store website with Razorpay checkout.';

describe('runAnalyzePipeline', () => {
  it('happy path: glm5.3-flash Phase A → verify/clash → prism → subtitle-free glm5.3-flash Phase B', async () => {
    const callSarvamPhaseA = vi.fn(
      async (_input: SarvamCallInput) => makePhaseAExtraction(),
    );
    const callSarvamPhaseB = vi.fn(async () => makePhaseBQuestions());
    const callAdaptionPhaseA = vi.fn(async () => makePhaseAExtraction());
    const callAdaptionPhaseB = vi.fn(async () => makePhaseBQuestions());

    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: 'website', piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA,
        callSarvamPhaseB,
        callAdaptionPhaseA,
        callAdaptionPhaseB,
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.source).toBe('live');
    expect(response.phaseBStatus).toBe('ok');
    expect(callSarvamPhaseA).toHaveBeenCalledTimes(1);
    expect(callSarvamPhaseA.mock.calls[0][0].model).toBe('glm5.3-flash');
    expect(callAdaptionPhaseA).not.toHaveBeenCalled();
    expect(callSarvamPhaseB).toHaveBeenCalledTimes(1);
    expect(callAdaptionPhaseB).not.toHaveBeenCalled();

    const sp1 = response.analysis.spans.find((s) => s.id === 'sp-1')!;
    expect(sp1.verificationStatus).toBe('exact');
    expect(SAMPLE_BRIEF.slice(sp1.start!, sp1.end!)).toBe('sneaker store website');
    const q = response.analysis.questions[0];
    expect(q.linkedGapIds).toEqual(['miss-budget']);
    expect(q.kind).toBe('missing');
    expect(q.tag).toBe('Budget');
    expect(q.whyItMatters).toBeUndefined();
    expect(q.options[0].impact).toBeUndefined();
    expect(q.options[0].effects).toEqual([
      { target: 'budget', action: 'set_field', value: 'Under ₹25k' },
    ]);
    expect(response.verificationMeta.clashRuleCount).toBe(4);
  });

  it('rotates full order (glm5.3-flash → sarvam-105b → qwen4-35b-a3b) with exact timeout caps', async () => {
    const order: string[] = [];
    const timeouts: number[] = [];

    const callSarvamPhaseA = vi.fn(async (input: SarvamCallInput) => {
      order.push(`sarvam:${input.model}`);
      timeouts.push(input.timeoutMs);
      throw new LlmProviderError({
        provider: 'sarvam',
        kind: input.model === 'glm5.3-flash' ? 'timeout' : 'rate_limit',
        retryable: true,
        status: input.model === 'glm5.3-flash' ? null : 429,
        message: 'failed',
      });
    });
    const callAdaptionPhaseA = vi.fn(async (input: AdaptionCallInput) => {
      order.push(`adaption:${input.model}`);
      timeouts.push(input.timeoutMs);
      return makePhaseAExtraction();
    });

    const phaseBOrder: string[] = [];
    const phaseBTimeouts: number[] = [];
    const callSarvamPhaseB = vi.fn(async (input: SarvamCallInput) => {
      phaseBOrder.push(`sarvam:${input.model}`);
      phaseBTimeouts.push(input.timeoutMs);
      throw new LlmProviderError({
        provider: 'sarvam',
        kind: 'server_error',
        retryable: true,
        status: 503,
        message: 'down',
      });
    });
    const callAdaptionPhaseB = vi.fn(async (input: AdaptionCallInput) => {
      phaseBOrder.push(`adaption:${input.model}`);
      phaseBTimeouts.push(input.timeoutMs);
      return makePhaseBQuestions();
    });

    const res = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => 0,
        callSarvamPhaseA,
        callAdaptionPhaseA,
        callSarvamPhaseB,
        callAdaptionPhaseB,
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(res.phaseBStatus).toBe('ok');
    expect(order).toEqual([
      'sarvam:glm5.3-flash',
      'sarvam:sarvam-105b',
      'adaption:qwen4-35b-a3b',
    ]);
    expect(timeouts).toEqual([10_000, 5_000, 22_000]);
    expect(phaseBOrder).toEqual([
      'sarvam:glm5.3-flash',
      'sarvam:sarvam-105b',
      'adaption:qwen4-35b-a3b',
    ]);
    expect(phaseBTimeouts).toEqual([4_000, 3_500, 8_000]);
  });

  it('reserves >= 1,500ms for Adaption when glm5.3-flash burns its 4s Phase B cap', async () => {
    let clock = 0;
    const timeouts: number[] = [];
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA: vi.fn(async () => makePhaseAExtraction()),
        callSarvamPhaseB: vi.fn(async (input: SarvamCallInput) => {
          timeouts.push(input.timeoutMs);
          clock += input.timeoutMs;
          throw new LlmProviderError({
            provider: 'sarvam',
            kind: 'timeout',
            retryable: true,
            status: null,
            message: 'timeout',
          });
        }),
        callAdaptionPhaseB: vi.fn(async (input: AdaptionCallInput) => {
          timeouts.push(input.timeoutMs);
          return makePhaseBQuestions();
        }),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.phaseBStatus).toBe('ok');
    expect(timeouts).toEqual([4_000, 2_500, 1_500]);
  });

  it('short-circuits sarvam-105b when glm5.3-flash returns 401/402/403 and jumps straight to Adaption', async () => {
    const callSarvamPhaseA = vi.fn(async () => {
      throw new LlmProviderError({
        provider: 'sarvam',
        kind: 'server_error',
        retryable: false,
        status: 402,
        message: 'Sarvam credits exhausted.',
      });
    });
    const callAdaptionPhaseA = vi.fn(async () => makePhaseAExtraction());
    const callSarvamPhaseB = vi.fn(async () => makePhaseBQuestions());

    const res = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA,
        callAdaptionPhaseA,
        callSarvamPhaseB,
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(res.source).toBe('live');
    expect(callSarvamPhaseA).toHaveBeenCalledTimes(1);
    expect(callAdaptionPhaseA).toHaveBeenCalledTimes(1);
  });

  it('on Prism missed_info >= 0.75: caps at 1 targeted retry, merges ONLY newly verified facts, and attaches warning if still flagged', async () => {
    const brief = 'Need sneaker store website with Razorpay checkout and Instagram link.';
    const callSarvamPhaseA = vi
      .fn()
      .mockResolvedValueOnce(makePhaseAExtraction())
      .mockResolvedValueOnce(
        makePhaseAExtraction({
          spans: [
            {
              id: 'sp-retry',
              quote: 'Instagram link',
              offsetHint: 50,
              kind: 'fact',
              linkedItemIds: ['chk-ig'],
            },
            {
              id: 'sp-fake',
              quote: 'NFT minting',
              offsetHint: 0,
              kind: 'fact',
              linkedItemIds: ['chk-nft'],
            },
          ],
          checklist: [
            {
              id: 'chk-ig',
              label: 'Instagram link',
              category: 'Marketing',
              origin: 'quote',
              spanIds: ['sp-retry'],
              status: 'confirmed',
            },
            {
              id: 'chk-nft',
              label: 'NFT minting',
              category: 'Web3',
              origin: 'quote',
              spanIds: ['sp-fake'],
              status: 'confirmed',
            },
          ],
          fields: [],
          missingItems: [],
        }),
      );
    const evaluatePhaseAPrism = vi
      .fn()
      .mockResolvedValueOnce({
        available: true,
        missedInfoScore: 0.88,
        missedInfoFlagged: true,
        currencyExplicitScore: null,
        currencyExplicit: null,
      })
      .mockResolvedValueOnce({
        available: true,
        missedInfoScore: 0.81,
        missedInfoFlagged: true,
        currencyExplicitScore: null,
        currencyExplicit: null,
      });

    const response = await runAnalyzePipeline(
      { rawText: brief, projectType: 'website', piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => 0,
        callSarvamPhaseA,
        callSarvamPhaseB: vi.fn(async () => makePhaseBQuestions()),
        evaluatePhaseAPrism,
      },
    );

    // Exactly 1 retry (2 Phase A calls total), never infinite loop
    expect(callSarvamPhaseA).toHaveBeenCalledTimes(2);
    expect(response.prismFlags?.retriedForMissedInfo).toBe(true);
    // Attempt-1 verified facts preserved + newly verified Instagram link merged + hallucinated NFT dropped
    expect(response.analysis.fields.some((f) => f.key === 'goal')).toBe(true);
    const labels = response.analysis.checklist.map((c) => c.label);
    expect(labels).toContain('Razorpay checkout integration');
    expect(labels).toContain('Instagram link');
    expect(labels).not.toContain('NFT minting');
    expect(response.sourceWarning).toMatchObject({
      kind: 'missed_info',
      dismissed: false,
    });
  });

  it('skips missed_info retry when < 8s budget remains and attaches sourceWarning', async () => {
    let clock = 0;
    const callSarvamPhaseA = vi.fn(async () => {
      clock = 23_000; // only 7s left of 30s server budget
      return makePhaseAExtraction();
    });
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA,
        callSarvamPhaseB: vi.fn(async () => makePhaseBQuestions()),
        evaluatePhaseAPrism: vi.fn(async () => ({
          available: true,
          missedInfoScore: 0.9,
          missedInfoFlagged: true,
          currencyExplicitScore: null,
          currencyExplicit: null,
        })),
      },
    );

    expect(callSarvamPhaseA).toHaveBeenCalledTimes(1);
    expect(response.prismFlags?.retriedForMissedInfo).toBe(false);
    expect(response.sourceWarning?.kind).toBe('missed_info');
  });

  it('marks budget field (currency TBC) with NO retry when Prism currency_explicit is false', async () => {
    const brief = 'Need website, budget aadha lakh.';
    const callSarvamPhaseA = vi.fn(async () =>
      makePhaseAExtraction({
        spans: [
          {
            id: 'sp-b',
            quote: 'aadha lakh',
            offsetHint: 21,
            kind: 'fact',
            linkedItemIds: ['fld-budget'],
          },
        ],
        fields: [
          {
            id: 'fld-budget',
            key: 'budget',
            label: 'Budget',
            value: '50,000',
            origin: 'quote',
            spanIds: ['sp-b'],
            currencyConfirmed: null,
          },
        ],
        checklist: [],
        missingItems: [],
      }),
    );

    const response = await runAnalyzePipeline(
      { rawText: brief, projectType: 'website', piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA,
        callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
          questions: [
            {
              id: 'q-curr',
              rank: 1,
              prompt: 'Which currency is the 50,000 budget in?',
              kind: 'currency',
              tag: 'Currency',
              linkedGapIds: ['budget'],
              options: [
                {
                  id: 'a',
                  label: 'A',
                  text: 'INR (Indian Rupees)',
                  effects: [{ target: 'budget', action: 'set_currency', value: 'INR' }],
                },
                {
                  id: 'b',
                  label: 'B',
                  text: 'USD (US Dollars)',
                  effects: [{ target: 'budget', action: 'set_currency', value: 'USD' }],
                },
                {
                  id: 'c',
                  label: 'C',
                  text: 'Other currency (specify)',
                  effects: null,
                },
              ],
            },
          ],
        })),
        evaluatePhaseAPrism: vi.fn(async () => ({
          available: true,
          missedInfoScore: 0.1,
          missedInfoFlagged: false,
          currencyExplicitScore: 0.05,
          currencyExplicit: false,
        })),
      },
    );

    expect(callSarvamPhaseA).toHaveBeenCalledTimes(1);
    expect(response.analysis.fields[0].currencyConfirmed).toBe(false);
    expect(response.analysis.fields[0].value).toContain('(currency TBC)');
    expect(response.analysis.questions[0].kind).toBe('currency');
  });

  it('returns partial success when all Phase B providers fail', async () => {
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () => makePhaseAExtraction()),
        callSarvamPhaseB: vi.fn(async () => {
          throw new LlmProviderError({
            provider: 'sarvam',
            kind: 'timeout',
            retryable: true,
            message: 'Sarvam timeout',
          });
        }),
        callAdaptionPhaseB: vi.fn(async () => {
          throw new LlmProviderError({
            provider: 'adaption',
            kind: 'server_error',
            retryable: true,
            status: 503,
            message: 'Adaption error',
          });
        }),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.source).toBe('live');
    expect(response.phaseBStatus).toBe('failed');
    expect(response.analysis.questions).toEqual([]);
    expect(response.analysis.fields).toHaveLength(1);
  });

  it('marks phaseBStatus as failed (not skipped) when gaps exist and remaining server budget is < 3,000ms', async () => {
    let clock = 0;
    const callSarvamPhaseA = vi.fn(async () => {
      clock = 27_500;
      return makePhaseAExtraction();
    });
    const callSarvamPhaseB = vi.fn(async () => makePhaseBQuestions());
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA,
        callSarvamPhaseB,
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.phaseBStatus).toBe('failed');
    expect(callSarvamPhaseB).not.toHaveBeenCalled();
  });

  it('short-circuits sarvam-105b on 401/402/403 in Phase B and jumps straight to Adaption', async () => {
    const callSarvamPhaseB = vi.fn(async () => {
      throw new LlmProviderError({
        provider: 'sarvam',
        kind: 'server_error',
        retryable: false,
        status: 401,
        message: 'Sarvam authentication failed.',
      });
    });
    const callAdaptionPhaseB = vi.fn(async () => makePhaseBQuestions());

    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () => makePhaseAExtraction()),
        callSarvamPhaseB,
        callAdaptionPhaseB,
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.phaseBStatus).toBe('ok');
    expect(callSarvamPhaseB).toHaveBeenCalledTimes(1);
    expect(callAdaptionPhaseB).toHaveBeenCalledTimes(1);
  });

  it('resolves missingItem field-name alias in linkedGapIds instead of dropping valid question', async () => {
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () => makePhaseAExtraction()),
        callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
          questions: [
            {
              ...makePhaseBQuestions().questions[0],
              linkedGapIds: ['budget'], // field name instead of 'miss-budget'
            },
          ],
        })),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.phaseBStatus).toBe('ok');
    expect(response.analysis.questions).toHaveLength(1);
    expect(response.analysis.questions[0].linkedGapIds).toEqual(['miss-budget']);
  });

  it('downgrades unverifiable quotes to unverified and backing items to needs_review', async () => {
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () =>
          makePhaseAExtraction({
            spans: [
              {
                id: 'sp-hallucinated',
                quote: 'Automated AI drone delivery',
                offsetHint: 0,
                kind: 'fact',
                linkedItemIds: ['fld-goal', 'chk-pay'],
              },
            ],
            fields: [
              {
                id: 'fld-goal',
                key: 'goal',
                label: 'Goal',
                value: 'Drone delivery app',
                origin: 'quote',
                spanIds: ['sp-hallucinated'],
                currencyConfirmed: null,
              },
            ],
            checklist: [
              {
                id: 'chk-pay',
                label: 'Drone dispatch',
                category: 'Core',
                origin: 'quote',
                spanIds: ['sp-hallucinated'],
                status: 'confirmed',
              },
            ],
          }),
        ),
        callSarvamPhaseB: vi.fn(async () => makePhaseBQuestions()),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    expect(response.analysis.spans[0].verificationStatus).toBe('unverified');
    expect(response.analysis.fields[0].origin).toBe('needs_review');
    expect(response.analysis.checklist[0].origin).toBe('needs_review');
    expect(response.analysis.checklist[0].status).toBe('needs_review');
  });

  it('throws retryable PipelineError without leaking secret strings on total Phase A failure', async () => {
    const secret = 'sk_sarvam_super_secret_never_leak';
    let caught: unknown;
    try {
      await runAnalyzePipeline(
        { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
        {
          env: makeTestEnv({ sarvamApiKey: secret }),
          callSarvamPhaseA: vi.fn(async () => {
            throw new LlmProviderError({
              provider: 'sarvam',
              kind: 'server_error',
              retryable: true,
              status: 500,
              message: 'Provider error',
            });
          }),
          callAdaptionPhaseA: vi.fn(async () => {
            throw new LlmProviderError({
              provider: 'adaption',
              kind: 'rate_limit',
              retryable: true,
              status: 429,
              message: 'Rate limited',
            });
          }),
        },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PipelineError);
    expect(ApiErrorSchema.safeParse((caught as PipelineError).body).success).toBe(true);
    expect(JSON.stringify((caught as PipelineError).body)).not.toContain(secret);
  });
});

describe('runQuestionsPipeline', () => {
  it('holds off ready state when Prism ready_check returns false', async () => {
    const res = await runQuestionsPipeline(
      {
        projectType: 'website',
        fields: [
          {
            key: 'budget',
            label: 'Budget',
            value: '₹50,000',
            origin: 'user_override',
            currencyConfirmed: true,
          },
        ],
        checklist: [],
        missingItems: [],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: [],
        askedGapIds: [],
      },
      {
        env: makeTestEnv(),
        evaluateReadyCheckPrism: vi.fn(async () => ({
          available: true,
          readyScore: 0.45,
          ready: false,
        })),
      },
    );

    expect(res.loopStatus).toBe('open');
    expect(res.readyNote).toBeTruthy();
  });

  it('declares ready when no blockers remain and Prism ready_check passes or fails safe', async () => {
    const res = await runQuestionsPipeline(
      {
        projectType: 'website',
        fields: [],
        checklist: [],
        missingItems: [
          {
            id: 'miss-info-only',
            field: 'audience',
            label: 'Audience',
            reason: 'Optional context',
            severity: 'info',
          },
        ],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: [],
        askedGapIds: [],
      },
      {
        env: makeTestEnv(),
        evaluateReadyCheckPrism: vi.fn(async () => ({
          available: false,
          readyScore: null,
          ready: null,
        })),
      },
    );

    expect(res.loopStatus).toBe('ready');
    expect(res.questions).toEqual([]);
  });

  it('never re-asks dismissed or settled gaps', async () => {
    const res = await runQuestionsPipeline(
      {
        projectType: 'website',
        fields: [],
        checklist: [],
        missingItems: [
          {
            id: 'miss-budget',
            field: 'budget',
            label: 'Budget',
            reason: 'Missing',
            severity: 'blocker',
          },
        ],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: ['miss-budget'],
        askedGapIds: [],
      },
      {
        env: makeTestEnv(),
        evaluateReadyCheckPrism: vi.fn(async () => ({
          available: true,
          readyScore: 0.92,
          ready: true,
        })),
      },
    );

    expect(res.loopStatus).toBe('ready');
    expect(res.questions).toEqual([]);
  });

  it('re-asks an unsettled missing core field even if it is already in askedGapIds', async () => {
    const callSarvamPhaseB = vi.fn(async (): Promise<PhaseBQuestions> => ({
      questions: [
        {
          id: 'q-budget-range',
          rank: 1,
          prompt: 'Which rough budget range fits this project?',
          kind: 'missing',
          tag: 'Budget',
          linkedGapIds: ['miss-budget'],
          options: [
            {
              id: 'a',
              label: 'A',
              text: 'Under ₹25k',
              effects: [{ target: 'budget', action: 'set_field', value: 'Under ₹25k' }],
            },
            {
              id: 'b',
              label: 'B',
              text: '₹25k–₹75k',
              effects: [{ target: 'budget', action: 'set_field', value: '₹25k–₹75k' }],
            },
            {
              id: 'c',
              label: 'C',
              text: 'Defer / keep TBC for now',
              effects: null,
            },
          ],
        },
      ],
    }));

    const res = await runQuestionsPipeline(
      {
        projectType: 'website',
        fields: [],
        checklist: [],
        missingItems: [
          {
            id: 'miss-budget',
            field: 'budget',
            label: 'Budget',
            reason: 'Deferred in brief ("Budget dekhte hain")',
            severity: 'blocker',
          },
        ],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: [],
        askedGapIds: ['miss-budget'],
        settledGapIds: [],
      },
      {
        env: makeTestEnv(),
        callSarvamPhaseB,
      },
    );

    expect(res.phaseBStatus).toBe('ok');
    expect(res.loopStatus).toBe('open');
    expect(callSarvamPhaseB).toHaveBeenCalledTimes(1);
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0].linkedGapIds).toEqual(['miss-budget']);
    expect(res.questions[0].options[1].effects).toEqual([
      { target: 'budget', action: 'set_field', value: '₹25k–₹75k' },
    ]);
    expect(res.questions[0].options[2].effects).toBeUndefined();
  });

  it('rotates all 3 models with standalone 18s budget and returns failed + retry note if all fail', async () => {
    const order: string[] = [];
    const timeouts: number[] = [];

    const failCall = async (input: { model: string; timeoutMs: number }, prefix: string): Promise<PhaseBQuestions> => {
      order.push(`${prefix}:${input.model}`);
      timeouts.push(input.timeoutMs);
      throw new LlmProviderError({
        provider: prefix === 'adaption' ? 'adaption' : 'sarvam',
        kind: 'timeout',
        retryable: true,
        status: null,
        message: 'timeout',
      });
    };

    const res = await runQuestionsPipeline(
      {
        projectType: 'website',
        fields: [],
        checklist: [],
        missingItems: [
          {
            id: 'miss-budget',
            field: 'budget',
            label: 'Budget',
            reason: 'Missing',
            severity: 'blocker',
          },
        ],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: [],
        askedGapIds: [],
      },
      {
        env: makeTestEnv(),
        now: () => 0,
        callSarvamPhaseB: vi.fn((input) => failCall(input, 'sarvam')),
        callAdaptionPhaseB: vi.fn((input) => failCall(input, 'adaption')),
      },
    );

    expect(order).toEqual([
      'sarvam:glm5.3-flash',
      'sarvam:sarvam-105b',
      'adaption:qwen4-35b-a3b',
    ]);
    expect(timeouts).toEqual([6_000, 6_000, 18_000]);
    expect(res.phaseBStatus).toBe('failed');
    expect(res.loopStatus).toBe('open');
    expect(res.readyNote).toContain('retry');
  });
});
