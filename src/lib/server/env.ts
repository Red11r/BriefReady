/**
 * Server-side environment loader and normalized LLM error types.
 *
 * Server-only: never import from client components.
 * Reads `process.env` lazily at call time so builds never crash when keys are absent.
 */
import { MAX_BRIEF_CHARS, OVERFLOW_CHARS_DEFAULT } from '../constants';

export interface ServerEnv {
  groqApiKey: string | null;
  adaptionApiKey: string | null;
  geminiApiKey: string | null;
  overflowChars: number;
  groqPrimaryModel: string;
  groqFallbackModel: string;
  adaptionPhaseAModel: string;
  adaptionPhaseAFallbackModel: string;
  adaptionPhaseBModel: string;
  geminiModel: string;
}

export type LlmProvider = 'groq' | 'adaption' | 'gemini';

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

function readPositiveIntClamped(
  name: string,
  fallback: number,
  max: number,
): number {
  const raw = readOptionalEnv(name);
  if (raw === null || !/^\d+$/.test(raw)) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

/**
 * Read server environment variables lazily.
 * Safe to invoke during build/SSR/tests even when keys are unset or blank.
 */
export function getServerEnv(): ServerEnv {
  return {
    groqApiKey: readOptionalEnv('GROQ_API_KEY'),
    adaptionApiKey: readOptionalEnv('ADAPTION_API_KEY'),
    geminiApiKey: readOptionalEnv('GEMINI_API_KEY'),
    overflowChars: readPositiveIntClamped(
      'OVERFLOW_CHARS',
      OVERFLOW_CHARS_DEFAULT,
      MAX_BRIEF_CHARS,
    ),
    groqPrimaryModel:
      readOptionalEnv('GROQ_PRIMARY_MODEL') ?? 'openai/gpt-oss-120b',
    groqFallbackModel:
      readOptionalEnv('GROQ_FALLBACK_MODEL') ?? 'openai/gpt-oss-20b',
    adaptionPhaseAModel:
      readOptionalEnv('ADAPTION_PHASE_A_MODEL') ?? 'qwen4-35b-a3b',
    adaptionPhaseAFallbackModel:
      readOptionalEnv('ADAPTION_PHASE_A_FALLBACK_MODEL') ??
      'deepseek-v4.1-flash-1017',
    adaptionPhaseBModel:
      readOptionalEnv('ADAPTION_PHASE_B_MODEL') ?? 'qwen4-35b-a3b',
    geminiModel: readOptionalEnv('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite',
  };
}
