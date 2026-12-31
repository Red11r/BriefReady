import type { z } from 'zod';
/**
 * Adaption Labs structured-output LLM adapter via `openai@7.x` (`api.prod.adaptionlabs.ai/api/v1`).
 *
 * Server-only: never import from client components.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 * Always passes `reasoning_effort: 'none'` so reasoning tokens cannot exhaust
 * the completion budget or blow the 13s Phase A / 7s Phase B caps.
 */
import {
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '../contracts';
import { runOpenAiStructured } from './llm-shared';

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

/**
 * Run Phase A fact extraction on Adaption using strict JSON Schema output and `reasoning_effort: 'none'`.
 */
export function callAdaptionPhaseA(
  input: AdaptionCallInput,
): Promise<PhaseAExtraction> {
  return extractWithAdaption(input, PhaseAExtractionSchema);
}

export function extractWithAdaption<T>(
  input: AdaptionCallInput,
  schema: z.ZodType<T>,
  schemaName = 'briefready_phase_a_extraction',
): Promise<T> {
  return runOpenAiStructured({
    provider: 'adaption',
    providerLabel: 'Adaption',
    baseURL: ADAPTION_BASE_URL,
    schemaName,
    schema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: 'none',
    temperature: 0,
    // Adaption vLLM endpoint is live-verified with `max_tokens`.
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
  return runOpenAiStructured({
    provider: 'adaption',
    providerLabel: 'Adaption',
    baseURL: ADAPTION_BASE_URL,
    schemaName: 'briefready_phase_b_questions',
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: 'none',
    temperature: 0,
    // Adaption vLLM endpoint is live-verified with `max_tokens`.
    maxTokens: ADAPTION_PHASE_B_MAX_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
