/**
 * Shared helpers for server-side LLM provider adapters.
 *
 * Server-only: never import from client components.
 */
import OpenAI from 'openai';
import type { z } from 'zod';
import { toStrictJsonSchema } from '../contracts';
import { LlmProviderError, type LlmProvider } from './env';

export interface LinkedController {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
}

/**
 * Create an AbortController that fires on either `timeoutMs` or `externalSignal`.
 */
export function createLinkedController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): LinkedController {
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

/**
 * Map an HTTP status code from any LLM provider to a normalized LlmProviderError.
 * Never includes API keys, raw brief text, or raw prompts in messages.
 */
export function mapHttpStatusError(
  provider: LlmProvider,
  providerLabel: string,
  status: number | null,
): LlmProviderError {
  if (status === 429) {
    return new LlmProviderError({
      provider,
      kind: 'rate_limit',
      retryable: true,
      status,
      message: `${providerLabel} rate limit reached.`,
    });
  }
  if (status === 408 || status === 504) {
    return new LlmProviderError({
      provider,
      kind: 'timeout',
      retryable: true,
      status,
      message: `${providerLabel} request timed out.`,
    });
  }
  if (status !== null && status >= 500) {
    return new LlmProviderError({
      provider,
      kind: 'server_error',
      retryable: true,
      status,
      message: `${providerLabel} service error (HTTP ${status}).`,
    });
  }
  if (status === 402) {
    return new LlmProviderError({
      provider,
      kind: 'server_error',
      retryable: false,
      status,
      message: `${providerLabel} credits exhausted.`,
    });
  }
  if (status === 401 || status === 403) {
    return new LlmProviderError({
      provider,
      kind: 'server_error',
      retryable: false,
      status,
      message: `${providerLabel} authentication failed.`,
    });
  }
  return new LlmProviderError({
    provider,
    kind: 'server_error',
    retryable: false,
    status,
    message: status
      ? `${providerLabel} request failed (HTTP ${status}).`
      : `${providerLabel} request failed.`,
  });
}

/**
 * Parse and validate structured JSON output against a Zod schema.
 */
export function parseStructuredJson<T>(
  provider: LlmProvider,
  providerLabel: string,
  content: string | null | undefined,
  schema: z.ZodType<T>,
): T {
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new LlmProviderError({
      provider,
      kind: 'bad_output',
      retryable: true,
      status: null,
      message: `${providerLabel} returned an empty response.`,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(content);
  } catch {
    throw new LlmProviderError({
      provider,
      kind: 'bad_output',
      retryable: true,
      status: null,
      message: `${providerLabel} returned invalid JSON.`,
    });
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    throw new LlmProviderError({
      provider,
      kind: 'bad_output',
      retryable: true,
      status: null,
      message: `${providerLabel} response did not match the expected schema.`,
    });
  }

  return validated.data;
}

export interface OpenAiStructuredOptions<T> {
  provider: LlmProvider;
  providerLabel: string;
  baseURL: string;
  schemaName: string;
  schema: z.ZodType<T>;
  systemPrompt: string;
  userMessage: string;
  model: string;
  reasoningEffort: 'low' | 'none';
  temperature?: number;
  maxTokens?: number;
  maxCompletionTokens?: number;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

/**
 * Map errors thrown by the OpenAI SDK (`openai@7.x`) to normalized LlmProviderError values.
 */
export function mapOpenAiError(
  provider: LlmProvider,
  providerLabel: string,
  err: unknown,
  timedOut: boolean,
  externalAborted: boolean,
): LlmProviderError {
  if (err instanceof LlmProviderError) {
    return err;
  }

  if (timedOut || externalAborted || err instanceof OpenAI.APIConnectionTimeoutError) {
    return new LlmProviderError({
      provider,
      kind: 'timeout',
      retryable: true,
      status: null,
      message: `${providerLabel} request timed out.`,
    });
  }

  if (err instanceof OpenAI.APIUserAbortError) {
    return new LlmProviderError({
      provider,
      kind: 'timeout',
      retryable: true,
      status: null,
      message: `${providerLabel} request was aborted.`,
    });
  }

  if (err instanceof OpenAI.APIError) {
    const status = typeof err.status === 'number' ? err.status : null;
    return mapHttpStatusError(provider, providerLabel, status);
  }

  if (err instanceof Error && err.name === 'AbortError') {
    return new LlmProviderError({
      provider,
      kind: 'timeout',
      retryable: true,
      status: null,
      message: `${providerLabel} request timed out.`,
    });
  }

  return new LlmProviderError({
    provider,
    kind: 'server_error',
    retryable: true,
    status: null,
    message: `${providerLabel} provider request failed.`,
  });
}

/**
 * Execute a strict JSON Schema chat completion against an OpenAI-compatible provider.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 */
export async function runOpenAiStructured<T>(
  options: OpenAiStructuredOptions<T>,
): Promise<T> {
  const apiKey = options.apiKey?.trim() ?? '';
  if (!apiKey) {
    throw new LlmProviderError({
      provider: options.provider,
      kind: 'missing_key',
      retryable: false,
      status: null,
      message: `${options.providerLabel} API key is not configured.`,
    });
  }

  const safeTimeoutMs = Math.max(1, Math.floor(options.timeoutMs));
  const client = new OpenAI({
    apiKey,
    baseURL: options.baseURL,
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
        reasoning_effort: options.reasoningEffort,
        ...(options.temperature !== undefined
          ? { temperature: options.temperature }
          : {}),
        ...(options.maxTokens !== undefined
          ? { max_tokens: options.maxTokens }
          : {}),
        ...(options.maxCompletionTokens !== undefined
          ? { max_completion_tokens: options.maxCompletionTokens }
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
        provider: options.provider,
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: `${options.providerLabel} refused the request.`,
      });
    }
    if (choice?.finish_reason === 'length') {
      throw new LlmProviderError({
        provider: options.provider,
        kind: 'bad_output',
        retryable: true,
        status: null,
        message: `${options.providerLabel} response was truncated.`,
      });
    }

    return parseStructuredJson(
      options.provider,
      options.providerLabel,
      choice?.message?.content,
      options.schema,
    );
  } catch (err) {
    throw mapOpenAiError(
      options.provider,
      options.providerLabel,
      err,
      didTimeout(),
      Boolean(options.signal?.aborted),
    );
  } finally {
    cleanup();
  }
}
