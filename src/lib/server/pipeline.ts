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
  type AnalyzePhaseEvent,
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
import { getServerEnv, LlmProviderError, type LlmProvider, type ServerEnv } from './env';
import { callAdaptionPhaseA, callAdaptionPhaseB } from './llm-adaption';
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
const PHASE_B_PRIMARY_CAP_MS = 4_500;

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
  signal?: AbortSignal;
  onPhase?: (event: AnalyzePhaseEvent) => void;
  callGroqPhaseA?: typeof callGroqPhaseA;
  callGroqPhaseB?: typeof callGroqPhaseB;
  callAdaptionPhaseA?: typeof callAdaptionPhaseA;
  callAdaptionPhaseB?: typeof callAdaptionPhaseB;
  callGeminiPhaseA?: typeof callGeminiPhaseA;
  callGeminiPhaseB?: typeof callGeminiPhaseB;
}

type PhaseACandidate =
  | 'adaption-primary'
  | 'adaption-fallback'
  | 'gemini'
  | 'groq-primary'
  | 'groq-fallback';
type PhaseBCandidate = 'adaption' | 'gemini' | 'groq-fallback';

function makeCancelledPhaseAError(): PipelineError {
  return new PipelineError(504, {
    error: 'Analysis request was cancelled before completion.',
    code: 'timeout',
    retryable: true,
    phase: 'phase_a',
  });
}

function mapPhaseAFailure(errors: readonly LlmProviderError[]): PipelineError {
  const realErrors = errors.filter((e) => e.kind !== 'missing_key');
  const last = realErrors.length > 0 ? realErrors[realErrors.length - 1] : null;
  if (!last) {
    return new PipelineError(503, {
      error: 'Analysis providers are currently unavailable. Please retry or continue with a manual brief.',
      code: 'provider_unavailable',
      retryable: true,
      phase: 'phase_a',
    });
  }

  const retryable = !realErrors.every((e) => !e.retryable);

  switch (last.kind) {
    case 'rate_limit':
      return new PipelineError(429, {
        error: 'Analysis service is temporarily rate-limited. Please retry in a moment.',
        code: 'rate_limited',
        retryable,
        phase: 'phase_a',
      });
    case 'timeout':
      return new PipelineError(504, {
        error: 'Analysis timed out before extraction finished. Please retry or shorten the brief.',
        code: 'timeout',
        retryable,
        phase: 'phase_a',
      });
    case 'bad_output':
      return new PipelineError(502, {
        error: 'The analysis model returned an unusable response. Please retry.',
        code: 'bad_output',
        retryable,
        phase: 'phase_a',
      });
    case 'server_error':
    default:
      return new PipelineError(502, {
        error: 'Analysis provider failed while processing the brief. Please retry.',
        code: 'provider_unavailable',
        retryable,
        phase: 'phase_a',
      });
  }
}

function toProviderError(
  err: unknown,
  provider: LlmProvider,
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

function makeUniqueId(rawId: string, used: Set<string>): string {
  const base = rawId.trim();
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix++;
  }
  const unique = `${base}-${suffix}`;
  used.add(unique);
  return unique;
}

function normalizeIdList(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      out.push(trimmed);
    }
  }
  return out;
}

