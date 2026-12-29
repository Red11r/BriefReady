/**
 * Server-side timeout-budgeted orchestrator for BriefReady analysis.
 *
 * Server-only: never import from client components.
 * Budget split: <= 21s total server budget (13s Phase A + <50ms verify/clash + 7s Phase B).
 */
import {
  PHASE_A_BUDGET_MS,
  PHASE_A_PRIMARY_MS,
  PHASE_B_BUDGET_MS,
  PHASE_B_MIN_REMAINING_MS,
  SERVER_BUDGET_MS,
} from '@/lib/constants';
import {
  AnalyzeResponseSchema,
  QuestionsResponseSchema,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ApiError,
  type ClarifyingQuestion,
  type PhaseAExtraction,
  type PhaseBQuestion,
  type QuestionsRequest,
  type QuestionsResponse,
} from '@/lib/contracts';
import { detectScopeClashes } from '@/lib/scope-clash';
import { verifyExtraction } from '@/lib/verifier';
import { getServerEnv, LlmProviderError, type ServerEnv } from './env';
import { callGeminiPhaseA, callGeminiPhaseB } from './llm-gemini';
import { callGroqPhaseA, callGroqPhaseB } from './llm-groq';
import {
  buildPhaseAUserMessage,
  buildPhaseBPayload,
  buildPhaseBUserMessage,
  PHASE_A_SYSTEM_PROMPT,
  PHASE_B_SYSTEM_PROMPT,
} from './prompts';

const MIN_CANDIDATE_BUDGET_MS = 1_500;

export class PipelineError extends Error {
  readonly status: number;
  readonly body: ApiError;

  constructor(status: number, body: ApiError) {
    super(body.error);
    this.name = 'PipelineError';
    this.status = status;
    this.body = body;
  }
}

export interface PipelineDeps {
  env?: ServerEnv;
  now?: () => number;
  callGroqPhaseA?: typeof callGroqPhaseA;
  callGroqPhaseB?: typeof callGroqPhaseB;
  callGeminiPhaseA?: typeof callGeminiPhaseA;
  callGeminiPhaseB?: typeof callGeminiPhaseB;
}

type PhaseACandidate = 'gemini' | 'groq-primary' | 'groq-fallback';
type PhaseBCandidate = 'gemini' | 'groq-fallback';

function pickMostInformativeError(
  errors: readonly LlmProviderError[],
): LlmProviderError | null {
  if (errors.length === 0) return null;
  for (let i = errors.length - 1; i >= 0; i--) {
    if (errors[i].kind !== 'missing_key') {
      return errors[i];
    }
  }
  return errors[errors.length - 1];
}

function mapPhaseAFailure(errors: readonly LlmProviderError[]): PipelineError {
  const last = pickMostInformativeError(errors);
  if (!last || last.kind === 'missing_key') {
    return new PipelineError(503, {
      error: 'Analysis providers are currently unavailable. Please retry or continue with a manual brief.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_a',
    });
  }

  switch (last.kind) {
    case 'rate_limit':
      return new PipelineError(429, {
        error: 'Analysis service is temporarily rate-limited. Please retry in a moment.',
        code: 'rate_limited',
        retryable: true,
        phase: 'phase_a',
      });
    case 'timeout':
      return new PipelineError(504, {
        error: 'Analysis timed out before extraction finished. Please retry or shorten the brief.',
        code: 'timeout',
        retryable: true,
        phase: 'phase_a',
      });
    case 'bad_output':
      return new PipelineError(502, {
        error: 'The analysis model returned an unusable response. Please retry.',
        code: 'bad_output',
        retryable: true,
        phase: 'phase_a',
      });
    case 'server_error':
    default:
      return new PipelineError(502, {
        error: 'Analysis provider failed while processing the brief. Please retry.',
        code: 'provider_unavailable',
        retryable: true,
        phase: 'phase_a',
      });
  }
}

function toProviderError(
  err: unknown,
  provider: 'groq' | 'gemini',
): LlmProviderError {
  if (err instanceof LlmProviderError) {
    return err;
  }
  return new LlmProviderError({
    provider,
    kind: 'server_error',
    retryable: true,
    status: null,
    message: `${provider} call failed.`,
  });
}

