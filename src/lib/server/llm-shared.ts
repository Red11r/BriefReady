/**
 * Shared helpers for server-side LLM provider adapters.
 *
 * Server-only: never import from client components.
 */
import type { z } from 'zod';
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
