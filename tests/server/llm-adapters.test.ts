import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PhaseAExtractionSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '@/lib/contracts';
import { getServerEnv, LlmProviderError } from '@/lib/server/env';
import {
  createLinkedController,
  mapHttpStatusError,
  parseStructuredJson,
} from '@/lib/server/llm-shared';

const openAiCreateMock = vi.fn();
const openAiCtorCalls: Array<Record<string, unknown>> = [];

vi.mock('openai', () => {
  class MockAPIError extends Error {
    status: number | undefined;
    constructor(status: number | undefined, message: string) {
      super(message);
      this.name = 'APIError';
      this.status = status;
    }
  }
  class MockAPIConnectionTimeoutError extends MockAPIError {
    constructor(message = 'Request timed out.') {
      super(undefined, message);
      this.name = 'APIConnectionTimeoutError';
    }
  }
  class MockAPIUserAbortError extends MockAPIError {
    constructor(message = 'Request was aborted.') {
      super(undefined, message);
      this.name = 'APIUserAbortError';
    }
  }

  class MockOpenAI {
    static APIError = MockAPIError;
    static APIConnectionTimeoutError = MockAPIConnectionTimeoutError;
    static APIUserAbortError = MockAPIUserAbortError;
    chat = {
      completions: {
        create: openAiCreateMock,
      },
    };
    constructor(config: Record<string, unknown>) {
      openAiCtorCalls.push(config);
    }
  }

  return { default: MockOpenAI };
});

import OpenAI from 'openai';
import {
  callAdaptionPhaseA,
  callAdaptionPhaseB,
} from '@/lib/server/llm-adaption';
import { callSarvamPhaseA, callSarvamPhaseB } from '@/lib/server/llm-sarvam';

const SAMPLE_PHASE_A: PhaseAExtraction = {
  isProjectRequest: true,
  detectedProjectType: 'website',
  spans: [
    {
      id: 'sp-1',
      quote: 'marketing site',
      offsetHint: 0,
      kind: 'fact',
      linkedItemIds: ['f-1'],
    },
  ],
  ambiguousItems: [],
  missingItems: [],
  fields: [
    {
      id: 'f-1',
      key: 'goal',
      label: 'Goal',
      value: 'Marketing site',
      origin: 'quote',
      spanIds: ['sp-1'],
      currencyConfirmed: null,
    },
  ],
  checklist: [],
  conflicts: [],
};

const SAMPLE_PHASE_B: PhaseBQuestions = {
  questions: [
    {
      id: 'q-1',
      rank: 1,
      prompt: 'What is the target budget?',
      kind: 'missing',
      tag: 'Budget',
      linkedGapIds: ['m-1'],
      options: [
        { id: 'a', label: 'A', text: 'Under ₹50k (lean MVP)', effects: null },
        { id: 'b', label: 'B', text: '₹50k+ (full scope)', effects: null },
      ],
    },
  ],
};

function makeOpenAiApiError(status: number, message = 'secret-raw-body') {
  const ErrorCtor = OpenAI.APIError as unknown as new (
    s: number,
    m: string,
  ) => Error;
  return new ErrorCtor(status, message);
}

