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
  deduplicateFieldsByKey,
  mergeVerifiedAdditions,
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
    expect(phaseBTimeouts).toEqual([9_000, 6_000, 18_000]);
  });

  it('allocates up to 18s dynamically when extraction finishes early and reserves overhead for Adaption', async () => {
    let clock = 0;
    const timeouts: number[] = [];
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA: vi.fn(async () => {
          clock = 5_000; // extraction finished early, 25s server time left
          return makePhaseAExtraction();
        }),
        callSarvamPhaseB: vi.fn(async (input: SarvamCallInput) => {
          timeouts.push(input.timeoutMs);
          clock += input.timeoutMs + 250; // realistic abort/processing overhead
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
    expect(timeouts).toEqual([9_000, 6_000, 2_500]);
  });

  it('reserves >= 1,500ms plus overhead for Adaption when only 8s remain after slow extraction', async () => {
    let clock = 0;
    const timeouts: number[] = [];
    const response = await runAnalyzePipeline(
      { rawText: SAMPLE_BRIEF, projectType: null, piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA: vi.fn(async () => {
          clock = 22_000; // slow extraction leaves only 8s of 30s server budget
          return makePhaseAExtraction();
        }),
        callSarvamPhaseB: vi.fn(async (input: SarvamCallInput) => {
          timeouts.push(input.timeoutMs);
          clock += input.timeoutMs + 250;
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
    expect(timeouts).toEqual([4_500, 1_500, 1_500]);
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
    expect(timeouts).toEqual([9_000, 6_000, 18_000]);
    expect(res.phaseBStatus).toBe('failed');
    expect(res.loopStatus).toBe('open');
    expect(res.readyNote).toContain('retry');
  });

  it('logs elapsedMs on candidate_failed and distinguishes empty_response vs all_rejected with inline drop counts', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const secretText = 'CONFIDENTIAL_CLIENT_SCOPE_SENTINEL';
    let clock = 0;
    let callIdx = 0;

    try {
      const res = await runAnalyzePipeline(
        { rawText: `${SAMPLE_BRIEF} ${secretText}`, projectType: null, piiCount: 0 },
        {
          env: makeTestEnv(),
          now: () => clock,
          callSarvamPhaseA: vi.fn(async () => makePhaseAExtraction()),
          callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => {
            callIdx += 1;
            clock += 320;
            if (callIdx === 1) {
              return { questions: [] }; // empty_response
            }
            return {
              questions: [
                {
                  ...makePhaseBQuestions().questions[0],
                  linkedGapIds: ['nonexistent-gap-id'],
                },
              ],
            }; // all_rejected
          }),
          callAdaptionPhaseB: vi.fn(async () => {
            clock += 410;
            throw new LlmProviderError({
              provider: 'adaption',
              kind: 'timeout',
              retryable: true,
              status: null,
              message: 'Adaption timed out',
            });
          }),
          evaluatePhaseAPrism: vi.fn(neutralPrism),
        },
      );

      expect(res.phaseBStatus).toBe('failed');
      const calls = warnSpy.mock.calls.filter(([msg]) =>
        String(msg).includes('[BriefReady PhaseB]'),
      );
      expect(JSON.stringify(calls)).not.toContain(secretText);

      const emptyCall = calls.find(([msg, meta]) =>
        String(msg).includes('empty_after_normalize') &&
        (meta as Record<string, unknown>).outcome === 'empty_response',
      );
      const rejectedCall = calls.find(([msg, meta]) =>
        String(msg).includes('empty_after_normalize') &&
        (meta as Record<string, unknown>).outcome === 'all_rejected',
      );
      const failedCall = calls.find(([msg]) =>
        String(msg).includes('candidate_failed'),
      );

      expect(emptyCall?.[1]).toMatchObject({
        candidate: 'sarvam-primary',
        rawCount: 0,
        elapsedMs: 320,
      });
      expect(rejectedCall?.[1]).toMatchObject({
        candidate: 'sarvam-fallback',
        rawCount: 1,
        droppedNoGapLink: 1,
        elapsedMs: 320,
      });
      expect(failedCall?.[1]).toMatchObject({
        candidate: 'adaption',
        kind: 'timeout',
        elapsedMs: 410,
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('accepts conflict-only Phase A extraction and still runs Prism recheck when >= 9.5s remain', async () => {
    const brief = 'Build a full Swiggy clone for ₹15,000 fixed.';
    let clock = 0;
    const evaluatePhaseAPrism = vi
      .fn()
      .mockResolvedValueOnce({
        available: true,
        missedInfoScore: 0.9,
        missedInfoFlagged: true,
        currencyExplicitScore: null,
        currencyExplicit: null,
      })
      .mockResolvedValueOnce({
        available: true,
        missedInfoScore: 0.2,
        missedInfoFlagged: false,
        currencyExplicitScore: null,
        currencyExplicit: null,
      });

    const callSarvamPhaseA = vi
      .fn()
      .mockImplementationOnce(async () => {
        clock = 18_000; // 12s remain (< 18s Phase B cap, >= 8s recheck reserve)
        return makePhaseAExtraction({
          spans: [],
          fields: [],
          checklist: [],
          missingItems: [],
          ambiguousItems: [],
          conflicts: [
            {
              id: 'cf-only',
              type: 'budget_vs_scope',
              title: 'Budget vs Scope',
              summary: '₹15,000 is too low for a Swiggy clone.',
              rawClaims: [{ claim: 'Swiggy clone', spanId: null }],
              severity: 'blocker',
            },
          ],
        });
      })
      .mockResolvedValueOnce(
        makePhaseAExtraction({
          spans: [
            {
              id: 'sp-retry',
              quote: 'Swiggy clone',
              offsetHint: 13,
              kind: 'fact',
              linkedItemIds: ['f-goal'],
            },
          ],
          fields: [
            {
              id: 'f-goal',
              key: 'goal',
              label: 'Goal',
              value: 'Swiggy clone',
              origin: 'quote',
              spanIds: ['sp-retry'],
              currencyConfirmed: null,
            },
          ],
          checklist: [],
          missingItems: [],
          ambiguousItems: [],
          conflicts: [],
        }),
      );

    const res = await runAnalyzePipeline(
      { rawText: brief, projectType: 'mobile_app', piiCount: 0 },
      {
        env: makeTestEnv(),
        now: () => clock,
        callSarvamPhaseA,
        callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
          questions: [
            {
              ...makePhaseBQuestions().questions[0],
              kind: 'clash',
              tag: 'Scope-Clash',
              linkedGapIds: ['cf-only'],
            },
          ],
        })),
        evaluatePhaseAPrism,
      },
    );

    expect(callSarvamPhaseA).toHaveBeenCalledTimes(2);
    expect(evaluatePhaseAPrism).toHaveBeenCalledTimes(2);
    expect(res.phaseBStatus).toBe('ok');
    expect(res.analysis.conflicts.some((c) => c.id === 'cf-only')).toBe(true);
  });

  it('aliases conflict.type only when unambiguous and covers all 4 deterministic clash rules', async () => {
    // 1. Unambiguous single budget_vs_scope conflict: type alias resolves to actual rule ID.
    const singleClashRes = await runAnalyzePipeline(
      {
        rawText: 'Build a full Swiggy clone for ₹15,000 fixed.',
        projectType: 'mobile_app',
        piiCount: 0,
      },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () =>
          makePhaseAExtraction({
            spans: [],
            fields: [
              {
                id: 'f-goal-1',
                key: 'goal',
                label: 'Goal',
                value: 'Swiggy clone',
                origin: 'ai_suggestion',
                spanIds: [],
                currencyConfirmed: null,
              },
            ],
            checklist: [],
            missingItems: [],
            ambiguousItems: [],
            conflicts: [],
          }),
        ),
        callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
          questions: [
            {
              ...makePhaseBQuestions().questions[0],
              kind: 'clash',
              tag: 'Scope-Clash',
              linkedGapIds: ['budget_vs_scope'],
            },
          ],
        })),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );
    expect(singleClashRes.phaseBStatus).toBe('ok');
    expect(singleClashRes.analysis.questions[0].linkedGapIds).toEqual([
      'rule-cf-budget-scope',
    ]);

    // 2. All 4 deterministic rules (Rule 1, 2, 3, 4) detected; ambiguous budget_vs_scope type is NOT aliased.
    const allFourBrief =
      'Build a full Swiggy clone mobile app with backend, Figma only with no coding, live by this Friday. Budget is ₹15,000 fixed (earlier ₹2,00,000).';
    const allFourRes = await runAnalyzePipeline(
      { rawText: allFourBrief, projectType: 'mobile_app', piiCount: 0 },
      {
        env: makeTestEnv(),
        callSarvamPhaseA: vi.fn(async () =>
          makePhaseAExtraction({
            spans: [],
            fields: [
              {
                id: 'f-goal-4',
                key: 'goal',
                label: 'Goal',
                value: 'Swiggy clone',
                origin: 'ai_suggestion',
                spanIds: [],
                currencyConfirmed: null,
              },
            ],
            checklist: [],
            missingItems: [],
            ambiguousItems: [],
            conflicts: [],
          }),
        ),
        callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
          questions: [
            {
              ...makePhaseBQuestions().questions[0],
              id: 'q-ambig-type',
              kind: 'clash',
              tag: 'Scope-Clash',
              linkedGapIds: ['budget_vs_scope'], // ambiguous (Rule 1 + Rule 4) -> dropped
            },
            {
              ...makePhaseBQuestions().questions[0],
              id: 'q-timeline',
              rank: 2,
              kind: 'clash',
              tag: 'Scope-Clash',
              linkedGapIds: ['timeline_vs_scope'], // unambiguous -> aliased
            },
            {
              ...makePhaseBQuestions().questions[0],
              id: 'q-platform',
              rank: 3,
              kind: 'clash',
              tag: 'Scope-Clash',
              linkedGapIds: ['platform_vs_constraint'], // unambiguous -> aliased
            },
          ],
        })),
        evaluatePhaseAPrism: vi.fn(neutralPrism),
      },
    );

    const conflictIds = allFourRes.analysis.conflicts.map((c) => c.id);
    expect(conflictIds).toContain('rule-cf-budget-scope');
    expect(conflictIds).toContain('rule-cf-timeline-scope');
    expect(conflictIds).toContain('rule-cf-platform-constraint');
    expect(conflictIds).toContain('rule-cf-budget-internal');
    expect(allFourRes.analysis.questions.map((q) => q.linkedGapIds)).toEqual([
      ['rule-cf-timeline-scope'],
      ['rule-cf-platform-constraint'],
    ]);
  });

  it('mergeVerifiedAdditions deduplicates retry conflicts by claims instead of title', () => {
    const merged = mergeVerifiedAdditions(
      {
        spans: [],
        fields: [],
        checklist: [],
        ambiguousItems: [],
        conflicts: [
          {
            id: 'cf-1',
            type: 'budget_vs_scope',
            title: 'Budget vs. Scope Clash',
            summary: '₹15,000 fixed is low.',
            rawClaims: [
              { claim: 'Swiggy clone', spanId: null },
              { claim: '₹15,000 fixed', spanId: null },
            ],
            severity: 'blocker',
          },
        ],
      },
      {
        spans: [],
        fields: [],
        checklist: [],
        ambiguousItems: [],
        conflicts: [
          {
            id: 'cf-dup',
            type: 'budget_vs_scope',
            title: 'Renamed duplicate',
            summary: 'Same ₹15,000 fixed clash.',
            rawClaims: [
              { claim: 'Swiggy clone', spanId: null },
              { claim: '₹15,000', spanId: null },
            ],
            severity: 'blocker',
          },
          {
            id: 'cf-distinct',
            type: 'budget_vs_scope',
            title: 'Budget vs. Scope Clash',
            summary: 'Different conflicting figures.',
            rawClaims: [
              { claim: '₹5,000', spanId: null },
              { claim: '₹2,00,000', spanId: null },
            ],
            severity: 'blocker',
          },
        ],
      },
    );

    expect(merged.conflicts.map((c) => c.id)).toEqual(['cf-1', 'cf-distinct']);
    expect(merged.addedCount).toBe(1);
  });

  it('deduplicateFieldsByKey collapses duplicate budget rows and preserves conflicting claims', () => {
    const usedIds = new Set<string>();
    const res = deduplicateFieldsByKey(
      [
        {
          id: 'f-bud-1',
          key: 'budget',
          label: 'Budget',
          value: '15,000+',
          origin: 'quote',
          spanIds: ['sp-1'],
          currencyConfirmed: false,
        },
        {
          id: 'f-bud-2',
          key: 'budget',
          label: 'Budget',
          value: '8,000 flat max',
          origin: 'quote',
          spanIds: ['sp-2'],
          currencyConfirmed: true,
        },
      ],
      [
        { id: 'sp-1', quote: 'budget 15000+', offsetHint: 0, kind: 'fact', linkedItemIds: ['f-bud-1'] },
        { id: 'sp-2', quote: '8000 flat max', offsetHint: 20, kind: 'fact', linkedItemIds: ['f-bud-2'] },
      ],
      [],
      usedIds,
    );

    expect(res.fields).toHaveLength(1);
    expect(res.fields[0].origin).toBe('needs_review');
    expect(res.fields[0].currencyConfirmed).toBe(false);
    expect(res.fields[0].spanIds).toEqual(['sp-1', 'sp-2']);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].type).toBe('budget_vs_scope');
    expect(res.conflicts[0].rawClaims.map((c) => c.claim)).toEqual([
      'budget 15000+',
      '8000 flat max',
    ]);
  });

  it('deduplicateFieldsByKey prefers total budget over deposit and combines phased timeline milestones', () => {
    const res = deduplicateFieldsByKey(
      [
        {
          id: 'f-bud-dep',
          key: 'budget',
          label: 'Budget',
          value: '₹10,000',
          origin: 'quote',
          spanIds: ['sp-dep'],
          currencyConfirmed: true,
        },
        {
          id: 'f-bud-tot',
          key: 'budget',
          label: 'Budget',
          value: '₹4L–₹6L',
          origin: 'quote',
          spanIds: ['sp-tot'],
          currencyConfirmed: true,
        },
        {
          id: 'f-time-proto',
          key: 'timeline',
          label: 'Prototype deadline',
          value: 'Next Friday',
          origin: 'quote',
          spanIds: ['sp-proto'],
          currencyConfirmed: null,
        },
        {
          id: 'f-time-prod',
          key: 'timeline',
          label: 'Full launch',
          value: '4 months',
          origin: 'quote',
          spanIds: ['sp-prod'],
          currencyConfirmed: null,
        },
      ],
      [
        { id: 'sp-dep', quote: 'Deposit is ₹10,000 to kick off', offsetHint: 0, kind: 'fact', linkedItemIds: ['f-bud-dep'] },
        { id: 'sp-tot', quote: 'total budget is ₹4L–₹6L', offsetHint: 30, kind: 'fact', linkedItemIds: ['f-bud-tot'] },
        { id: 'sp-proto', quote: 'clickable Figma prototype by next Friday', offsetHint: 60, kind: 'fact', linkedItemIds: ['f-time-proto'] },
        { id: 'sp-prod', quote: 'full production launch in 4 months', offsetHint: 110, kind: 'fact', linkedItemIds: ['f-time-prod'] },
      ],
      [],
      new Set<string>(),
    );

    expect(res.conflicts).toHaveLength(0);
    const budget = res.fields.find((f) => f.key === 'budget');
    const timeline = res.fields.find((f) => f.key === 'timeline');
    expect(budget?.value).toBe('₹4L–₹6L');
    expect(budget?.origin).toBe('quote');
    expect(budget?.spanIds).toEqual(['sp-dep', 'sp-tot']);
    expect(timeline?.value).toBe('Next Friday; 4 months');
    expect(timeline?.origin).toBe('quote');
    expect(timeline?.spanIds).toEqual(['sp-proto', 'sp-prod']);
  });

  it('rejects clash questions linked to bare field keys like budget instead of an active conflict ID', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const res = await runAnalyzePipeline(
        {
          rawText: 'Build a full Swiggy clone for ₹15,000 fixed.',
          projectType: 'mobile_app',
          piiCount: 0,
        },
        {
          env: makeTestEnv(),
          callSarvamPhaseA: vi.fn(async () =>
            makePhaseAExtraction({
              spans: [],
              fields: [
                {
                  id: 'f-budget',
                  key: 'budget',
                  label: 'Budget',
                  value: '₹15,000 fixed',
                  origin: 'ai_suggestion',
                  spanIds: [],
                  currencyConfirmed: true,
                },
              ],
              checklist: [],
              missingItems: [],
              ambiguousItems: [],
              conflicts: [],
            }),
          ),
          callSarvamPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
            questions: [
              {
                ...makePhaseBQuestions().questions[0],
                id: 'q-bad-clash',
                kind: 'clash',
                tag: 'Scope-Clash',
                linkedGapIds: ['budget'], // bare field key -> must be rejected
              },
            ],
          })),
          callAdaptionPhaseB: vi.fn(async (): Promise<PhaseBQuestions> => ({
            questions: [
              {
                ...makePhaseBQuestions().questions[0],
                id: 'q-good-clash',
                kind: 'clash',
                tag: 'Scope-Clash',
                linkedGapIds: ['rule-cf-budget-scope'],
              },
            ],
          })),
          evaluatePhaseAPrism: vi.fn(neutralPrism),
        },
      );

      expect(res.phaseBStatus).toBe('ok');
      expect(res.analysis.questions).toHaveLength(1);
      expect(res.analysis.questions[0].id).toBe('q-good-clash');
      expect(res.analysis.questions[0].linkedGapIds).toEqual([
        'rule-cf-budget-scope',
      ]);

      const rejectedLog = warnSpy.mock.calls.find(
        ([msg, meta]) =>
          String(msg).includes('empty_after_normalize') &&
          (meta as Record<string, unknown>).outcome === 'all_rejected',
      );
      expect(rejectedLog?.[1]).toMatchObject({
        droppedNoGapLink: 1,
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('asks for revised budget ceiling instead of marking ready when only open-ended ₹15,000+ budget remains', async () => {
    const callSarvamPhaseB = vi.fn(async (input: { userMessage: string }): Promise<PhaseBQuestions> => {
      expect(input.userMessage).toContain('missing-budget-ceiling');
      return {
        questions: [
          {
            id: 'q-ceiling',
            rank: 1,
            prompt: 'What is your revised upper budget ceiling for the full multi-app build?',
            kind: 'missing',
            tag: 'Budget',
            linkedGapIds: ['missing-budget-ceiling'],
            options: [
              {
                id: 'opt-a',
                label: 'A',
                text: '₹50,000–₹1,00,000',
                effects: [
                  { target: 'budget', action: 'set_field', value: '₹50,000–₹1,00,000' },
                ],
              },
              {
                id: 'opt-b',
                label: 'B',
                text: '₹1,00,000–₹2,50,000',
                effects: [
                  { target: 'budget', action: 'set_field', value: '₹1,00,000–₹2,50,000' },
                ],
              },
              {
                id: 'opt-c',
                label: 'C',
                text: 'Keep flexible / confirm ceiling later',
                effects: null,
              },
            ],
          },
        ],
      };
    });

    const openRes = await runQuestionsPipeline(
      {
        projectType: 'mobile_app',
        fields: [
          {
            key: 'budget',
            label: 'Budget',
            value: '₹15,000+',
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
        settledGapIds: ['cf-budget-scope'],
      },
      {
        env: makeTestEnv(),
        callSarvamPhaseB,
        evaluateReadyCheckPrism: vi.fn(async () => ({
          available: false,
          ready: null,
          readyScore: null,
        })),
      },
    );

    expect(callSarvamPhaseB).toHaveBeenCalledTimes(1);
    expect(openRes.loopStatus).toBe('open');
    expect(openRes.questions).toHaveLength(1);
    expect(openRes.questions[0].linkedGapIds).toEqual(['missing-budget-ceiling']);

    // Once ceiling is dismissed or bounded, Ready Check proceeds normally.
    const readyRes = await runQuestionsPipeline(
      {
        projectType: 'mobile_app',
        fields: [
          {
            key: 'budget',
            label: 'Budget',
            value: '₹15,000+',
            origin: 'user_override',
            currencyConfirmed: true,
          },
        ],
        checklist: [],
        missingItems: [],
        ambiguousItems: [],
        conflicts: [],
        dismissedGapIds: ['missing-budget-ceiling'],
        askedGapIds: [],
        settledGapIds: ['cf-budget-scope'],
      },
      {
        env: makeTestEnv(),
        callSarvamPhaseB,
        evaluateReadyCheckPrism: vi.fn(async () => ({
          available: true,
          ready: true,
          readyScore: 0.95,
        })),
      },
    );
    expect(readyRes.loopStatus).toBe('ready');
    expect(readyRes.phaseBStatus).toBe('skipped');
  });
});
