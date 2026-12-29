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

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
// Stay under Groq's 1,000 OTPM cap on `qwen/qwen3.8-27b` fallback requests.
const GROQ_QWEN_MAX_COMPLETION_TOKENS = 950;
const GROQ_PHASE_B_MAX_COMPLETION_TOKENS = 900;

export type GroqReasoningEffort = 'low' | 'none';

export interface GroqPhaseAInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  reasoningEffort: GroqReasoningEffort;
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
    if (status === 429) {
      return new LlmProviderError({
        provider: 'groq',
        kind: 'rate_limit',
        retryable: true,
        status,
        message: 'Groq rate limit reached.',
      });
    }
    if (status !== null && status >= 500) {
      return new LlmProviderError({
        provider: 'groq',
        kind: 'server_error',
        retryable: true,
        status,
        message: `Groq service error (HTTP ${status}).`,
      });
    }
    if (status === 401 || status === 403) {
      return new LlmProviderError({
        provider: 'groq',
        kind: 'server_error',
        retryable: false,
        status,
        message: 'Groq authentication failed.',
      });
    }
    return new LlmProviderError({
      provider: 'groq',
      kind: 'server_error',
      retryable: false,
      status,
      message: status
        ? `Groq request failed (HTTP ${status}).`
        : 'Groq request failed.',
    });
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

    const content = completion.choices[0]?.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new LlmProviderError({
        provider: 'groq',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Groq returned an empty response.',
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      throw new LlmProviderError({
        provider: 'groq',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Groq returned invalid JSON.',
      });
    }

    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      throw new LlmProviderError({
        provider: 'groq',
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: 'Groq response did not match the expected schema.',
      });
    }

    return validated.data;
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
  return runGroqStructured({
    schemaName: 'briefready_phase_a_extraction',
    schema: PhaseAExtractionSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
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