describe('llm-shared', () => {
  it('maps HTTP statuses consistently without leaking provider internals', () => {
    expect(mapHttpStatusError('adaption', 'Adaption', 429)).toMatchObject({
      provider: 'adaption',
      kind: 'rate_limit',
      retryable: true,
      status: 429,
    });
    expect(mapHttpStatusError('adaption', 'Adaption', 408)).toMatchObject({
      kind: 'timeout',
      retryable: true,
      status: 408,
    });
    expect(mapHttpStatusError('sarvam', 'Sarvam', 504)).toMatchObject({
      provider: 'sarvam',
      kind: 'timeout',
      retryable: true,
      status: 504,
    });
    expect(mapHttpStatusError('sarvam', 'Sarvam', 503)).toMatchObject({
      kind: 'server_error',
      retryable: true,
      status: 503,
    });
    expect(mapHttpStatusError('adaption', 'Adaption', 402)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 402,
      message: 'Adaption credits exhausted.',
    });
    expect(mapHttpStatusError('adaption', 'Adaption', 401)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 401,
    });
    expect(mapHttpStatusError('sarvam', 'Sarvam', 403)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 403,
    });
    expect(mapHttpStatusError('sarvam', 'Sarvam', 400)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 400,
    });
    expect(mapHttpStatusError('sarvam', 'Sarvam', null)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: null,
    });
  });

  it('parseStructuredJson rejects empty, invalid JSON, and schema mismatch', () => {
    expect(() =>
      parseStructuredJson('sarvam', 'Sarvam', '   ', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(() =>
      parseStructuredJson('sarvam', 'Sarvam', '{bad', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(() =>
      parseStructuredJson('sarvam', 'Sarvam', '{"wrong":true}', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(
      parseStructuredJson(
        'sarvam',
        'Sarvam',
        JSON.stringify(SAMPLE_PHASE_A),
        PhaseAExtractionSchema,
      ),
    ).toEqual(SAMPLE_PHASE_A);
  });

  it('createLinkedController handles already-aborted external signals and timeouts', async () => {
    const pre = new AbortController();
    pre.abort();
    const linkedPre = createLinkedController(5_000, pre.signal);
    expect(linkedPre.controller.signal.aborted).toBe(true);
    expect(linkedPre.didTimeout()).toBe(false);
    linkedPre.cleanup();

    const linkedTimeout = createLinkedController(5);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(linkedTimeout.controller.signal.aborted).toBe(true);
    expect(linkedTimeout.didTimeout()).toBe(true);
    linkedTimeout.cleanup();
  });
});

describe('llm-sarvam', () => {
  beforeEach(() => {
    openAiCreateMock.mockReset();
    openAiCtorCalls.length = 0;
  });

  it('throws missing_key when apiKey is blank', async () => {
    await expect(
      callSarvamPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'sarvam-105b',
        timeoutMs: 5_000,
        apiKey: '   ',
      }),
    ).rejects.toMatchObject({
      provider: 'sarvam',
      kind: 'missing_key',
      retryable: false,
    });
    expect(openAiCreateMock).not.toHaveBeenCalled();
  });

  it('uses reasoning_effort none for sarvam-105b and low with higher max_tokens for glm5.3-flash', async () => {
    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_A) } },
      ],
    });
    const res = await callSarvamPhaseA({
      systemPrompt: 'sys',
      userMessage: 'usr',
      model: 'sarvam-105b',
      timeoutMs: 5_000,
      apiKey: 'test-key',
    });
    expect(res).toEqual(SAMPLE_PHASE_A);
    expect(openAiCtorCalls[0]).toMatchObject({
      baseURL: 'https://api.sarvam.ai/v2',
      maxRetries: 0,
    });
    expect(openAiCreateMock.mock.calls[0]?.[0]).toMatchObject({
      model: 'sarvam-105b',
      reasoning_effort: 'none',
      temperature: 0,
      max_tokens: 2800,
    });
    expect(openAiCreateMock.mock.calls[0]?.[0].response_format.json_schema.strict).toBe(true);
    expect(
      openAiCreateMock.mock.calls[0]?.[0].response_format.json_schema.schema,
    ).not.toHaveProperty('$schema');

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_A) } },
      ],
    });
    await callSarvamPhaseA({
      systemPrompt: 'sys',
      userMessage: 'usr',
      model: 'glm5.3-flash',
      timeoutMs: 4_000,
      apiKey: 'test-key',
    });
    expect(openAiCreateMock.mock.calls[1]?.[0]).toMatchObject({
      model: 'glm5.3-flash',
      reasoning_effort: 'low',
      temperature: 0,
      max_tokens: 6000,
    });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_B) } },
      ],
    });
    const resB = await callSarvamPhaseB({
      systemPrompt: 'sys',
      userMessage: 'gaps',
      model: 'sarvam-105b',
      timeoutMs: 3_500,
      apiKey: 'test-key',
    });
    expect(resB).toEqual(SAMPLE_PHASE_B);
    expect(openAiCreateMock.mock.calls[2]?.[0]).toMatchObject({
      model: 'sarvam-105b',
      reasoning_effort: 'none',
      max_tokens: 1800,
    });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_B) } },
      ],
    });
    await callSarvamPhaseB({
      systemPrompt: 'sys',
      userMessage: 'gaps',
      model: 'glm5.3-flash',
      timeoutMs: 3_500,
      apiKey: 'test-key',
    });
    expect(openAiCreateMock.mock.calls[3]?.[0]).toMatchObject({
      model: 'glm5.3-flash',
      reasoning_effort: 'low',
      max_tokens: 3000,
    });
  });

  it('maps HTTP errors without leaking raw body text', async () => {
    openAiCreateMock.mockRejectedValueOnce(
      makeOpenAiApiError(402, 'leaked-secret-key'),
    );
    await expect(
      callSarvamPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'sarvam-105b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      if (!(err instanceof LlmProviderError)) return false;
      expect(err.provider).toBe('sarvam');
      expect(err.kind).toBe('server_error');
      expect(err.retryable).toBe(false);
      expect(err.status).toBe(402);
      expect(err.message).not.toContain('leaked-secret-key');
      return true;
    });
  });
});

