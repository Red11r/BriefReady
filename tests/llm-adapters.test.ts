import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BRIEF_CHARS, OVERFLOW_CHARS_DEFAULT } from '@/lib/constants';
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
const geminiGenerateMock = vi.fn();
const geminiCtorCalls: Array<Record<string, unknown>> = [];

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

vi.mock('@google/genai', () => {
  class MockApiError extends Error {
    status: number;
    constructor(options: { status: number; message: string }) {
      super(options.message);
      this.name = 'ApiError';
      this.status = options.status;
    }
  }
  const FinishReason = {
    STOP: 'STOP',
    MAX_TOKENS: 'MAX_TOKENS',
    SAFETY: 'SAFETY',
    RECITATION: 'RECITATION',
    BLOCKLIST: 'BLOCKLIST',
  };
  const ThinkingLevel = {
    MINIMAL: 'MINIMAL',
  };
  class MockGoogleGenAI {
    models = {
      generateContent: geminiGenerateMock,
    };
    constructor(config: Record<string, unknown>) {
      geminiCtorCalls.push(config);
    }
  }
  return {
    ApiError: MockApiError,
    FinishReason,
    ThinkingLevel,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import { ApiError as GeminiApiError, FinishReason, ThinkingLevel } from '@google/genai';
import OpenAI from 'openai';
import {
  callAdaptionPhaseA,
  callAdaptionPhaseB,
} from '@/lib/server/llm-adaption';
import { callGeminiPhaseA, callGeminiPhaseB } from '@/lib/server/llm-gemini';
import { callGroqPhaseA, callGroqPhaseB } from '@/lib/server/llm-groq';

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
      whyItMatters: 'Shapes scope.',
      linkedGapIds: ['m-1'],
      options: [
        { id: 'a', label: 'A', text: 'Under ₹50k', impact: 'Lean' },
        { id: 'b', label: 'B', text: '₹50k+', impact: 'Full' },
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

function makeGeminiApiError(status: number, message = 'secret-raw-body') {
  const ErrorCtor = GeminiApiError as unknown as new (o: {
    status: number;
    message: string;
  }) => Error;
  return new ErrorCtor({ status, message });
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
    expect(mapHttpStatusError('gemini', 'Gemini', 504)).toMatchObject({
      kind: 'timeout',
      retryable: true,
      status: 504,
    });
    expect(mapHttpStatusError('groq', 'Groq', 503)).toMatchObject({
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
    expect(mapHttpStatusError('groq', 'Groq', 403)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 403,
    });
    expect(mapHttpStatusError('groq', 'Groq', 400)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: 400,
    });
    expect(mapHttpStatusError('groq', 'Groq', null)).toMatchObject({
      kind: 'server_error',
      retryable: false,
      status: null,
    });
  });

  it('parseStructuredJson rejects empty, invalid JSON, and schema mismatch', () => {
    expect(() =>
      parseStructuredJson('groq', 'Groq', '   ', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(() =>
      parseStructuredJson('groq', 'Groq', '{bad', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(() =>
      parseStructuredJson('groq', 'Groq', '{"wrong":true}', PhaseAExtractionSchema),
    ).toThrow(LlmProviderError);
    expect(
      parseStructuredJson(
        'groq',
        'Groq',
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

describe('llm-groq', () => {
  beforeEach(() => {
    openAiCreateMock.mockReset();
    openAiCtorCalls.length = 0;
  });

  it('forces reasoning_effort low for gpt-oss even if caller passes none, and uses none + token cap for qwen', async () => {
    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_A) } },
      ],
    });
    await callGroqPhaseA({
      systemPrompt: 'sys',
      userMessage: 'usr',
      model: 'openai/gpt-oss-120b',
      reasoningEffort: 'none',
      timeoutMs: 5_000,
      apiKey: 'test-key',
    });
    expect(openAiCreateMock.mock.calls[0]?.[0].reasoning_effort).toBe('low');
    expect(openAiCreateMock.mock.calls[0]?.[0].max_completion_tokens).toBeUndefined();

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_A) } },
      ],
    });
    await callGroqPhaseA({
      systemPrompt: 'sys',
      userMessage: 'usr',
      model: 'qwen/qwen3.8-27b',
      reasoningEffort: 'low',
      timeoutMs: 5_000,
      apiKey: 'test-key',
    });
    expect(openAiCreateMock.mock.calls[1]?.[0].reasoning_effort).toBe('none');
    expect(openAiCreateMock.mock.calls[1]?.[0].max_completion_tokens).toBe(1200);
  });

  it('configures Phase B token caps for qwen vs gpt-oss and maps missing key & truncation', async () => {
    await expect(
      callGroqPhaseB({
        systemPrompt: 'sys',
        userMessage: 'gaps',
        model: 'qwen/qwen3.8-27b',
        timeoutMs: 4_000,
        apiKey: '',
      }),
    ).rejects.toMatchObject({ provider: 'groq', kind: 'missing_key', retryable: false });

    openAiCreateMock.mockResolvedValueOnce({
      choices: [
        { finish_reason: 'stop', message: { content: JSON.stringify(SAMPLE_PHASE_B) } },
      ],
    });
    await callGroqPhaseB({
      systemPrompt: 'sys',
      userMessage: 'gaps',
      model: 'openai/gpt-oss-20b',
      timeoutMs: 4_000,
      apiKey: 'test-key',
    });
    expect(openAiCreateMock.mock.calls[0]?.[0].reasoning_effort).toBe('low');
    expect(openAiCreateMock.mock.calls[0]?.[0].max_completion_tokens).toBe(1500);

    openAiCreateMock.mockResolvedValueOnce({
      choices: [{ finish_reason: 'length', message: { content: '{' } }],
    });
    await expect(
      callGroqPhaseB({
        systemPrompt: 'sys',
        userMessage: 'gaps',
        model: 'qwen/qwen3.8-27b',
        timeoutMs: 4_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'groq', kind: 'bad_output', retryable: true });
  });
});

