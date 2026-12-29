/**
 * Adaption Labs structured-output LLM adapter via `openai@7.x` (`api.prod.adaptionlabs.ai/api/v1`).
 *
 * Server-only: never import from client components.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 * Always passes `reasoning_effort: 'none'` so reasoning tokens cannot exhaust
 * the completion budget or blow the 13s Phase A / 7s Phase B caps.
 */
import OpenAI from 'openai';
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

const ADAPTION_BASE_URL = 'https://api.prod.adaptionlabs.ai/api/v1';
const ADAPTION_PHASE_A_MAX_TOKENS = 4000;
const ADAPTION_PHASE_B_MAX_TOKENS = 1800;

export interface AdaptionCallInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

function mapAdaptionError(
  err: unknown,
  timedOut: boolean,
  externalAborted: boolean,
): LlmProviderError {
  if (err instanceof LlmProviderError) {
    return err;
  }

  if (timedOut || externalAborted || err instanceof OpenAI.APIConnectionTimeoutError) {
    return new LlmProviderError({
      provider: 'adaption',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Adaption request timed out.',
    });
  }

  if (err instanceof OpenAI.APIUserAbortError) {
    return new LlmProviderError({
      provider: 'adaption',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Adaption request was aborted.',
    });
  }

  if (err instanceof OpenAI.APIError) {
    const status = typeof err.status === 'number' ? err.status : null;
    return mapHttpStatusError('adaption', 'Adaption', status);
  }

  if (err instanceof Error && err.name === 'AbortError') {
    return new LlmProviderError({
      provider: 'adaption',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Adaption request timed out.',
    });
  }

  return new LlmProviderError({
    provider: 'adaption',
    kind: 'server_error',
    retryable: true,
    status: null,
    message: 'Adaption provider request failed.',
  });
}

async function runAdaptionStructured<T>(options: {
  schemaName: string;
  schema: z.ZodType<T>;
  systemPrompt: string;
  userMessage: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}): Promise<T> {
  const apiKey = options.apiKey?.trim() ?? '';
  if (!apiKey) {
    throw new LlmProviderError({
      provider: 'adaption',
      kind: 'missing_key',
      retryable: false,
      status: null,
      message: 'Adaption API key is not configured.',
    });
  }

  const safeTimeoutMs = Math.max(1, Math.floor(options.timeoutMs));
  const client = new OpenAI({
    apiKey,
    baseURL: ADAPTION_BASE_URL,
    maxRetries: 0,
    timeout: safeTimeoutMs,
  });

  const { controller, didTimeout, cleanup } = createLinkedController(
    safeTimeoutMs,
    options.signal,
  );

  try {
    const completion = await client.chat.completions.create(
      {
        model: options.model,
        reasoning_effort: 'none',
        // Adaption vLLM endpoint is live-verified with `max_tokens`.
        max_tokens: options.maxTokens,
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userMessage },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: options.schemaName,
            strict: true,
            schema: toStrictJsonSchema(options.schema),
          },
        },
      },
      { signal: controller.signal, timeout: safeTimeoutMs },
    );

    const choice = completion.choices[0];
    if (choice?.message?.refusal) {
      throw new LlmProviderError({
        provider: 'adaption',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Adaption refused the request.',
      });
    }
    if (choice?.finish_reason === 'length') {
      throw new LlmProviderError({
        provider: 'adaption',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Adaption response was truncated.',
      });
    }

    return parseStructuredJson(
      'adaption',
      'Adaption',
      choice?.message?.content,
      options.schema,
    );
  } catch (err) {
    throw mapAdaptionError(err, didTimeout(), Boolean(options.signal?.aborted));
  } finally {
    cleanup();
  }
}

/**
 * Run Phase A fact extraction on Adaption using strict JSON Schema output and `reasoning_effort: 'none'`.
 */
export function callAdaptionPhaseA(
  input: AdaptionCallInput,
): Promise<PhaseAExtraction> {
  return runAdaptionStructured({
    schemaName: 'briefready_phase_a_extraction',
    schema: PhaseAExtractionSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    maxTokens: ADAPTION_PHASE_A_MAX_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}

/**
 * Run Phase B clarifying-question generation on Adaption using strict JSON Schema output and `reasoning_effort: 'none'`.
 */
export function callAdaptionPhaseB(
  input: AdaptionCallInput,
): Promise<PhaseBQuestions> {
  return runAdaptionStructured({
    schemaName: 'briefready_phase_b_questions',
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    maxTokens: ADAPTION_PHASE_B_MAX_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
