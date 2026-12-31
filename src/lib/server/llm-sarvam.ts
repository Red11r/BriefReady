import type { z } from 'zod';
/**
 * Sarvam Token Factory structured-output LLM adapter via `openai@7.x` (`api.sarvam.ai/v2`).
 *
 * Server-only: never import from client components.
 * Zero internal retries (`maxRetries: 0`) so the pipeline owns timeout budgets.
 * `sarvam-105b` runs with `reasoning_effort: 'none'` for fast deterministic JSON;
 * `glm5.3-flash` does not support `'none'`, so it runs with `reasoning_effort: 'low'`
 * and extra `max_tokens` headroom to prevent reasoning tokens from truncating JSON.
 */
import {
  PhaseAExtractionSchema,
  PhaseBQuestionsSchema,
  type PhaseAExtraction,
  type PhaseBQuestions,
} from '../contracts';
import { runOpenAiStructured } from './llm-shared';

const SARVAM_BASE_URL = 'https://api.sarvam.ai/v2';
const SARVAM_PHASE_A_MAX_TOKENS = 2800;
const SARVAM_PHASE_B_MAX_TOKENS = 1800;
const SARVAM_GLM_PHASE_A_MAX_TOKENS = 6000;
const SARVAM_GLM_PHASE_B_MAX_TOKENS = 3000;

export interface SarvamCallInput {
  systemPrompt: string;
  userMessage: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
  apiKey?: string | null;
}

function isGlmModel(model: string): boolean {
  return model.toLowerCase().includes('glm');
}

/**
 * Run Phase A fact extraction on Sarvam using strict JSON Schema output.
 */
export function callSarvamPhaseA(
  input: SarvamCallInput,
): Promise<PhaseAExtraction> {
  return extractWithSarvam(input, PhaseAExtractionSchema);
}

/**
 * Run arbitrary strict JSON Schema extraction on Sarvam (used by Phase A and `/api/update`).
 */
export function extractWithSarvam<T>(
  input: SarvamCallInput,
  schema: z.ZodType<T>,
  schemaName = 'briefready_phase_a_extraction',
): Promise<T> {
  const glm = isGlmModel(input.model);
  return runOpenAiStructured({
    provider: 'sarvam',
    providerLabel: 'Sarvam',
    baseURL: SARVAM_BASE_URL,
    schemaName,
    schema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: glm ? 'low' : 'none',
    // Temperature 0 stops sarvam-105b whitespace loops and keeps glm5.3-flash
    // reasoning tokens minimal (0-5 tokens, ~3.7-5.1s across short to 10k briefs).
    temperature: 0,
    maxTokens: glm ? SARVAM_GLM_PHASE_A_MAX_TOKENS : SARVAM_PHASE_A_MAX_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}

/**
 * Run Phase B clarifying-question generation on Sarvam using strict JSON Schema output.
 */
export function callSarvamPhaseB(
  input: SarvamCallInput,
): Promise<PhaseBQuestions> {
  const glm = isGlmModel(input.model);
  return runOpenAiStructured({
    provider: 'sarvam',
    providerLabel: 'Sarvam',
    baseURL: SARVAM_BASE_URL,
    schemaName: 'briefready_phase_b_questions',
    schema: PhaseBQuestionsSchema,
    systemPrompt: input.systemPrompt,
    userMessage: input.userMessage,
    model: input.model,
    reasoningEffort: glm ? 'low' : 'none',
    temperature: 0,
    maxTokens: glm ? SARVAM_GLM_PHASE_B_MAX_TOKENS : SARVAM_PHASE_B_MAX_TOKENS,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    apiKey: input.apiKey,
  });
}