function normalizeNullableId(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Sanitize raw Phase A LLM output so empty strings or duplicate IDs cannot
 * crash strict domain schema validation (`AnalyzeResponseSchema.parse()`).
 * Preserves non-empty verbatim `quote` text intact for exact verification.
 */
function normalizePhaseAExtraction(
  extraction: PhaseAExtraction,
): PhaseAExtraction {
  const usedSpanIds = new Set<string>();
  const spans = extraction.spans
    .filter((s) => s.id.trim().length > 0 && s.quote.trim().length > 0)
    .map((s) => ({
      ...s,
      id: makeUniqueId(s.id, usedSpanIds),
      offsetHint:
        s.offsetHint !== null && Number.isFinite(s.offsetHint) && s.offsetHint >= 0
          ? Math.floor(s.offsetHint)
          : null,
      linkedItemIds: normalizeIdList(s.linkedItemIds),
    }));

  const usedFieldIds = new Set<string>();
  const fields = extraction.fields
    .filter((f) => f.id.trim().length > 0 && f.label.trim().length > 0)
    .map((f) => ({
      ...f,
      id: makeUniqueId(f.id, usedFieldIds),
      label: f.label.trim(),
      value: f.value !== null && f.value.trim().length === 0 ? null : f.value,
      spanIds: normalizeIdList(f.spanIds),
    }));

  const usedChecklistIds = new Set<string>();
  const checklist = extraction.checklist
    .filter(
      (c) =>
        c.id.trim().length > 0 &&
        c.label.trim().length > 0 &&
        c.category.trim().length > 0,
    )
    .map((c) => ({
      ...c,
      id: makeUniqueId(c.id, usedChecklistIds),
      label: c.label.trim(),
      category: c.category.trim(),
      spanIds: normalizeIdList(c.spanIds),
    }));

  const usedMissingIds = new Set<string>();
  const missingItems = extraction.missingItems
    .filter(
      (m) =>
        m.id.trim().length > 0 &&
        m.field.trim().length > 0 &&
        m.label.trim().length > 0,
    )
    .map((m) => ({
      ...m,
      id: makeUniqueId(m.id, usedMissingIds),
      field: m.field.trim(),
      label: m.label.trim(),
      reason: m.reason.trim() || 'Not specified in the brief.',
    }));

  const usedAmbiguousIds = new Set<string>();
  const ambiguousItems = extraction.ambiguousItems
    .filter((a) => a.id.trim().length > 0 && a.term.trim().length > 0)
    .map((a) => ({
      ...a,
      id: makeUniqueId(a.id, usedAmbiguousIds),
      term: a.term.trim(),
      reason: a.reason.trim() || 'Wording is ambiguous and needs clarification.',
      spanId: normalizeNullableId(a.spanId),
    }));

  const usedConflictIds = new Set<string>();
  const conflicts = extraction.conflicts
    .filter(
      (cf) =>
        cf.id.trim().length > 0 &&
        cf.title.trim().length > 0 &&
        cf.summary.trim().length > 0,
    )
    .map((cf) => ({
      ...cf,
      id: makeUniqueId(cf.id, usedConflictIds),
      title: cf.title.trim(),
      summary: cf.summary.trim(),
      rawClaims: cf.rawClaims
        .filter((rc) => rc.claim.trim().length > 0)
        .map((rc) => ({
          claim: rc.claim.trim(),
          spanId: normalizeNullableId(rc.spanId),
        })),
    }));

  return {
    ...extraction,
    spans,
    fields,
    checklist,
    missingItems,
    ambiguousItems,
    conflicts,
  };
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
  signal?: AbortSignal;
  phaseADeadline: number;
  groqPhaseA: typeof callGroqPhaseA;
  adaptionPhaseA: typeof callAdaptionPhaseA;
  geminiPhaseA: typeof callGeminiPhaseA;
}): Promise<PhaseAExtraction> {
  const {
    request,
    env,
    now,
    signal,
    phaseADeadline,
    groqPhaseA,
    adaptionPhaseA,
    geminiPhaseA,
  } = options;
  const userMessage = buildPhaseAUserMessage(request.rawText, request.projectType);

  const isOverflow = request.rawText.length >= env.overflowChars;
  const adaptionCandidates: PhaseACandidate[] = env.adaptionApiKey
    ? ['adaption-primary', 'adaption-fallback']
    : [];
  const groqCandidates: PhaseACandidate[] = env.groqApiKey
    ? ['groq-primary', 'groq-fallback']
    : [];
  const geminiCandidates: PhaseACandidate[] = env.geminiApiKey ? ['gemini'] : [];

  const candidates: PhaseACandidate[] = isOverflow
    ? [...adaptionCandidates, ...geminiCandidates, ...groqCandidates]
    : [
        ...(env.groqApiKey ? (['groq-primary'] as const) : []),
        ...adaptionCandidates,
        ...(env.groqApiKey ? (['groq-fallback'] as const) : []),
        ...geminiCandidates,
      ];

  const errors: LlmProviderError[] = [];

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      throw makeCancelledPhaseAError();
    }

    const candidate = candidates[i];
    const provider: LlmProvider =
      candidate === 'gemini'
        ? 'gemini'
        : candidate.startsWith('adaption')
          ? 'adaption'
          : 'groq';
    const remainingPhaseA = phaseADeadline - now();
    if (remainingPhaseA < MIN_CANDIDATE_BUDGET_MS) {
      // Only record synthetic timeout when no real upstream error was captured.
      if (errors.length === 0) {
        errors.push(
          new LlmProviderError({
            provider,
            kind: 'timeout',
            retryable: true,
            status: null,
            message: 'Phase A budget exhausted.',
          }),
        );
      }
      break;
    }

    const hasMore = i < candidates.length - 1;
    const timeoutMs = hasMore
      ? Math.min(
          i === 0 ? PHASE_A_PRIMARY_MS : remainingPhaseA,
          Math.max(
            MIN_CANDIDATE_BUDGET_MS,
            i === 0 ? PHASE_A_PRIMARY_MS : Math.floor(remainingPhaseA / 2),
          ),
        )
      : remainingPhaseA;

    try {
      let rawExtraction: PhaseAExtraction;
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
        rawExtraction = await geminiPhaseA({
          systemPrompt: PHASE_A_SYSTEM_PROMPT,
          userMessage,
          model: env.geminiModel,
          timeoutMs,
          signal,
          apiKey: env.geminiApiKey,
        });
      } else if (
        candidate === 'adaption-primary' ||
        candidate === 'adaption-fallback'
      ) {
        if (!env.adaptionApiKey) {
          errors.push(
            new LlmProviderError({
              provider: 'adaption',
              kind: 'missing_key',
              retryable: false,
              status: null,
              message: 'Adaption API key is not configured.',
            }),
          );
          continue;
        }
        rawExtraction = await adaptionPhaseA({
          systemPrompt: PHASE_A_SYSTEM_PROMPT,
          userMessage,
          model:
            candidate === 'adaption-primary'
              ? env.adaptionPhaseAModel
              : env.adaptionPhaseAFallbackModel,
          timeoutMs,
          signal,
          apiKey: env.adaptionApiKey,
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
        const model = isPrimary ? env.groqPrimaryModel : env.groqFallbackModel;
        const reasoningEffort = model.includes('gpt-oss') ? 'low' : 'none';
        rawExtraction = await groqPhaseA({
          systemPrompt: PHASE_A_SYSTEM_PROMPT,
          userMessage,
          model,
          reasoningEffort,
          timeoutMs,
          signal,
          apiKey: env.groqApiKey,
        });
      }

      const extraction = normalizePhaseAExtraction(rawExtraction);

      // Guard against LLM shortcutting a real project request with empty arrays.
      if (isEmptyProjectExtraction(extraction)) {
        errors.push(
          new LlmProviderError({
            provider,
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
      if (signal?.aborted) {
        throw makeCancelledPhaseAError();
      }
      // Never retry a timed-out model; always rotate to the next candidate.
      errors.push(toProviderError(err, provider));
    }
  }

  throw mapPhaseAFailure(errors);
}

async function runPhaseBCandidates(options: {
  payloadInput: Parameters<typeof buildPhaseBPayload>[0];
  env: ServerEnv;
  now: () => number;
  signal?: AbortSignal;
  phaseBDeadline: number;
  groqPhaseB: typeof callGroqPhaseB;
  adaptionPhaseB: typeof callAdaptionPhaseB;
  geminiPhaseB: typeof callGeminiPhaseB;
}): Promise<QuestionsResponse> {
  const {
    payloadInput,
    env,
    now,
    signal,
    phaseBDeadline,
    groqPhaseB,
    adaptionPhaseB,
    geminiPhaseB,
  } = options;

  if (!hasAnyGaps(payloadInput) || signal?.aborted) {
    return { questions: [], phaseBStatus: 'skipped' };
  }

  const payload = buildPhaseBPayload(payloadInput);
  const userMessage = buildPhaseBUserMessage(payload);
  const validGapIds = collectValidGapIds(payloadInput);

  const candidates: PhaseBCandidate[] = [
    ...(env.adaptionApiKey ? (['adaption'] as const) : []),
    ...(env.geminiApiKey ? (['gemini'] as const) : []),
    ...(env.groqApiKey ? (['groq-fallback'] as const) : []),
  ];

  let attempted = false;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      break;
    }

    const candidate = candidates[i];
    const remainingPhaseB = phaseBDeadline - now();
    if (remainingPhaseB < MIN_CANDIDATE_BUDGET_MS) {
      break;
    }

    const hasMore = i < candidates.length - 1;
    const timeoutMs = hasMore
      ? Math.min(
          PHASE_B_PRIMARY_CAP_MS,
          remainingPhaseB,
          Math.max(MIN_CANDIDATE_BUDGET_MS, Math.floor(remainingPhaseB * 0.65)),
        )
      : remainingPhaseB;

    try {
      let rawQuestions: readonly PhaseBQuestion[];
      if (candidate === 'adaption') {
        if (!env.adaptionApiKey) continue;
        attempted = true;
        const result = await adaptionPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model: env.adaptionPhaseBModel,
          timeoutMs,
          signal,
          apiKey: env.adaptionApiKey,
        });
        rawQuestions = result.questions;
      } else if (candidate === 'gemini') {
        if (!env.geminiApiKey) continue;
        attempted = true;
        const result = await geminiPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model: env.geminiModel,
          timeoutMs,
          signal,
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
          timeoutMs,
          signal,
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
      if (signal?.aborted) {
        break;
      }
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
 * Phase A (Groq / Adaption / Gemini overflow) → deterministic Verify + Scope-Clash → Phase B (verified gaps only).
 */
export async function runAnalyzePipeline(
  request: AnalyzeRequest,
  deps?: PipelineDeps,
): Promise<AnalyzeResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const signal = deps?.signal;
  const groqPhaseA = deps?.callGroqPhaseA ?? callGroqPhaseA;
  const groqPhaseB = deps?.callGroqPhaseB ?? callGroqPhaseB;
  const adaptionPhaseA = deps?.callAdaptionPhaseA ?? callAdaptionPhaseA;
  const adaptionPhaseB = deps?.callAdaptionPhaseB ?? callAdaptionPhaseB;
  const geminiPhaseA = deps?.callGeminiPhaseA ?? callGeminiPhaseA;
  const geminiPhaseB = deps?.callGeminiPhaseB ?? callGeminiPhaseB;

  const startMs = now();
  const totalDeadline = startMs + SERVER_BUDGET_MS;
  const phaseADeadline = Math.min(totalDeadline, startMs + PHASE_A_BUDGET_MS);

  // Phase A: structured fact & verbatim-quote extraction
  deps?.onPhase?.({ type: 'phase', phase: 'extracting' });
  const extraction = await runPhaseACandidates({
    request,
    env,
    now,
    signal,
    phaseADeadline,
    groqPhaseA,
    adaptionPhaseA,
    geminiPhaseA,
  });

  // Deterministic quote verification & Scope-Clash rules (<50ms, zero tokens)
  deps?.onPhase?.({ type: 'phase', phase: 'verifying' });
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
    signal?.aborted ||
    !mergedAnalysis.isProjectRequest ||
    !hasAnyGaps(mergedAnalysis) ||
    remainingAfterVerify < PHASE_B_MIN_REMAINING_MS
  ) {
    const skippedParsed = AnalyzeResponseSchema.safeParse({
      analysis: {
        ...mergedAnalysis,
        questions: [],
      },
      verificationMeta,
      source: 'live',
      phaseBStatus: 'skipped',
    });
    if (!skippedParsed.success) {
      throw new PipelineError(502, {
        error: 'The analysis model returned an unusable response. Please retry.',
        code: 'bad_output',
        retryable: true,
        phase: 'phase_a',
      });
    }
    return skippedParsed.data;
  }

  deps?.onPhase?.({
    type: 'phase',
    phase: 'questions',
    summary: {
      verifiedQuotes:
        verificationMeta.exactCount + verificationMeta.normalizedCount,
      unverifiedQuotes: verificationMeta.unverifiedCount,
      clashCount: mergedAnalysis.conflicts.length,
      isProjectRequest: mergedAnalysis.isProjectRequest,
      hasGaps: hasAnyGaps(mergedAnalysis),
    },
  });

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
    signal,
    phaseBDeadline,
    groqPhaseB,
    adaptionPhaseB,
    geminiPhaseB,
  });

  const finalParsed = AnalyzeResponseSchema.safeParse({
    analysis: {
      ...mergedAnalysis,
      questions: phaseBResult.questions,
    },
    verificationMeta,
    source: 'live',
    phaseBStatus: phaseBResult.phaseBStatus,
  });
  if (!finalParsed.success) {
    throw new PipelineError(502, {
      error: 'The analysis model returned an unusable response. Please retry.',
      code: 'bad_output',
      retryable: true,
      phase: 'phase_a',
    });
  }
  return finalParsed.data;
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
  const signal = deps?.signal;
  const groqPhaseB = deps?.callGroqPhaseB ?? callGroqPhaseB;
  const adaptionPhaseB = deps?.callAdaptionPhaseB ?? callAdaptionPhaseB;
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
    signal,
    phaseBDeadline,
    groqPhaseB,
    adaptionPhaseB,
    geminiPhaseB,
  });

  const parsed = QuestionsResponseSchema.safeParse(result);
  if (!parsed.success) {
    return { questions: [], phaseBStatus: 'failed' };
  }
  return parsed.data;
}