function normalizePhaseBQuestions(
  rawQuestions: readonly PhaseBQuestion[],
  validGapIds: ReadonlySet<string>,
): ClarifyingQuestion[] {
  const normalized: ClarifyingQuestion[] = [];
  const usedQuestionIds = new Set<string>();

  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i];
    const prompt = q.prompt.trim();
    const whyItMatters = q.whyItMatters.trim();
    if (!prompt) continue;

    let qId = q.id.trim() || `q-${i + 1}`;
    if (usedQuestionIds.has(qId)) {
      let suffix = 2;
      while (usedQuestionIds.has(`${qId}-${suffix}`)) {
        suffix++;
      }
      qId = `${qId}-${suffix}`;
    }
    usedQuestionIds.add(qId);

    const usedOptionIds = new Set<string>();
    const options = q.options
      .map((opt, optIdx) => {
        const text = opt.text.trim();
        const impact = opt.impact.trim();
        if (!text) return null;
        let optId = opt.id.trim() || `${qId}-${opt.label.toLowerCase()}-${optIdx + 1}`;
        if (usedOptionIds.has(optId)) {
          let suffix = 2;
          while (usedOptionIds.has(`${optId}-${suffix}`)) {
            suffix++;
          }
          optId = `${optId}-${suffix}`;
        }
        usedOptionIds.add(optId);
        return {
          id: optId,
          label: opt.label,
          text,
          impact: impact || 'Impact pending confirmation.',
        };
      })
      .filter((opt): opt is NonNullable<typeof opt> => opt !== null);

    if (options.length === 0) continue;

    const dedupedGapIds: string[] = [];
    const seenGapIds = new Set<string>();
    for (const rawGapId of q.linkedGapIds) {
      const gapId = rawGapId.trim();
      if (!gapId || seenGapIds.has(gapId)) continue;
      if (validGapIds.size === 0 || validGapIds.has(gapId)) {
        seenGapIds.add(gapId);
        dedupedGapIds.push(gapId);
      }
    }

    const rank = Number.isInteger(q.rank) && q.rank > 0 ? q.rank : i + 1;

    normalized.push({
      id: qId,
      rank,
      prompt,
      whyItMatters: whyItMatters || 'Clarifies an unresolved detail in the brief.',
      linkedGapIds: dedupedGapIds,
      options,
      selectedOptionId: null,
      resolvedValue: null,
    });
  }

  return normalized.sort((a, b) => a.rank - b.rank);
}

function collectValidGapIds(input: {
  missingItems: readonly { id: string }[];
  ambiguousItems: readonly { id: string }[];
  conflicts: readonly { id: string }[];
  fields: readonly { id: string }[];
  checklist: readonly { id: string }[];
}): Set<string> {
  const ids = new Set<string>();
  for (const item of input.missingItems) ids.add(item.id);
  for (const item of input.ambiguousItems) ids.add(item.id);
  for (const item of input.conflicts) ids.add(item.id);
  for (const item of input.fields) ids.add(item.id);
  for (const item of input.checklist) ids.add(item.id);
  return ids;
}

function hasAnyGaps(input: {
  missingItems: readonly unknown[];
  ambiguousItems: readonly unknown[];
  conflicts: readonly unknown[];
}): boolean {
  return (
    input.missingItems.length > 0 ||
    input.ambiguousItems.length > 0 ||
    input.conflicts.length > 0
  );
}

function isEmptyProjectExtraction(extraction: PhaseAExtraction): boolean {
  return (
    extraction.isProjectRequest &&
    extraction.fields.length === 0 &&
    extraction.checklist.length === 0 &&
    extraction.missingItems.length === 0 &&
    extraction.ambiguousItems.length === 0
  );
}

