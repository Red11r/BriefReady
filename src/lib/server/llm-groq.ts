/**
 * Groq structured-output LLM adapter via `openai@7.x` (`api.groq.com/openai/v1`).
 *
 * Server-only: never import from client components.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 * Never sets `reasoning_format: 'raw'` with `response_format` (Groq HTTP 400).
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

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
// `qwen/qwen3.8-27b` on Groq free tier enforces 1,000 OTPM, yet Phase A on short
// Hinglish briefs needs ~960–1,180 tokens; 1,200 avoids guaranteed truncation / HTTP 400.
const GROQ_QWEN_MAX_COMPLETION_TOKENS = 1200;
const GROQ_PHASE_B_MAX_COMPLETION_TOKENS = 900;

export type GroqReasoningEffort = 'low' | 'none';

export interface GroqPhaseAInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  reasoningEffort?: GroqReasoningEffort;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

export interface GroqPhaseBInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

function mapGroqError(
  err: unknown,
  timedOut: boolean,
  externalAborted: boolean,
): LlmProviderError {
  if (err instanceof LlmProviderError) {
    return err;
  }

  if (timedOut || externalAborted || err instanceof OpenAI.APIConnectionTimeoutError) {
    return new LlmProviderError({
      provider: 'groq',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Groq request timed out.',
    });
  }

  if (err instanceof OpenAI.APIUserAbortError) {
    return new LlmProviderError({
      provider: 'groq',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Groq request was aborted.',
    });
  }

  if (err instanceof OpenAI.APIError) {
    const status = typeof err.status === 'number' ? err.status : null;
    return mapHttpStatusError('groq', 'Groq', status);
  }

  if (err instanceof Error && err.name === 'AbortError') {
    return new LlmProviderError({
      provider: 'groq',
      kind: 'timeout',
      retryable: true,
      status: null,
      message: 'Groq request timed out.',
    });
  }

  return new LlmProviderError({
    provider: 'groq',
    kind: 'server_error',
    retryable: true,
    status: null,
    message: 'Groq provider request failed.',
  });
}

async function runGroqStructured<T>(options: {
  schemaName: string;
  schema: z.ZodType<T>;
  systemPrompt: string;
  userMessage: string;
  model: string;
  reasoningEffort: GroqReasoningEffort;
  maxCompletionTokens?: number;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}): Promise<T> {
  const apiKey = options.apiKey?.trim() ?? '';
  if (!apiKey) {
    throw new LlmProviderError({
      provider: 'groq',
      kind: 'missing_key',
      retryable: false,
      status: null,
      message: 'Groq API key is not configured.',
    });
  }

  const safeTimeoutMs = Math.max(1, Math.floor(options.timeoutMs));
  const client = new OpenAI({
    apiKey,
    baseURL: GROQ_BASE_URL,
    maxRetries: 0,
    timeout: safeTimeoutMs,
  });

  const { controller, didTimeout, cleanup } = createLinkedController(
    safeTimeoutMs,
    options.signal,
  );

  try {
    const maxCompletionTokens =
      options.maxCompletionTokens ??
      (options.model.includes('qwen')
        ? GROQ_QWEN_MAX_COMPLETION_TOKENS
        : undefined);

    const completion = await client.chat.completions.create(
      {
        model: options.model,
        reasoning_effort: options.reasoningEffort,
        ...(maxCompletionTokens !== undefined
          ? { max_completion_tokens: maxCompletionTokens }
          : {}),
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
        provider: 'groq',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Groq refused the request.',
      });
    }
    if (choice?.finish_reason === 'length') {
      throw new LlmProviderError({
        provider: 'groq',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Groq response was truncated.',
      });
    }

    return parseStructuredJson(
      'groq',
      'Groq',
      choice?.message?.content,
      options.schema,
    );
  } catch (err) {
    throw mapGroqError(err, didTimeout(), Boolean(options.signal?.aborted));
  } finally {
    cleanup();
  }
}

/**
 * Run Phase A fact extraction on Groq using strict JSON Schema output.
 */
export function callGroqPhaseA(
  input: GroqPhaseAInput,
): Promise<PhaseAExtraction> {
  const reasoningEffort: GroqReasoningEffort = input.model.includes('gpt-oss')
    ? 'low'
    : 'none';
  return runGroqStructured({
    schemaName: 'briefready_phase_a_extraction',
    schema: PhaseAExtractionSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}

/**
 * Run Phase B clarifying-question generation on Groq fallback using strict JSON Schema output.
 */
export function callGroqPhaseB(
  input: GroqPhaseBInput,
): Promise<PhaseBQuestions> {
  const isGptOss = input.model.includes('gpt-oss');
  return runGroqStructured({
    schemaName: 'briefready_phase_b_questions',
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: isGptOss ? 'low' : 'none',
    maxCompletionTokens: isGptOss ? 1500 : GROQ_PHASE_B_MAX_COMPLETION_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
