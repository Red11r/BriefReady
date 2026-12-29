/**
 * Gemini structured-output LLM adapter via `@google/genai@3.12.0`.
 *
 * Server-only: never import from client components.
 * Zero internal retries (`retryOptions.attempts = 1`) so the pipeline owns budgets.
 * Uses `ThinkingLevel.MINIMAL`, default temperature, and NO frequency/presence penalties.
 */
import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { z } from 'zod';
import {
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  toStrictJsonSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '../contracts';
import { LlmProviderError } from './env';

const GEMINI_MAX_OUTPUT_TOKENS = 4096;

export interface GeminiPhaseInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

function createLinkedController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const safeMs = Math.max(1, Math.floor(timeoutMs));
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, safeMs);

  const onExternalAbort = (): void => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function mapGeminiError(
  err: unknown,
  timedOut: boolean,
  externalAborted: boolean,
): LlmProviderError {
  if (err instanceof LlmProviderError) {
    return err;
  }

  if (timedOut || externalAborted) {
    return new LlmProviderError({
      provider: 'gemini',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Gemini request timed out.',
    });
  }

  if (err instanceof ApiError) {
    const status = typeof err.status === 'number' ? err.status : null;
    if (status === 429) {
      return new LlmProviderError({
        provider: 'gemini',
        kind: 'rate_limit',
        retryable: true,
        status,
        message: 'Gemini rate limit reached.',
      });
    }
    if (status === 408 || status === 504) {
      return new LlmProviderError({
        provider: 'gemini',
        kind: 'timeout',
        retryable: true,
        status,
        message: 'Gemini request timed out.',
      });
    }
    if (status !== null && status >= 500) {
      return new LlmProviderError({
        provider: 'gemini',
        kind: 'server_error',
        retryable: true,
        status,
        message: `Gemini service error (HTTP ${status}).`,
      });
    }
    if (status === 401 || status === 403) {
      return new LlmProviderError({
        provider: 'gemini',
        kind: 'server_error',
        retryable: false,
        status,
        message: 'Gemini authentication failed.',
      });
    }
    return new LlmProviderError({
      provider: 'gemini',
      kind: 'server_error',
      retryable: false,
      status,
      message: status
        ? `Gemini request failed (HTTP ${status}).`
        : 'Gemini request failed.',
    });
  }

  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return new LlmProviderError({
      provider: 'gemini',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Gemini request timed out.',
    });
  }

  return new LlmProviderError({
    provider: 'gemini',
    kind: 'server_error',
    retryable: true,
    status: null,
    message: 'Gemini provider request failed.',
  });
}

async function runGeminiStructured<T>(options: {
  schema: z.ZodType<T>;
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}): Promise<T> {
  const apiKey = options.apiKey?.trim() ?? '';
  if (!apiKey) {
    throw new LlmProviderError({
      provider: 'gemini',
      kind: 'missing_key',
      retryable: false,
      status: null,
      message: 'Gemini API key is not configured.',
    });
  }

  const safeTimeoutMs = Math.max(1, Math.floor(options.timeoutMs));
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: safeTimeoutMs,
      retryOptions: { attempts: 1 },
    },
  });

  const { controller, didTimeout, cleanup } = createLinkedController(
    safeTimeoutMs,
    options.signal,
  );

  try {
    const response = await ai.models.generateContent({
      model: options.model,
      contents: options.userMessage,
      config: {
        systemInstruction: options.systemPrompt,
        responseMimeType: 'application/json',
        responseJsonSchema: toStrictJsonSchema(options.schema),
        maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        abortSignal: controller.signal,
      },
    });

    const content = response.text;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new LlmProviderError({
        provider: 'gemini',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Gemini returned an empty response.',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      throw new LlmProviderError({
        provider: 'gemini',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Gemini returned invalid JSON.',
      });
    }

    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      throw new LlmProviderError({
        provider: 'gemini',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Gemini response did not match the expected schema.',
      });
    }

    return validated.data;
  } catch (err) {
    throw mapGeminiError(err, didTimeout(), Boolean(options.signal?.aborted));
  } finally {
    cleanup();
  }
}

/**
 * Run Phase A extraction on Gemini (overflow / outage fallback).
 */
export function callGeminiPhaseA(
  input: GeminiPhaseInput,
): Promise<PhaseAExtraction> {
  return runGeminiStructured({
    schema: PhaseAExtractionSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}

/**
 * Run Phase B clarifying-question generation on Gemini (verified structured gaps only).
 */
export function callGeminiPhaseB(
  input: GeminiPhaseInput,
): Promise<PhaseBQuestions> {
  return runGeminiStructured({
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
