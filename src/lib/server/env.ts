/**
 * Server-side environment loader and normalized LLM error types.
 *
 * Server-only: never import from client components.
 * Reads `process.env` lazily at call time so builds never crash when keys are absent.
 */

export interface ServerEnv {
  sarvamApiKey: string | null;
  adaptionApiKey: string | null;
  sarvamPrimaryModel: string;
  sarvamFallbackModel: string;
  sarvamPrismModel: string;
  adaptionModel: string;
}

export type LlmProvider = 'sarvam' | 'adaption';

export type LlmErrorKind =
  | 'missing_key'
  | 'timeout'
  | 'rate_limit'
  | 'server_error'
  | 'bad_output';

export interface LlmProviderErrorOptions {
  provider: LlmProvider;
  kind: LlmErrorKind;
  retryable: boolean;
  status?: number | null;
  message: string;
}

/**
 * Typed error raised by LLM provider adapters.
 * Messages must NEVER include API keys, raw brief text, or raw prompts.
 */
export class LlmProviderError extends Error {
  readonly provider: LlmProvider;
  readonly kind: LlmErrorKind;
  readonly retryable: boolean;
  readonly status: number | null;

  constructor(options: LlmProviderErrorOptions) {
    super(options.message);
    this.name = 'LlmProviderError';
    this.provider = options.provider;
    this.kind = options.kind;
    this.retryable = options.retryable;
    this.status = options.status ?? null;
  }
}

function readOptionalEnv(name: string): string | null {
  const raw = process.env[name];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Read server environment variables lazily.
 * Safe to invoke during build/SSR/tests even when keys are unset or blank.
 */
export function getServerEnv(): ServerEnv {
  return {
    sarvamApiKey: readOptionalEnv('SARVAM_API_KEY'),
    adaptionApiKey: readOptionalEnv('ADAPTION_API_KEY'),
    sarvamPrimaryModel: readOptionalEnv('SARVAM_PRIMARY_MODEL') ?? 'glm5.3-flash',
    sarvamFallbackModel:
      readOptionalEnv('SARVAM_FALLBACK_MODEL') ?? 'sarvam-105b',
    sarvamPrismModel: readOptionalEnv('SARVAM_PRISM_MODEL') ?? 'sarvam-prism',
    adaptionModel: readOptionalEnv('ADAPTION_MODEL') ?? 'qwen4-35b-a3b',
  };
}
