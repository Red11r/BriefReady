/**
 * Gemini structured-output LLM adapter via `@google/genai@3.12.0`.
 *
 * Server-only: never import from client components.
 * Zero internal retries (`retryOptions.attempts = 1`) so the pipeline owns budgets.
 * Uses `ThinkingLevel.MINIMAL`, default temperature, and NO frequency/presence penalties.
 */
import { ApiError, FinishReason, GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { z } from 'zod';
import {
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  toStrictJsonSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '../contracts';
import { LlmProviderError } from './env';
import {
  createLinkedController,
  mapHttpStatusError,
  parseStructuredJson,
} from './llm-shared';

const GEMINI_MAX_OUTPUT_TOKENS = 4096;
// Gemini API rejects `X-Server-Timeout` deadlines below 10s with HTTP 400;
// client-side `abortSignal` below still enforces the caller's exact `timeoutMs`.
const GEMINI_MIN_SERVER_DEADLINE_MS = 10_000;

export interface GeminiPhaseInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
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
    return mapHttpStatusError('gemini', 'Gemini', status);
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
  const serverDeadlineMs = Math.max(GEMINI_MIN_SERVER_DEADLINE_MS, safeTimeoutMs);
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: serverDeadlineMs,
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

    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason === FinishReason.MAX_TOKENS) {
      throw new LlmProviderError({
        provider: 'gemini',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Gemini response was truncated.',
      });
    }

    const content = response.text;
    if (
      (typeof content !== 'string' || content.trim().length === 0) &&
      (finishReason === FinishReason.SAFETY ||
        finishReason === FinishReason.RECITATION ||
        finishReason === FinishReason.BLOCKLIST)
    ) {
      throw new LlmProviderError({
        provider: 'gemini',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Gemini blocked the response.',
      });
    }

    return parseStructuredJson('gemini', 'Gemini', content, options.schema);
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
  return extractWithGemini(input, PhaseAExtractionSchema);
}

export function extractWithGemini<T>(input: GeminiPhaseInput, schema: z.ZodType<T>): Promise<T> {
  return runGeminiStructured({
    schema,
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
