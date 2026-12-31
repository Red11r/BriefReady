import type { z } from 'zod';
/**
 * Groq structured-output LLM adapter via `openai@7.x` (`api.groq.com/openai/v1`).
 *
 * Server-only: never import from client components.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 * Never sets `reasoning_format: 'raw'` with `response_format` (Groq HTTP 400).
 */
import {
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '../contracts';
import { runOpenAiStructured } from './llm-shared';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
// `qwen/qwen3.8-27b` on Groq free tier enforces 1,000 OTPM, yet Phase A on short
// Hinglish briefs needs ~960–1,180 tokens; 1,200 avoids guaranteed truncation / HTTP 400.
const GROQ_QWEN_MAX_COMPLETION_TOKENS = 1200;
const GROQ_PHASE_B_MAX_COMPLETION_TOKENS = 900;
const GROQ_GPT_OSS_PHASE_B_MAX_COMPLETION_TOKENS = 1500;

export interface GroqPhaseAInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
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

/**
 * Run Phase A fact extraction on Groq using strict JSON Schema output.
 */
export function callGroqPhaseA(
  input: GroqPhaseAInput,
): Promise<PhaseAExtraction> {
  return extractWithGroq(input, PhaseAExtractionSchema);
}

export function extractWithGroq<T>(input: GroqPhaseAInput, schema: z.ZodType<T>): Promise<T> {
  const isGptOss = input.model.includes('gpt-oss');
  return runOpenAiStructured({
    provider: 'groq',
    providerLabel: 'Groq',
    baseURL: GROQ_BASE_URL,
    schemaName: 'briefready_phase_a_extraction',
    schema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: isGptOss ? 'low' : 'none',
    maxCompletionTokens: input.model.includes('qwen')
      ? GROQ_QWEN_MAX_COMPLETION_TOKENS
      : undefined,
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
  return runOpenAiStructured({
    provider: 'groq',
    providerLabel: 'Groq',
    baseURL: GROQ_BASE_URL,
    schemaName: 'briefready_phase_b_questions',
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: isGptOss ? 'low' : 'none',
    maxCompletionTokens: isGptOss
      ? GROQ_GPT_OSS_PHASE_B_MAX_COMPLETION_TOKENS
      : GROQ_PHASE_B_MAX_COMPLETION_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