async function runPhaseACandidates(options: {
  request: AnalyzeRequest;
  env: ServerEnv;
  now: () => number;
  phaseADeadline: number;
  groqPhaseA: typeof callGroqPhaseA;
  geminiPhaseA: typeof callGeminiPhaseA;
}): Promise<PhaseAExtraction> {
  const { request, env, now, phaseADeadline, groqPhaseA, geminiPhaseA } = options;
  const userMessage = buildPhaseAUserMessage(request.rawText, request.projectType);

  const isOverflow = request.rawText.length >= env.overflowChars;
  const candidates: PhaseACandidate[] =
    isOverflow && env.geminiApiKey
      ? ['gemini', 'groq-primary', 'groq-fallback']
      : ['groq-primary', 'groq-fallback', ...(env.geminiApiKey ? (['gemini'] as const) : [])];

  const errors: LlmProviderError[] = [];
  let emptyFallback: PhaseAExtraction | null = null;

  for (const candidate of candidates) {
    const remainingPhaseA = phaseADeadline - now();
    if (remainingPhaseA < MIN_CANDIDATE_BUDGET_MS) {
      errors.push(
        new LlmProviderError({
          provider: candidate === 'gemini' ? 'gemini' : 'groq',
          kind: 'timeout',
          retryable: true,
          status: null,
          message: 'Phase A budget exhausted.',
        }),
      );
      break;
    }

    const timeoutMs =
      candidate === 'groq-primary'
        ? Math.min(PHASE_A_PRIMARY_MS, remainingPhaseA)
        : remainingPhaseA;

    try {
      let extraction: PhaseAExtraction;
      if (candidate === 'gemini') {
        if (!env.geminiApiKey) {
          errors.push(
            new LlmProviderError({
              provider: 'gemini',
              kind: 'missing_key',
              retryable: false,
              status: null,
              message: 'Gemini API key is not configured.',
            }),
          );
          continue;
        }
        extraction = await geminiPhaseA({
          systemPrompt: PHASE_A_SYSTEM_PROMPT,
          userMessage,
          model: env.geminiModel,
          timeoutMs,
          apiKey: env.geminiApiKey,
        });
      } else {
        if (!env.groqApiKey) {
          errors.push(
            new LlmProviderError({
              provider: 'groq',
              kind: 'missing_key',
              retryable: false,
              status: null,
              message: 'Groq API key is not configured.',
            }),
          );
          continue;
        }

        const isPrimary = candidate === 'groq-primary';
        extraction = await groqPhaseA({
          systemPrompt: PHASE_A_SYSTEM_PROMPT,
          userMessage,
          model: isPrimary ? env.groqPrimaryModel : env.groqFallbackModel,
          reasoningEffort: isPrimary ? 'low' : 'none',
          timeoutMs,
          apiKey: env.groqApiKey,
        });
      }

      // Guard against LLM shortcutting a real project request with empty arrays.
      if (isEmptyProjectExtraction(extraction)) {
        emptyFallback ??= extraction;
        errors.push(
          new LlmProviderError({
            provider: candidate === 'gemini' ? 'gemini' : 'groq',
            kind: 'bad_output',
            retryable: true,
            status: null,
            message: 'Phase A returned no structured items for a project request.',
          }),
        );
        continue;
      }

      return extraction;
    } catch (err) {
      // Never retry a timed-out model; always rotate to the next candidate.
      errors.push(toProviderError(err, candidate === 'gemini' ? 'gemini' : 'groq'));
    }
  }

  if (emptyFallback !== null) {
    return emptyFallback;
  }

  throw mapPhaseAFailure(errors);
}

async function runPhaseBCandidates(options: {
  payloadInput: Parameters<typeof buildPhaseBPayload>[0];
  env: ServerEnv;
  now: () => number;
  phaseBDeadline: number;
  groqPhaseB: typeof callGroqPhaseB;
  geminiPhaseB: typeof callGeminiPhaseB;
}): Promise<QuestionsResponse> {
  const { payloadInput, env, now, phaseBDeadline, groqPhaseB, geminiPhaseB } = options;

  if (!hasAnyGaps(payloadInput)) {
    return { questions: [], phaseBStatus: 'skipped' };
  }

  const payload = buildPhaseBPayload(payloadInput);
  const userMessage = buildPhaseBUserMessage(payload);
  const validGapIds = collectValidGapIds(payloadInput);

  const candidates: PhaseBCandidate[] = [
    ...(env.geminiApiKey ? (['gemini'] as const) : []),
    'groq-fallback',
  ];

  let attempted = false;

  for (const candidate of candidates) {
    const remainingPhaseB = phaseBDeadline - now();
    if (remainingPhaseB < MIN_CANDIDATE_BUDGET_MS) {
      break;
    }

    try {
      let rawQuestions: readonly PhaseBQuestion[];
      if (candidate === 'gemini') {
        if (!env.geminiApiKey) continue;
        attempted = true;
        const result = await geminiPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model: env.geminiModel,
          timeoutMs: remainingPhaseB,
          apiKey: env.geminiApiKey,
        });
        rawQuestions = result.questions;
      } else {
        if (!env.groqApiKey) continue;
        attempted = true;
        const result = await groqPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model: env.groqFallbackModel,
          timeoutMs: remainingPhaseB,
          apiKey: env.groqApiKey,
        });
        rawQuestions = result.questions;
      }

      const questions = normalizePhaseBQuestions(rawQuestions, validGapIds);
      // Gaps exist (checked above), so an empty questions array is treated as unusable — rotate.
      if (questions.length === 0) {
        continue;
      }

      return {
        questions,
        phaseBStatus: 'ok',
      };
    } catch {
      // Rotate to next candidate; total failure returns partial success below.
    }
  }

  return {
    questions: [],
    phaseBStatus: attempted ? 'failed' : 'skipped',
  };
}