describe('llm-gemini', () => {
  beforeEach(() => {
    geminiGenerateMock.mockReset();
    geminiCtorCalls.length = 0;
  });

  it('uses ThinkingLevel.MINIMAL, maps 408/504 timeouts, MAX_TOKENS, and SAFETY blocks', async () => {
    await expect(
      callGeminiPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'gemini-3.5-flash-lite',
        timeoutMs: 5_000,
        apiKey: null,
      }),
    ).rejects.toMatchObject({ provider: 'gemini', kind: 'missing_key', retryable: false });

    geminiGenerateMock.mockResolvedValueOnce({
      text: JSON.stringify(SAMPLE_PHASE_B),
      candidates: [{ finishReason: FinishReason.STOP }],
    });
    const res = await callGeminiPhaseB({
      systemPrompt: 'sys',
      userMessage: 'gaps',
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 5_000,
      apiKey: 'test-key',
    });
    expect(res).toEqual(SAMPLE_PHASE_B);
    expect(geminiCtorCalls[0]).toMatchObject({
      httpOptions: { timeout: 10_000, retryOptions: { attempts: 1 } },
    });
    expect(geminiGenerateMock.mock.calls[0]?.[0].config.thinkingConfig).toEqual({
      thinkingLevel: ThinkingLevel.MINIMAL,
    });

    geminiGenerateMock.mockRejectedValueOnce(makeGeminiApiError(408));
    await expect(
      callGeminiPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'gemini-3.5-flash-lite',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'gemini', kind: 'timeout', retryable: true, status: 408 });

    geminiGenerateMock.mockRejectedValueOnce(makeGeminiApiError(504));
    await expect(
      callGeminiPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'gemini-3.5-flash-lite',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'gemini', kind: 'timeout', retryable: true, status: 504 });

    geminiGenerateMock.mockResolvedValueOnce({
      text: '{"partial":',
      candidates: [{ finishReason: FinishReason.MAX_TOKENS }],
    });
    await expect(
      callGeminiPhaseA({
        systemPrompt: 'sys',
        userMessage: 'usr',
        model: 'gemini-3.5-flash-lite',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'gemini', kind: 'bad_output', retryable: true });

    geminiGenerateMock.mockResolvedValueOnce({
      text: '',
      candidates: [{ finishReason: FinishReason.SAFETY }],
    });
    await expect(
      callGeminiPhaseB({
        systemPrompt: 'sys',
        userMessage: 'gaps',
        model: 'gemini-3.5-flash-lite',
        timeoutMs: 5_000,
        apiKey: 'test-key',
      }),
    ).rejects.toMatchObject({ provider: 'gemini', kind: 'bad_output', retryable: true });
  });
});

describe('getServerEnv', () => {
  const ORIGINAL_ENV = { ...process.env };
  const KEYS = [
    'GROQ_API_KEY',
    'ADAPTION_API_KEY',
    'GEMINI_API_KEY',
    'OVERFLOW_CHARS',
    'GROQ_PRIMARY_MODEL',
    'GROQ_FALLBACK_MODEL',
    'ADAPTION_PHASE_A_MODEL',
    'ADAPTION_PHASE_A_FALLBACK_MODEL',
    'ADAPTION_PHASE_B_MODEL',
    'GEMINI_MODEL',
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
    process.env.GROQ_API_KEY = '   ';
    const env = getServerEnv();
    expect(env.groqApiKey).toBeNull();
    expect(env.adaptionApiKey).toBeNull();
    expect(env.geminiApiKey).toBeNull();
    expect(env.overflowChars).toBe(OVERFLOW_CHARS_DEFAULT);
    expect(env.groqPrimaryModel).toBe('openai/gpt-oss-120b');
    expect(env.groqFallbackModel).toBe('openai/gpt-oss-20b');
    expect(env.adaptionPhaseAModel).toBe('qwen4-35b-a3b');
    expect(env.adaptionPhaseAFallbackModel).toBe('deepseek-v4.1-flash-1017');
    expect(env.adaptionPhaseBModel).toBe('qwen4-35b-a3b');
    expect(env.geminiModel).toBe('gemini-3.5-flash-lite');
  });

  it('rejects non-numeric/malformed OVERFLOW_CHARS like 8000abc and clamps valid ints', () => {
    process.env.OVERFLOW_CHARS = '8000abc';
    expect(getServerEnv().overflowChars).toBe(OVERFLOW_CHARS_DEFAULT);

    process.env.OVERFLOW_CHARS = '0';
    expect(getServerEnv().overflowChars).toBe(OVERFLOW_CHARS_DEFAULT);

    process.env.OVERFLOW_CHARS = '-100';
    expect(getServerEnv().overflowChars).toBe(OVERFLOW_CHARS_DEFAULT);

    process.env.OVERFLOW_CHARS = '999999';
    expect(getServerEnv().overflowChars).toBe(MAX_BRIEF_CHARS);

    process.env.OVERFLOW_CHARS = ' 6000 ';
    expect(getServerEnv().overflowChars).toBe(6000);
  });
});