describe('llm-adaption', () => {
  beforeEach(() => {
    openAiCreateMock.mockReset();
    openAiCtorCalls.length = 0;
  });

  it('throws missing_key when apiKey is blank', async () => {
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: '   ',
      }),
    ).rejects.toMatchObject({
      provider: 'adaption',
      kind: 'missing_key',
      retryable: false,
    });
    expect(openAiCreateMock).not.toHaveBeenCalled();
  });

  it('sends reasoning_effort: none, max_tokens, strict schema without $schema, and zero retries', async () => {
    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_A) } },
      ],
    });
    const res = await callAdaptionPhaseA({
      systemPrompt: 'sys',
      userMessage: 'usr',
      model: 'qwen4-35b-a3b',
      timeoutMs: 5_000,
      apiKey: 'test-key',
    });
    expect(res).toEqual(SAMPLE_PHASE_A);
    expect(openAiCtorCalls[0]).toMatchObject({
      baseURL: 'https://api.prod.adaptionlabs.ai/api/v1',
      maxRetries: 0,
    });
    const req = openAiCreateMock.mock.calls[0]?.[0];
    expect(req.reasoning_effort).toBe('none');
    expect(req.temperature).toBe(0);
    expect(req.max_tokens).toBe(4000);
    expect(req.response_format.json_schema.strict).toBe(true);
    expect(req.response_format.json_schema.schema).not.toHaveProperty('$schema');

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_B) } },
      ],
    });
    const resB = await callAdaptionPhaseB({
      systemPrompt: 'sys',
      userMessage: 'gaps',
      model: 'qwen4-35b-a3b',
      timeoutMs: 4_000,
      apiKey: 'test-key',
    });
    expect(resB).toEqual(SAMPLE_PHASE_B);
    expect(openAiCreateMock.mock.calls[1]?.[0].max_tokens).toBe(1800);
    expect(openAiCreateMock.mock.calls[1]?.[0].reasoning_effort).toBe('none');
    expect(openAiCreateMock.mock.calls[1]?.[0].temperature).toBe(0);
  });

  it.each([
    [402, 'server_error', false, 'credits exhausted'],
    [401, 'server_error', false, 'authentication failed'],
    [408, 'timeout', true, 'timed out'],
    [429, 'rate_limit', true, 'rate limit'],
    [504, 'timeout', true, 'timed out'],
    [503, 'server_error', true, 'HTTP 503'],
  ] as const)(
    'maps HTTP %i to kind=%s retryable=%s without leaking raw error text',
    async (status, expectedKind, expectedRetryable, msgFragment) => {
      openAiCreateMock.mockRejectedValueOnce(
        makeOpenAiApiError(status, 'leaked-secret-key'),
      );
      await expect(
        callAdaptionPhaseA({
          systemPrompt: 'sys',
          userMessage: 'usr',
          model: 'qwen4-35b-a3b',
          timeoutMs: 5_000,
          apiKey: 'test-key',
        }),
      ).rejects.toSatisfy((err: unknown) => {
        if (!(err instanceof LlmProviderError)) return false;
        expect(err.provider).toBe('adaption');
        expect(err.kind).toBe(expectedKind);
        expect(err.retryable).toBe(expectedRetryable);
        expect(err.message).toContain(msgFragment);
        expect(err.message).not.toContain('leaked-secret-key');
        return true;
      });
    },
  );

  it('maps SDK timeout, refusal, length truncation, invalid JSON, and schema mismatch', async () => {
    const TimeoutErr = OpenAI.APIConnectionTimeoutError as unknown as new () => Error;
    openAiCreateMock.mockRejectedValueOnce(new TimeoutErr());
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'adaption', kind: 'timeout', retryable: true });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { refusal: 'Cannot comply', content: null } }],
    });
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'adaption', kind: 'bad_output', retryable: true });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [{ finish_reason: 'length', message: { content: '{"isProject' } }],
    });
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'adaption', kind: 'bad_output', retryable: true });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: 'not-json' } }],
    });
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'adaption', kind: 'bad_output', retryable: true });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: '{"bad":1}' } }],
    });
    await expect(
      callAdaptionPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'qwen4-35b-a3b',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'adaption', kind: 'bad_output', retryable: true });
  });
});

describe('getServerEnv', () => {
  const ORIGINAL_ENV = { ...process.env };
  const KEYS = [
    'SARVAM_API_KEY',
    'ADAPTION_API_KEY',
    'SARVAM_PRIMARY_MODEL',
    'SARVAM_FALLBACK_MODEL',
    'SARVAM_PRISM_MODEL',
    'ADAPTION_MODEL',
  ] as const;

  beforeEach(() => {
    for (const key of KEYS) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (ORIGINAL_ENV[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = ORIGINAL_ENV[key];
      }
    }
  });

  it('returns canonical defaults when env vars are missing or blank', () => {
    process.env.SARVAM_API_KEY = '   ';
    const env = getServerEnv();
    expect(env.sarvamApiKey).toBeNull();
    expect(env.adaptionApiKey).toBeNull();
    expect(env.sarvamPrimaryModel).toBe('glm5.3-flash');
    expect(env.sarvamFallbackModel).toBe('sarvam-105b');
    expect(env.sarvamPrismModel).toBe('sarvam-prism');
    expect(env.adaptionModel).toBe('qwen4-35b-a3b');
  });
});