/**
 * Full BriefReady analysis pipeline:
 * Phase A (Groq / Gemini overflow) → deterministic Verify + Scope-Clash → Phase B (verified gaps only).
 */
export async function runAnalyzePipeline(
  request: AnalyzeRequest,
  deps?: PipelineDeps,
): Promise<AnalyzeResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const groqPhaseA = deps?.callGroqPhaseA ?? callGroqPhaseA;
  const groqPhaseB = deps?.callGroqPhaseB ?? callGroqPhaseB;
  const geminiPhaseA = deps?.callGeminiPhaseA ?? callGeminiPhaseA;
  const geminiPhaseB = deps?.callGeminiPhaseB ?? callGeminiPhaseB;

  const startMs = now();
  const totalDeadline = startMs + SERVER_BUDGET_MS;
  const phaseADeadline = Math.min(totalDeadline, startMs + PHASE_A_BUDGET_MS);

  // Phase A: structured fact & verbatim-quote extraction
  const extraction = await runPhaseACandidates({
    request,
    env,
    now,
    phaseADeadline,
    groqPhaseA,
    geminiPhaseA,
  });

  // Deterministic quote verification & Scope-Clash rules (<50ms, zero tokens)
  const verified = verifyExtraction(extraction, request.rawText);
  const clashResult = detectScopeClashes({
    analyzedText: request.rawText,
    spans: verified.analysis.spans,
    fields: verified.analysis.fields,
    checklist: verified.analysis.checklist,
    existingConflicts: verified.analysis.conflicts,
  });

  const mergedAnalysis = {
    ...verified.analysis,
    conflicts: clashResult.conflicts,
  };
  const verificationMeta = {
    ...verified.verificationMeta,
    clashRuleCount: clashResult.clashRuleCount,
  };

  // Phase B: clarifying questions from verified gaps ONLY (no rawText, no spans)
  const remainingAfterVerify = totalDeadline - now();
  if (
    !mergedAnalysis.isProjectRequest ||
    !hasAnyGaps(mergedAnalysis) ||
    remainingAfterVerify < PHASE_B_MIN_REMAINING_MS
  ) {
    return AnalyzeResponseSchema.parse({
      analysis: {
        ...mergedAnalysis,
        questions: [],
      },
      verificationMeta,
      source: 'live',
      phaseBStatus: 'skipped',
    });
  }

  const phaseBDeadline = Math.min(totalDeadline, now() + PHASE_B_BUDGET_MS);
  const phaseBResult = await runPhaseBCandidates({
    payloadInput: {
      projectType: request.projectType ?? mergedAnalysis.detectedProjectType,
      fields: mergedAnalysis.fields,
      checklist: mergedAnalysis.checklist,
      missingItems: mergedAnalysis.missingItems,
      ambiguousItems: mergedAnalysis.ambiguousItems,
      conflicts: mergedAnalysis.conflicts,
    },
    env,
    now,
    phaseBDeadline,
    groqPhaseB,
    geminiPhaseB,
  });

  return AnalyzeResponseSchema.parse({
    analysis: {
      ...mergedAnalysis,
      questions: phaseBResult.questions,
    },
    verificationMeta,
    source: 'live',
    phaseBStatus: phaseBResult.phaseBStatus,
  });
}

/**
 * Standalone Phase B retry pipeline for partial-success recovery.
 * Receives strictly verified structured gaps (no rawText, no spans).
 */
export async function runQuestionsPipeline(
  request: QuestionsRequest,
  deps?: PipelineDeps,
): Promise<QuestionsResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const groqPhaseB = deps?.callGroqPhaseB ?? callGroqPhaseB;
  const geminiPhaseB = deps?.callGeminiPhaseB ?? callGeminiPhaseB;

  const phaseBDeadline = now() + PHASE_B_BUDGET_MS;

  const result = await runPhaseBCandidates({
    payloadInput: {
      projectType: request.projectType,
      fields: request.fields,
      checklist: request.checklist,
      missingItems: request.missingItems,
      ambiguousItems: request.ambiguousItems,
      conflicts: request.conflicts,
    },
    env,
    now,
    phaseBDeadline,
    groqPhaseB,
    geminiPhaseB,
  });

  return QuestionsResponseSchema.parse(result);
}
