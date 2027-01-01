/**
 * Server-side timeout-budgeted orchestrator for BriefReady analysis and Phase B questions.
 *
 * Server-only: never import from client components.
 * Analysis shares a 30s deadline across extraction, verification, Prism and questions.
 * Standalone question refreshes have their own budget.
 */
import {
  makeUniqueId,
  normalizeText,
  PHASE_A_BUDGET_MS,
  PHASE_A_PRIMARY_MS,
  PHASE_A_SARVAM_FALLBACK_MS,
  PHASE_B_BUDGET_MS,
  PHASE_B_CANDIDATE_OVERHEAD_MS,
  PHASE_B_FALLBACK_MS,
  PHASE_B_MIN_REMAINING_MS,
  PHASE_B_PRIMARY_MS,
  PHASE_B_PRISM_RECHECK_RESERVE_MS,
  PRISM_TIMEOUT_MS,
  QUESTION_KIND_TAGS,
  SERVER_BUDGET_MS,
} from '@/lib/constants';
import {
  AnalyzeResponseSchema,
  QuestionsResponseSchema,
  type AmbiguousItem,
  type AnalyzePhaseEvent,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ApiError,
  type BriefField,
  type ChecklistItem,
  type ClarifyingQuestion,
  type ConflictItem,
  type OptionEffect,
  type PhaseAExtraction,
  type PhaseBQuestion,
  type PrismFlags,
  type QuestionKind,
  type QuestionsRequest,
  type QuestionsResponse,
  type SourceWarning,
  type Span,
  type VerificationMeta,
} from '@/lib/contracts';
import {
  BUDGET_CEILING_GAP_ID,
  hasUnresolvedGaps,
  isConfirmedOrigin,
} from '@/lib/readiness';
import {
  conflictsMatch,
  detectScopeClashes,
  hasOpenEndedBudget,
  isInstallmentBudgetText,
} from '@/lib/scope-clash';
import { verifyExtraction } from '@/lib/verifier';
import {
  getServerEnv,
  LlmProviderError,
  type LlmProvider,
  type ServerEnv,
} from './env';
import { callAdaptionPhaseA, callAdaptionPhaseB } from './llm-adaption';
import { callSarvamPhaseA, callSarvamPhaseB } from './llm-sarvam';
import {
  buildPhaseAMissedInfoRetryMessage,
  buildPhaseAUserMessage,
  buildPhaseBPayload,
  buildPhaseBPayloadFromQuestionsRequest,
  buildPhaseBUserMessage,
  PHASE_A_SYSTEM_PROMPT,
  PHASE_B_SYSTEM_PROMPT,
} from './prompts';
import {
  evaluatePhaseAPrism,
  evaluateReadyCheckPrism,
} from './sarvam-prism';

const MIN_CANDIDATE_BUDGET_MS = 1_500;
export const MIN_MISSED_INFO_RETRY_REMAINING_MS = 8_000;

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
  callSarvamPhaseA?: typeof callSarvamPhaseA;
  callSarvamPhaseB?: typeof callSarvamPhaseB;
  callAdaptionPhaseA?: typeof callAdaptionPhaseA;
  callAdaptionPhaseB?: typeof callAdaptionPhaseB;
  evaluatePhaseAPrism?: typeof evaluatePhaseAPrism;
}

export interface QuestionsPipelineDeps {
  env?: ServerEnv;
  now?: () => number;
  signal?: AbortSignal;
  callSarvamPhaseB?: typeof callSarvamPhaseB;
  callAdaptionPhaseB?: typeof callAdaptionPhaseB;
  evaluateReadyCheckPrism?: typeof evaluateReadyCheckPrism;
}

type PhaseACandidate = 'sarvam-primary' | 'sarvam-fallback' | 'adaption';
type PhaseBCandidate = 'sarvam-primary' | 'sarvam-fallback' | 'adaption';

function logPhaseBDiagnostic(event: string, meta: Record<string, unknown>): void {
  console.warn(`[BriefReady PhaseB] ${event}`, meta);
}

export function isAccountLevelAuthOrCreditError(err: LlmProviderError): boolean {
  return err.status === 401 || err.status === 402 || err.status === 403;
}

function makeCancelledError(phase: ApiError['phase']): PipelineError {
  return new PipelineError(504, {
    error: 'Analysis request was cancelled before completion.',
    code: 'timeout',
    retryable: true,
    phase,
  });
}

function mapExtractionFailure(
  errors: readonly LlmProviderError[],
  phase: 'phase_a' | 'update',
): PipelineError {
  const realErrors = errors.filter((e) => e.kind !== 'missing_key');
  const last = realErrors.length > 0 ? realErrors[realErrors.length - 1] : null;
  if (!last) {
    return new PipelineError(503, {
      error:
        'Analysis providers are currently unavailable. Please retry or continue with a manual brief.',
      code: 'provider_unavailable',
      retryable: true,
      phase,
    });
  }

  const retryable = !realErrors.every((e) => !e.retryable);

  switch (last.kind) {
    case 'rate_limit':
      return new PipelineError(429, {
        error:
          'Analysis service is temporarily rate-limited. Please retry in a moment.',
        code: 'rate_limited',
        retryable,
        phase,
      });
    case 'timeout':
      return new PipelineError(504, {
        error:
          'Analysis timed out before extraction finished. Please retry or shorten the message.',
        code: 'timeout',
        retryable,
        phase,
      });
    case 'bad_output':
      return new PipelineError(502, {
        error: 'The analysis model returned an unusable response. Please retry.',
        code: 'bad_output',
        retryable,
        phase,
      });
    case 'server_error':
    default:
      return new PipelineError(502, {
        error: 'Analysis provider failed while processing the brief. Please retry.',
        code: 'provider_unavailable',
        retryable,
        phase,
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

export function normalizeIdList(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      out.push(trimmed);
    }
  }
  return out;
}

export function normalizeNullableId(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeTag(rawTag: string, kind: QuestionKind): string {
  const trimmed = rawTag.trim().slice(0, 32);
  return trimmed.length > 0 ? trimmed : QUESTION_KIND_TAGS[kind];
}

function normalizeOptionEffects(
  rawEffects: PhaseBQuestion['options'][number]['effects'],
): OptionEffect[] | undefined {
  if (!rawEffects || rawEffects.length === 0) return undefined;
  const cleaned: OptionEffect[] = [];
  for (const effect of rawEffects) {
    const target = effect.target.trim();
    const value = effect.value.trim();
    if (!target || !value) continue;
    cleaned.push({
      target,
      action: effect.action,
      value,
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

interface NormalizePhaseBStats {
  received: number;
  kept: number;
  droppedEmptyPrompt: number;
  droppedInvalidOptions: number;
  droppedNoGapLink: number;
}

export function normalizePhaseBQuestions(
  rawQuestions: readonly PhaseBQuestion[],
  validGapIds: ReadonlySet<string>,
  options?: {
    maxQuestions?: number;
    suppressedGapIds?: ReadonlySet<string>;
    allowBudgetCurrencyLink?: boolean;
    gapAliases?: ReadonlyMap<string, string>;
    conflictGapIds?: ReadonlySet<string>;
    onStats?: (stats: NormalizePhaseBStats) => void;
  },
): ClarifyingQuestion[] {
  const maxQuestions = Math.min(4, Math.max(1, options?.maxQuestions ?? 4));
  const suppressed = options?.suppressedGapIds ?? new Set<string>();
  const gapAliases = options?.gapAliases;
  const conflictGapIds = options?.conflictGapIds;
  const normalized: ClarifyingQuestion[] = [];
  const usedQuestionIds = new Set(validGapIds);
  const canonicalGapByLower = new Map<string, string>();
  for (const id of validGapIds) {
    canonicalGapByLower.set(id.toLowerCase(), id);
  }
  if (gapAliases) {
    for (const [alias, canonical] of gapAliases) {
      if (!suppressed.has(canonical) && !canonicalGapByLower.has(alias.toLowerCase())) {
        canonicalGapByLower.set(alias.toLowerCase(), canonical);
      }
    }
  }
  if (options?.allowBudgetCurrencyLink) {
    canonicalGapByLower.set('budget', 'budget');
  }

  let droppedEmptyPrompt = 0;
  let droppedInvalidOptions = 0;
  let droppedNoGapLink = 0;

  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i];
    const prompt = q.prompt.trim();
    if (!prompt) {
      droppedEmptyPrompt++;
      continue;
    }

    const qId = makeUniqueId(q.id.trim() || `q-${i + 1}`, usedQuestionIds);

    const usedOptionIds = new Set<string>();
    const optionsList = q.options
      .map((opt, optIdx) => {
        const text = opt.text.trim();
        if (!text) return null;
        const optId = makeUniqueId(
          opt.id.trim() || `${qId}-${opt.label.toLowerCase()}-${optIdx + 1}`,
          usedOptionIds,
        );
        const effects = normalizeOptionEffects(opt.effects);
        return {
          id: optId,
          label: opt.label,
          text,
          ...(effects ? { effects } : {}),
        };
      })
      .filter((opt): opt is NonNullable<typeof opt> => opt !== null);

    if (
      optionsList.length !== 3 ||
      new Set(optionsList.map((option) => option.label)).size !== 3
    ) {
      droppedInvalidOptions++;
      continue;
    }

    const dedupedGapIds: string[] = [];
    const seenGapIds = new Set<string>();
    for (const rawGapId of q.linkedGapIds) {
      const gapId = rawGapId.trim();
      if (!gapId) continue;
      if (suppressed.has(gapId)) continue;
      const resolved =
        validGapIds.size === 0
          ? gapId
          : (canonicalGapByLower.get(gapId.toLowerCase()) ??
            (q.kind === 'currency' && gapId.toLowerCase() === 'budget'
              ? 'budget'
              : null));
      // Clash questions must link strictly to an active conflict ID.
      const canonical =
        resolved && q.kind === 'clash' && conflictGapIds
          ? (conflictGapIds.has(resolved) ? resolved : null)
          : resolved;
      if (
        canonical &&
        !suppressed.has(canonical) &&
        !seenGapIds.has(canonical)
      ) {
        seenGapIds.add(canonical);
        dedupedGapIds.push(canonical);
      }
    }
    if (dedupedGapIds.length === 0) {
      droppedNoGapLink++;
      continue;
    }

    const rank = Number.isInteger(q.rank) && q.rank > 0 ? q.rank : i + 1;

    // Intentionally omit `whyItMatters` and `option.impact` subtitles.
    normalized.push({
      id: qId,
      rank,
      prompt,
      kind: q.kind,
      tag: normalizeTag(q.tag, q.kind),
      linkedGapIds: dedupedGapIds,
      options: optionsList,
      selectedOptionId: null,
      resolvedValue: null,
    });
  }

  const stats: NormalizePhaseBStats = {
    received: rawQuestions.length,
    kept: normalized.length,
    droppedEmptyPrompt,
    droppedInvalidOptions,
    droppedNoGapLink,
  };
  options?.onStats?.(stats);

  if (
    !options?.onStats &&
    rawQuestions.length > 0 &&
    (droppedEmptyPrompt > 0 || droppedInvalidOptions > 0 || droppedNoGapLink > 0)
  ) {
    logPhaseBDiagnostic('normalized_drops', stats as unknown as Record<string, unknown>);
  }

  return normalized.sort((a, b) => a.rank - b.rank).slice(0, maxQuestions);
}

export function collectValidGapIds(input: {
  missingItems: readonly { id: string }[];
  ambiguousItems: readonly { id: string }[];
  conflicts: readonly { id: string }[];
  fields?: readonly { id?: string; key: string }[];
  checklist?: readonly { id: string }[];
  suppressedGapIds?: ReadonlySet<string>;
}): Set<string> {
  const suppressed = input.suppressedGapIds ?? new Set<string>();
  const ids = new Set<string>();
  for (const item of input.missingItems) {
    if (!suppressed.has(item.id)) ids.add(item.id);
  }
  for (const item of input.ambiguousItems) {
    if (!suppressed.has(item.id)) ids.add(item.id);
  }
  for (const item of input.conflicts) {
    if (!suppressed.has(item.id)) ids.add(item.id);
  }
  for (const item of input.fields ?? []) {
    if (item.id && !suppressed.has(item.id)) ids.add(item.id);
    if (!suppressed.has(item.key)) ids.add(item.key);
  }
  for (const item of input.checklist ?? []) {
    if (!suppressed.has(item.id)) ids.add(item.id);
  }
  return ids;
}

const EARLY_PHASE_RE = /\b(?:prototype|wireframe|mockup|figma|design|phase\s*1|mvp|beta|alpha|demo)\b/i;
const LATER_PHASE_RE = /\b(?:production|full\s+launch|go[\s-]?live|phase\s*2|v2|final\s+launch)\b/i;

function getTimelinePhase(text: string): 'early' | 'late' | null {
  if (EARLY_PHASE_RE.test(text)) return 'early';
  if (LATER_PHASE_RE.test(text)) return 'late';
  return null;
}

/** Keep at most one extracted field per `key`; turn true contradictions into conflicts. */
export function deduplicateFieldsByKey(
  fields: PhaseAExtraction['fields'],
  spans: PhaseAExtraction['spans'],
  conflicts: PhaseAExtraction['conflicts'],
  usedEntityIds: Set<string>,
): { fields: PhaseAExtraction['fields']; conflicts: PhaseAExtraction['conflicts'] } {
  const quoteBySpan = new Map(spans.map((s) => [s.id, s.quote]));
  const byKey = new Map<string, number>();
  const outFields: PhaseAExtraction['fields'] = [];
  const outConflicts = conflicts.map((cf) => ({
    ...cf,
    rawClaims: cf.rawClaims.map((rc) => ({ ...rc })),
  }));
  const claimFor = (f: PhaseAExtraction['fields'][number]) => {
    const spanId = f.spanIds.find((id) => quoteBySpan.has(id)) ?? null;
    return { claim: (spanId ? quoteBySpan.get(spanId) : null) ?? f.value?.trim() ?? '', spanId };
  };
  const norm = (val: string | null) => (val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  for (const field of fields) {
    const idx = byKey.get(field.key);
    if (idx === undefined) {
      byKey.set(field.key, outFields.length);
      outFields.push({ ...field, spanIds: [...field.spanIds] });
      continue;
    }

    const prev = outFields[idx];
    const spanIds = Array.from(new Set([...prev.spanIds, ...field.spanIds]));
    const currencyConfirmed =
      field.key !== 'budget'
        ? prev.currencyConfirmed
        : prev.currencyConfirmed === false || field.currencyConfirmed === false
          ? false
          : (prev.currencyConfirmed ?? field.currencyConfirmed);

    if (!norm(field.value) || norm(prev.value) === norm(field.value)) {
      outFields[idx] = { ...prev, spanIds, currencyConfirmed };
      continue;
    }
    if (!norm(prev.value)) {
      outFields[idx] = { ...field, id: prev.id, spanIds, currencyConfirmed };
      continue;
    }

    const claimA = claimFor(prev);
    const claimB = claimFor(field);
    const textA = `${prev.label} ${prev.value ?? ''} ${claimA.claim}`;
    const textB = `${field.label} ${field.value ?? ''} ${claimB.claim}`;

    if (field.key === 'budget') {
      const aInst = isInstallmentBudgetText(textA);
      const bInst = isInstallmentBudgetText(textB);
      if (aInst !== bInst) {
        const total = aInst ? field : prev;
        outFields[idx] = { ...total, id: prev.id, spanIds, currencyConfirmed: total.currencyConfirmed };
        continue;
      }
    }

    if (field.key === 'timeline') {
      const aPhase = getTimelinePhase(textA);
      const bPhase = getTimelinePhase(textB);
      if (aPhase && bPhase && aPhase !== bPhase) {
        const ordered = aPhase === 'early' ? [prev.value!.trim(), field.value!.trim()] : [field.value!.trim(), prev.value!.trim()];
        const origin =
          prev.origin === 'quote' && field.origin === 'quote'
            ? 'quote'
            : prev.origin === 'needs_review' || field.origin === 'needs_review'
              ? 'needs_review'
              : prev.origin;
        outFields[idx] = { ...prev, value: ordered.join('; '), origin, spanIds };
        continue;
      }
    }

    const rawClaims = [claimA, claimB].filter((c) => c.claim.length > 0);
    const candidate: PhaseAExtraction['conflicts'][number] = {
      id: makeUniqueId(`cf-dup-${field.key}`, usedEntityIds),
      type: field.key === 'budget' ? 'budget_vs_scope' : 'other',
      title: field.key === 'budget' ? 'Conflicting Budget Figures' : `Conflicting ${prev.label} Values`,
      summary: `Brief mentions two conflicting ${prev.label.toLowerCase()} values (${prev.value} and ${field.value}). Confirm which one is active.`,
      rawClaims,
      severity: 'blocker',
    };
    if (rawClaims.length >= 2 && !outConflicts.some((cf) => conflictsMatch(cf, candidate))) {
      outConflicts.push(candidate);
    }
    outFields[idx] = {
      ...prev,
      origin: prev.origin === 'quote' ? 'needs_review' : prev.origin,
      spanIds,
      currencyConfirmed,
    };
  }

  return { fields: outFields, conflicts: outConflicts };
}

/**
 * Recompute span verification counts after merging retry spans.
 */
export function recomputeVerificationMeta(
  base: VerificationMeta,
  spans: readonly Span[],
): VerificationMeta {
  return {
    ...base,
    totalSpans: spans.length,
    exactCount: spans.filter((s) => s.verificationStatus === 'exact').length,
    normalizedCount: spans.filter((s) => s.verificationStatus === 'normalized')
      .length,
    unverifiedCount: spans.filter((s) => s.verificationStatus === 'unverified')
      .length,
  };
}

/**
 * Shared sanitization for Phase A and Update extractions (spans, fields,
 * checklist, ambiguousItems, conflicts, and per-key field deduplication).
 */
export function normalizeCoreExtraction(input: {
  spans: PhaseAExtraction['spans'];
  fields: PhaseAExtraction['fields'];
  checklist: PhaseAExtraction['checklist'];
  ambiguousItems: PhaseAExtraction['ambiguousItems'];
  conflicts: PhaseAExtraction['conflicts'];
}): {
  spans: PhaseAExtraction['spans'];
  fields: PhaseAExtraction['fields'];
  checklist: PhaseAExtraction['checklist'];
  ambiguousItems: PhaseAExtraction['ambiguousItems'];
  conflicts: PhaseAExtraction['conflicts'];
  usedEntityIds: Set<string>;
} {
  const usedSpanIds = new Set<string>();
  const spans = input.spans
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

  const usedEntityIds = new Set<string>();
  const fields = input.fields
    .filter((f) => f.id.trim().length > 0 && f.label.trim().length > 0)
    .map((f) => ({
      ...f,
      id: makeUniqueId(f.id, usedEntityIds),
      label: f.label.trim(),
      value: f.value !== null && f.value.trim().length === 0 ? null : f.value,
      spanIds: normalizeIdList(f.spanIds),
      currencyConfirmed:
        typeof f.currencyConfirmed === 'boolean' ? f.currencyConfirmed : null,
    }));

  const checklist = input.checklist
    .filter(
      (c) =>
        c.id.trim().length > 0 &&
        c.label.trim().length > 0 &&
        c.category.trim().length > 0,
    )
    .map((c) => ({
      ...c,
      id: makeUniqueId(c.id, usedEntityIds),
      label: c.label.trim(),
      category: c.category.trim(),
      spanIds: normalizeIdList(c.spanIds),
    }));

  const ambiguousItems = input.ambiguousItems
    .filter((a) => a.id.trim().length > 0 && a.term.trim().length > 0)
    .map((a) => ({
      ...a,
      id: makeUniqueId(a.id, usedEntityIds),
      term: a.term.trim(),
      reason: a.reason.trim() || 'Wording is ambiguous and needs clarification.',
      spanId: normalizeNullableId(a.spanId),
    }));

  const conflicts = input.conflicts
    .filter(
      (cf) =>
        cf.id.trim().length > 0 &&
        cf.title.trim().length > 0 &&
        cf.summary.trim().length > 0,
    )
    .map((cf) => ({
      ...cf,
      id: makeUniqueId(cf.id, usedEntityIds),
      title: cf.title.trim(),
      summary: cf.summary.trim(),
      rawClaims: cf.rawClaims
        .filter((rc) => rc.claim.trim().length > 0)
        .map((rc) => ({
          claim: rc.claim.trim(),
          spanId: normalizeNullableId(rc.spanId),
        })),
    }));

  const deduped = deduplicateFieldsByKey(fields, spans, conflicts, usedEntityIds);
  return {
    spans,
    fields: deduped.fields,
    checklist,
    ambiguousItems,
    conflicts: deduped.conflicts,
    usedEntityIds,
  };
}

/**
 * Sanitize raw Phase A LLM output so empty strings or duplicate IDs cannot
 * crash strict domain schema validation (`AnalyzeResponseSchema.parse()`).
 * Preserves non-empty verbatim `quote` text intact for exact verification.
 */
function normalizePhaseAExtraction(
  extraction: PhaseAExtraction,
): PhaseAExtraction {
  const core = normalizeCoreExtraction(extraction);
  const missingItems = extraction.missingItems
    .filter(
      (m) =>
        m.id.trim().length > 0 &&
        m.field.trim().length > 0 &&
        m.label.trim().length > 0,
    )
    .map((m) => ({
      ...m,
      id: makeUniqueId(m.id, core.usedEntityIds),
      field: m.field.trim(),
      label: m.label.trim(),
      reason: m.reason.trim() || 'Not specified in the brief.',
    }));

  return {
    ...extraction,
    spans: core.spans,
    fields: core.fields,
    checklist: core.checklist,
    missingItems,
    ambiguousItems: core.ambiguousItems,
    conflicts: core.conflicts,
  };
}

/**
 * Strip `currencyConfirmed: null` so BriefField (`currencyConfirmed?: boolean`) validates cleanly.
 */
export function sanitizeVerifiedFields(fields: readonly BriefField[]): BriefField[] {
  return fields.map((field) => {
    const rawFlag = (field as { currencyConfirmed?: boolean | null })
      .currencyConfirmed;
    const base: BriefField = {
      id: field.id,
      key: field.key,
      label: field.label,
      value: field.value,
      origin: field.origin,
      spanIds: [...field.spanIds],
    };
    if (typeof rawFlag === 'boolean') {
      base.currencyConfirmed = rawFlag;
    }
    return base;
  });
}

/**
 * Ensure budget fields carry `(currency TBC)` + `currencyConfirmed: false`
 * when Prism explicitly finds no currency symbol/word in the budget quote.
 * Never invents a currency.
 */
export function applyCurrencyExplicitFlag(
  fields: readonly BriefField[],
  currencyExplicit: boolean | null,
): BriefField[] {
  if (currencyExplicit !== false) return [...fields];
  return fields.map((field) => {
    if (field.key !== 'budget' || !field.value) return field;
    const alreadyTbc = field.value.toLowerCase().includes('currency tbc');
    return {
      ...field,
      currencyConfirmed: false,
      value: alreadyTbc ? field.value : `${field.value} (currency TBC)`,
    };
  });
}

/**
 * Merge ONLY newly verified additions from a single `missed_info` retry
 * into attempt-1 verified results. Attempt-1 verified facts are NEVER discarded.
 */
export function mergeVerifiedAdditions(
  base: {
    spans: readonly Span[];
    fields: readonly BriefField[];
    checklist: readonly ChecklistItem[];
    ambiguousItems: readonly AmbiguousItem[];
    conflicts: readonly ConflictItem[];
  },
  retry: {
    spans: readonly Span[];
    fields: readonly BriefField[];
    checklist: readonly ChecklistItem[];
    ambiguousItems: readonly AmbiguousItem[];
    conflicts: readonly ConflictItem[];
  },
): {
  spans: Span[];
  fields: BriefField[];
  checklist: ChecklistItem[];
  ambiguousItems: AmbiguousItem[];
  conflicts: ConflictItem[];
  addedCount: number;
  retrySpanIdMap: Map<string, string>;
} {
  const spans: Span[] = base.spans.map((s) => ({ ...s }));
  const fields: BriefField[] = base.fields.map((f) => ({ ...f, spanIds: [...f.spanIds] }));
  const checklist: ChecklistItem[] = base.checklist.map((c) => ({
    ...c,
    spanIds: [...c.spanIds],
  }));
  const ambiguousItems: AmbiguousItem[] = base.ambiguousItems.map((a) => ({ ...a }));
  const conflicts: ConflictItem[] = base.conflicts.map((cf) => ({
    ...cf,
    rawClaims: cf.rawClaims.map((rc) => ({ ...rc })),
  }));

  const usedSpanIds = new Set(spans.map((s) => s.id));
  const usedEntityIds = new Set<string>([
    ...fields.map((f) => f.id),
    ...checklist.map((c) => c.id),
    ...ambiguousItems.map((a) => a.id),
    ...conflicts.map((cf) => cf.id),
  ]);

  const retrySpanIdMap = new Map<string, string>();
  const verifiedRetrySpanIds = new Set<string>();

  for (const s of retry.spans) {
    if (s.verificationStatus === 'unverified') continue;
    const key = normalizeText(s.quote);
    const existing = spans.find((sp) => normalizeText(sp.quote) === key);
    if (existing) {
      retrySpanIdMap.set(s.id, existing.id);
      if (existing.verificationStatus !== 'unverified') {
        verifiedRetrySpanIds.add(s.id);
      }
      continue;
    }
    const newId = makeUniqueId(s.id, usedSpanIds);
    retrySpanIdMap.set(s.id, newId);
    verifiedRetrySpanIds.add(s.id);
    spans.push({ ...s, id: newId });
  }

  const remapSpanIds = (ids: readonly string[]): string[] =>
    ids
      .map((id) => retrySpanIdMap.get(id))
      .filter((id): id is string => typeof id === 'string');

  let addedCount = 0;

  const existingFieldKeys = new Set(
    fields
      .filter((f) => f.value !== null && f.value.trim().length > 0)
      .map((f) => f.key),
  );
  for (const f of retry.fields) {
    if (f.origin !== 'quote' || !f.value || f.value.trim().length === 0) continue;
    if (existingFieldKeys.has(f.key)) continue;
    if (!f.spanIds.some((id) => verifiedRetrySpanIds.has(id))) continue;
    const newId = makeUniqueId(f.id, usedEntityIds);
    existingFieldKeys.add(f.key);
    fields.push({
      ...f,
      id: newId,
      spanIds: remapSpanIds(f.spanIds),
    });
    addedCount++;
  }

  const existingChecklistLabels = new Set(
    checklist.map((c) => normalizeText(c.label)),
  );
  for (const c of retry.checklist) {
    if (c.origin !== 'quote') continue;
    const key = normalizeText(c.label);
    if (existingChecklistLabels.has(key)) continue;
    if (!c.spanIds.some((id) => verifiedRetrySpanIds.has(id))) continue;
    const newId = makeUniqueId(c.id, usedEntityIds);
    existingChecklistLabels.add(key);
    checklist.push({
      ...c,
      id: newId,
      spanIds: remapSpanIds(c.spanIds),
    });
    addedCount++;
  }

  const existingAmbiguousTerms = new Set(
    ambiguousItems.map((a) => normalizeText(a.term)),
  );
  for (const a of retry.ambiguousItems) {
    if (a.origin !== 'quote' || !a.spanId || !verifiedRetrySpanIds.has(a.spanId)) {
      continue;
    }
    const key = normalizeText(a.term);
    if (existingAmbiguousTerms.has(key)) continue;
    const newId = makeUniqueId(a.id, usedEntityIds);
    existingAmbiguousTerms.add(key);
    ambiguousItems.push({
      ...a,
      id: newId,
      spanId: retrySpanIdMap.get(a.spanId) ?? null,
    });
    addedCount++;
  }

  for (const cf of retry.conflicts) {
    if (conflicts.some((existing) => conflictsMatch(existing, cf))) continue;
    const newId = makeUniqueId(cf.id, usedEntityIds);
    conflicts.push({
      ...cf,
      id: newId,
      rawClaims: cf.rawClaims.map((rc) => ({
        ...rc,
        spanId:
          rc.spanId !== null ? (retrySpanIdMap.get(rc.spanId) ?? null) : null,
      })),
    });
    addedCount++;
  }

  return { spans, fields, checklist, ambiguousItems, conflicts, addedCount, retrySpanIdMap };
}

function isEmptyProjectExtraction(extraction: PhaseAExtraction): boolean {
  return (
    extraction.isProjectRequest &&
    extraction.fields.length === 0 &&
    extraction.checklist.length === 0 &&
    extraction.missingItems.length === 0 &&
    extraction.ambiguousItems.length === 0 &&
    extraction.conflicts.length === 0
  );
}

export async function runExtraction<T>(options: {
  env: ServerEnv;
  now: () => number;
  signal?: AbortSignal;
  phaseADeadline: number;
  phase?: 'phase_a' | 'update';
  systemPrompt: string;
  userMessage: string;
  sarvamPhaseA: (input: Parameters<typeof callSarvamPhaseA>[0]) => Promise<T>;
  adaptionPhaseA: (input: Parameters<typeof callAdaptionPhaseA>[0]) => Promise<T>;
  normalize: (raw: T) => T;
  unusable: (extraction: T) => boolean;
}): Promise<T> {
  const {
    env,
    now,
    signal,
    phaseADeadline,
    phase = 'phase_a',
    sarvamPhaseA,
    adaptionPhaseA,
    systemPrompt,
    userMessage,
  } = options;

  const candidates: PhaseACandidate[] = [
    ...(env.sarvamApiKey
      ? (['sarvam-primary', 'sarvam-fallback'] as const)
      : []),
    ...(env.adaptionApiKey ? (['adaption'] as const) : []),
  ];

  const errors: LlmProviderError[] = [];
  let skipSarvamFallback = false;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      throw makeCancelledError(phase);
    }

    const candidate = candidates[i];
    if (candidate === 'sarvam-fallback' && skipSarvamFallback) {
      continue;
    }

    const provider: LlmProvider = candidate.startsWith('sarvam')
      ? 'sarvam'
      : 'adaption';
    const remainingPhaseA = phaseADeadline - now();
    if (remainingPhaseA < MIN_CANDIDATE_BUDGET_MS) {
      if (errors.length === 0) {
        errors.push(
          new LlmProviderError({
            provider,
            kind: 'timeout',
            retryable: true,
            status: null,
            message: 'Extraction budget exhausted.',
          }),
        );
      }
      break;
    }

    const hasMore = i < candidates.length - 1;
    const candidateCap =
      candidate === 'sarvam-primary'
        ? PHASE_A_PRIMARY_MS
        : PHASE_A_SARVAM_FALLBACK_MS;
    const timeoutMs = hasMore
      ? Math.min(remainingPhaseA, candidateCap)
      : remainingPhaseA;

    try {
      let rawExtraction: T;
      if (candidate === 'sarvam-primary' || candidate === 'sarvam-fallback') {
        rawExtraction = await sarvamPhaseA({
          systemPrompt,
          userMessage,
          model:
            candidate === 'sarvam-primary'
              ? env.sarvamPrimaryModel
              : env.sarvamFallbackModel,
          timeoutMs,
          signal,
          apiKey: env.sarvamApiKey,
        });
      } else {
        rawExtraction = await adaptionPhaseA({
          systemPrompt,
          userMessage,
          model: env.adaptionModel,
          timeoutMs,
          signal,
          apiKey: env.adaptionApiKey,
        });
      }

      const extraction = options.normalize(rawExtraction);

      if (options.unusable(extraction)) {
        errors.push(
          new LlmProviderError({
            provider,
            kind: 'bad_output',
            retryable: true,
            status: null,
            message: 'Extraction returned no structured items for a project request.',
          }),
        );
        continue;
      }

      return extraction;
    } catch (err) {
      if (signal?.aborted) {
        throw makeCancelledError(phase);
      }
      const providerErr = toProviderError(err, provider);
      if (
        candidate === 'sarvam-primary' &&
        isAccountLevelAuthOrCreditError(providerErr)
      ) {
        // Shared SARVAM_API_KEY: jump straight to Adaption on auth/credits failure.
        skipSarvamFallback = true;
      }
      errors.push(providerErr);
    }
  }

  throw mapExtractionFailure(errors, phase);
}

function hasCurrencyTbcBudget(
  fields: ReadonlyArray<{ key: string; value?: string | null; currencyConfirmed?: boolean }>,
): boolean {
  return fields.some(
    (f) =>
      f.key === 'budget' &&
      (f.currencyConfirmed === false ||
        (typeof f.value === 'string' &&
          f.value.toLowerCase().includes('currency tbc'))),
  );
}

function getConfirmedOpenEndedBudgetValue(
  fields: ReadonlyArray<{ key: string; value?: string | null; origin: string }>,
): string | null {
  const field = fields.find(
    (f) =>
      f.key === 'budget' &&
      isConfirmedOrigin(f.origin) &&
      hasOpenEndedBudget(f.value),
  );
  return field?.value?.trim() || null;
}

function withOpenEndedBudgetGap<
  T extends {
    id: string;
    field: string;
    label: string;
    reason: string;
    severity: 'info' | 'warning' | 'blocker';
  },
>(
  missingItems: readonly T[],
  fields: ReadonlyArray<{ key: string; value?: string | null; origin: string }>,
  suppressedGapIds: ReadonlySet<string>,
): Array<
  | T
  | {
      id: string;
      field: string;
      label: string;
      reason: string;
      severity: 'warning';
    }
> {
  if (
    suppressedGapIds.has(BUDGET_CEILING_GAP_ID) ||
    missingItems.some((m) => m.id === BUDGET_CEILING_GAP_ID)
  ) {
    return [...missingItems];
  }
  const openEndedValue = getConfirmedOpenEndedBudgetValue(fields);
  if (!openEndedValue) return [...missingItems];
  return [
    ...missingItems,
    {
      id: BUDGET_CEILING_GAP_ID,
      field: 'budget_ceiling',
      label: 'Revised budget ceiling',
      reason: `Open-ended lower-bound budget (${openEndedValue}) confirmed — upper budget ceiling is TBC.`,
      severity: 'warning',
    },
  ];
}

async function runPhaseBCandidates(options: {
  payloadInput: Parameters<typeof buildPhaseBPayload>[0];
  env: ServerEnv;
  now: () => number;
  signal?: AbortSignal;
  phaseBDeadline: number;
  standalone?: boolean;
  sarvamPhaseB: typeof callSarvamPhaseB;
  adaptionPhaseB: typeof callAdaptionPhaseB;
}): Promise<{ questions: ClarifyingQuestion[]; phaseBStatus: QuestionsResponse['phaseBStatus'] }> {
  const {
    payloadInput,
    env,
    now,
    signal,
    phaseBDeadline,
    standalone = false,
    sarvamPhaseB,
    adaptionPhaseB,
  } = options;

  const suppressedGapIds = new Set([
    ...(payloadInput.dismissedGapIds ?? []),
    ...(payloadInput.settledGapIds ?? []),
  ]);
  const currencyTbc = hasCurrencyTbcBudget(payloadInput.fields);
  const activeMissing = payloadInput.missingItems.filter(
    (m) => !suppressedGapIds.has(m.id),
  );
  const activeAmbiguous = payloadInput.ambiguousItems.filter(
    (a) => !suppressedGapIds.has(a.id),
  );
  const activeConflicts = payloadInput.conflicts.filter(
    (c) => !suppressedGapIds.has(c.id),
  );

  const hasActiveGaps =
    currencyTbc ||
    activeMissing.length > 0 ||
    activeAmbiguous.length > 0 ||
    activeConflicts.length > 0;

  if (!hasActiveGaps || signal?.aborted) {
    return { questions: [], phaseBStatus: 'skipped' };
  }

  const payload = buildPhaseBPayload(payloadInput);
  const userMessage = buildPhaseBUserMessage(payload);
  const validGapIds = collectValidGapIds({
    ...payloadInput,
    missingItems: activeMissing,
    ambiguousItems: activeAmbiguous,
    conflicts: activeConflicts,
    suppressedGapIds,
  });

  // Deterministic field-name -> missingItem.id and unambiguous conflict.type -> conflict.id
  // aliases so minor LLM ID drift maps cleanly instead of dropping valid questions.
  const gapAliases = new Map<string, string>();
  for (const m of activeMissing) {
    const fieldKey = m.field.trim().toLowerCase();
    if (fieldKey && !gapAliases.has(fieldKey)) {
      gapAliases.set(fieldKey, m.id);
    }
  }
  const conflictGapIds = new Set(activeConflicts.map((c) => c.id));
  const conflictTypeCounts = new Map<string, number>();
  for (const c of activeConflicts) {
    const typeKey = c.type.trim().toLowerCase();
    if (typeKey) {
      conflictTypeCounts.set(typeKey, (conflictTypeCounts.get(typeKey) ?? 0) + 1);
    }
  }
  for (const c of activeConflicts) {
    const typeKey = c.type.trim().toLowerCase();
    if (typeKey && conflictTypeCounts.get(typeKey) === 1 && !gapAliases.has(typeKey)) {
      gapAliases.set(typeKey, c.id);
    }
  }

  const candidates: PhaseBCandidate[] = [
    ...(env.sarvamApiKey
      ? (['sarvam-primary', 'sarvam-fallback'] as const)
      : []),
    ...(env.adaptionApiKey ? (['adaption'] as const) : []),
  ];

  let skipSarvamFallback = false;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      return { questions: [], phaseBStatus: 'skipped' };
    }

    const candidate = candidates[i];
    if (candidate === 'sarvam-fallback' && skipSarvamFallback) {
      continue;
    }

    const provider: LlmProvider = candidate.startsWith('sarvam')
      ? 'sarvam'
      : 'adaption';
    const model =
      candidate === 'sarvam-primary'
        ? env.sarvamPrimaryModel
        : candidate === 'sarvam-fallback'
          ? env.sarvamFallbackModel
          : env.adaptionModel;

    const remainingCandidates = candidates
      .slice(i + 1)
      .filter((c) => !(c === 'sarvam-fallback' && skipSarvamFallback));
    const hasMore = remainingCandidates.length > 0;
    const reserveMs =
      remainingCandidates.length *
      (MIN_CANDIDATE_BUDGET_MS + PHASE_B_CANDIDATE_OVERHEAD_MS);

    const remainingPhaseB = phaseBDeadline - now();
    if (remainingPhaseB < MIN_CANDIDATE_BUDGET_MS) {
      logPhaseBDiagnostic('budget_exhausted', {
        candidate,
        provider,
        model,
        remainingMs: remainingPhaseB,
        remainingCandidatesCount: remainingCandidates.length,
        reserveMs,
        standalone,
      });
      break;
    }

    const cap =
      candidate === 'sarvam-primary'
        ? PHASE_B_PRIMARY_MS
        : candidate === 'sarvam-fallback'
          ? PHASE_B_FALLBACK_MS
          : remainingPhaseB;

    // Reserve MIN_CANDIDATE_BUDGET_MS + overhead per remaining hop when possible.
    const timeoutMs = hasMore
      ? Math.max(
          MIN_CANDIDATE_BUDGET_MS,
          Math.min(cap, remainingPhaseB - reserveMs),
        )
      : remainingPhaseB;

    const attemptStart = now();
    try {
      let rawQuestions: readonly PhaseBQuestion[];
      if (candidate === 'sarvam-primary' || candidate === 'sarvam-fallback') {
        const result = await sarvamPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model,
          timeoutMs,
          signal,
          apiKey: env.sarvamApiKey,
        });
        rawQuestions = result.questions;
      } else {
        const result = await adaptionPhaseB({
          systemPrompt: PHASE_B_SYSTEM_PROMPT,
          userMessage,
          model,
          timeoutMs,
          signal,
          apiKey: env.adaptionApiKey,
        });
        rawQuestions = result.questions;
      }

      let normStats: NormalizePhaseBStats = {
        received: rawQuestions.length,
        kept: 0,
        droppedEmptyPrompt: 0,
        droppedInvalidOptions: 0,
        droppedNoGapLink: 0,
      };
      const questions = normalizePhaseBQuestions(rawQuestions, validGapIds, {
        maxQuestions: payloadInput.maxQuestions,
        suppressedGapIds,
        allowBudgetCurrencyLink: currencyTbc,
        gapAliases,
        conflictGapIds,
        onStats: (stats) => {
          normStats = stats;
        },
      });
      if (questions.length === 0) {
        logPhaseBDiagnostic('empty_after_normalize', {
          candidate,
          provider,
          model,
          standalone,
          outcome: rawQuestions.length === 0 ? 'empty_response' : 'all_rejected',
          rawCount: rawQuestions.length,
          droppedEmptyPrompt: normStats.droppedEmptyPrompt,
          droppedInvalidOptions: normStats.droppedInvalidOptions,
          droppedNoGapLink: normStats.droppedNoGapLink,
          elapsedMs: Math.max(0, now() - attemptStart),
          activeMissing: activeMissing.length,
          activeAmbiguous: activeAmbiguous.length,
          activeConflicts: activeConflicts.length,
          currencyTbc,
        });
        continue;
      }

      return {
        questions,
        phaseBStatus: 'ok',
      };
    } catch (err) {
      if (signal?.aborted) {
        return { questions: [], phaseBStatus: 'skipped' };
      }
      const providerErr = toProviderError(err, provider);
      if (
        candidate === 'sarvam-primary' &&
        isAccountLevelAuthOrCreditError(providerErr)
      ) {
        // Shared SARVAM_API_KEY: jump straight to Adaption on auth/credits failure.
        skipSarvamFallback = true;
      }
      logPhaseBDiagnostic('candidate_failed', {
        candidate,
        provider,
        model,
        kind: providerErr.kind,
        status: providerErr.status,
        retryable: providerErr.retryable,
        message: providerErr.message,
        timeoutMs,
        elapsedMs: Math.max(0, now() - attemptStart),
        remainingMs: remainingPhaseB,
        standalone,
      });
    }
  }

  // Active gaps exist, so any exit without questions is an honest failure (never falsely 'skipped').
  return {
    questions: [],
    phaseBStatus: 'failed',
  };
}

function parseAnalyzeResponseOrThrow(payload: unknown): AnalyzeResponse {
  const parsed = AnalyzeResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PipelineError(502, {
      error: 'The analysis model returned an unusable response. Please retry.',
      code: 'bad_output',
      retryable: true,
      phase: 'phase_a',
    });
  }
  return parsed.data;
}

/**
 * Full BriefReady Phase A analysis pipeline:
 * Phase A (glm5.3-flash → sarvam-105b → Adaption)
 * → deterministic Verify + Scope-Clash (<50ms)
 * → sarvam-prism (<=1.5s, fail-safe: currency_explicit + missed_info with max 1 targeted retry if >=8s left)
 * → Phase B (state-aware, PII-masked structured brief state, up to 18s within the 30s deadline).
 */
export async function runAnalyzePipeline(
  request: AnalyzeRequest,
  deps?: PipelineDeps,
): Promise<AnalyzeResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const signal = deps?.signal;
  const sarvamPhaseA = deps?.callSarvamPhaseA ?? callSarvamPhaseA;
  const sarvamPhaseB = deps?.callSarvamPhaseB ?? callSarvamPhaseB;
  const adaptionPhaseA = deps?.callAdaptionPhaseA ?? callAdaptionPhaseA;
  const adaptionPhaseB = deps?.callAdaptionPhaseB ?? callAdaptionPhaseB;
  const runPrismPhaseA = deps?.evaluatePhaseAPrism ?? evaluatePhaseAPrism;

  const startMs = now();
  const totalDeadline = startMs + SERVER_BUDGET_MS;
  const phaseADeadline = Math.min(totalDeadline, startMs + PHASE_A_BUDGET_MS);

  // Phase A: structured fact & verbatim-quote extraction
  deps?.onPhase?.({ type: 'phase', phase: 'extracting' });
  const extraction = await runExtraction<PhaseAExtraction>({
    userMessage: buildPhaseAUserMessage(request.rawText, request.projectType),
    systemPrompt: PHASE_A_SYSTEM_PROMPT,
    normalize: normalizePhaseAExtraction,
    unusable: isEmptyProjectExtraction,
    env,
    now,
    signal,
    phaseADeadline,
    phase: 'phase_a',
    sarvamPhaseA,
    adaptionPhaseA,
  });

  // Deterministic quote verification & Scope-Clash rules (<50ms, zero tokens)
  deps?.onPhase?.({ type: 'phase', phase: 'verifying' });
  const verified = verifyExtraction(extraction, request.rawText);
  let spans = verified.analysis.spans;
  let fields = sanitizeVerifiedFields(verified.analysis.fields);
  let checklist = verified.analysis.checklist;
  let ambiguousItems = verified.analysis.ambiguousItems;
  let conflicts = verified.analysis.conflicts;
  const missingItems = verified.analysis.missingItems;
  let verificationMeta = verified.verificationMeta;

  // sarvam-prism (<= 1.5s, strictly fail-safe): check currency_explicit + missed_info
  let prismFlags: PrismFlags = {
    available: false,
    missedInfo: false,
    missedInfoScore: null,
    currencyExplicit: null,
    retriedForMissedInfo: false,
    tentativeSpanIds: [],
    correctionSpanIds: [],
  };
  let sourceWarning: SourceWarning | null = null;

  if (verified.analysis.isProjectRequest && !signal?.aborted) {
    const budgetQuotes = fields
      .filter((f) => f.key === 'budget')
      .flatMap((f) =>
        f.spanIds
          .map((id) => spans.find((s) => s.id === id)?.quote ?? null)
          .filter((q): q is string => typeof q === 'string'),
      );

    const prismTimeoutMs = Math.min(
      PRISM_TIMEOUT_MS,
      Math.max(0, totalDeadline - now()),
    );
    const prism = await runPrismPhaseA({
      maskedBrief: request.rawText,
      extractedSummary: {
        fields: fields.map((f) => ({ key: f.key, value: f.value })),
        checklist: checklist.map((c) => ({ label: c.label, excluded: c.excluded })),
        ambiguousTerms: ambiguousItems.map((a) => a.term),
        missingFields: missingItems.map((m) => m.field),
      },
      budgetQuotes,
      apiKey: env.sarvamApiKey,
      model: env.sarvamPrismModel,
      timeoutMs: prismTimeoutMs,
      signal,
    });

    prismFlags = {
      available: prism.available,
      missedInfo: prism.missedInfoFlagged,
      missedInfoScore: prism.missedInfoScore,
      currencyExplicit: prism.currencyExplicit,
      retriedForMissedInfo: false,
      tentativeSpanIds: [],
      correctionSpanIds: [],
    };

    // Negative currency_explicit -> NO retry; keep (currency TBC)
    fields = applyCurrencyExplicitFlag(fields, prism.currencyExplicit);

    // missed_info >= 0.75 -> max 1 targeted retry ONLY if >= 8s budget remains
    if (prism.missedInfoFlagged) {
      const remainingMs = totalDeadline - now();
      if (remainingMs >= MIN_MISSED_INFO_RETRY_REMAINING_MS && !signal?.aborted) {
        prismFlags.retriedForMissedInfo = true;
        const retryDeadline = Math.min(
          totalDeadline - PHASE_B_MIN_REMAINING_MS,
          now() + PHASE_A_SARVAM_FALLBACK_MS,
        );
        try {
          const retryExtraction = await runExtraction<PhaseAExtraction>({
            userMessage: buildPhaseAMissedInfoRetryMessage(
              request.rawText,
              request.projectType,
              {
                fields: fields.map((f) => ({ key: f.key, value: f.value })),
                checklist: checklist.map((c) => ({ label: c.label })),
                ambiguousTerms: ambiguousItems.map((a) => a.term),
                missingFields: missingItems.map((m) => m.field),
              },
            ),
            systemPrompt: PHASE_A_SYSTEM_PROMPT,
            normalize: normalizePhaseAExtraction,
            unusable: () => false,
            env,
            now,
            signal,
            phaseADeadline: retryDeadline,
            phase: 'phase_a',
            sarvamPhaseA,
            adaptionPhaseA,
          });

          const retryVerified = verifyExtraction(retryExtraction, request.rawText);
          const merged = mergeVerifiedAdditions(
            { spans, fields, checklist, ambiguousItems, conflicts },
            {
              spans: retryVerified.analysis.spans,
              fields: sanitizeVerifiedFields(retryVerified.analysis.fields),
              checklist: retryVerified.analysis.checklist,
              ambiguousItems: retryVerified.analysis.ambiguousItems,
              conflicts: retryVerified.analysis.conflicts,
            },
          );
          spans = merged.spans;
          fields = applyCurrencyExplicitFlag(merged.fields, prism.currencyExplicit);
          checklist = merged.checklist;
          ambiguousItems = merged.ambiguousItems;
          conflicts = merged.conflicts;

          if (merged.addedCount === 0) {
            sourceWarning = {
              kind: 'missed_info',
              message:
                'Some details in this brief may not have been extracted. Please review the source text.',
              dismissed: false,
            };
          } else {
            // Re-check Prism once only if Phase B retains at least its 8s reserve.
            const recheckTimeout = Math.min(
              PRISM_TIMEOUT_MS,
              Math.max(0, totalDeadline - now() - PHASE_B_PRISM_RECHECK_RESERVE_MS),
            );
            if (recheckTimeout >= 500) {
              const recheck = await runPrismPhaseA({
                maskedBrief: request.rawText,
                extractedSummary: {
                  fields: fields.map((f) => ({ key: f.key, value: f.value })),
                  checklist: checklist.map((c) => ({
                    label: c.label,
                    excluded: c.excluded,
                  })),
                  ambiguousTerms: ambiguousItems.map((a) => a.term),
                  missingFields: missingItems.map((m) => m.field),
                },
                budgetQuotes,
                apiKey: env.sarvamApiKey,
                model: env.sarvamPrismModel,
                timeoutMs: recheckTimeout,
                signal,
              });
              prismFlags.missedInfo = recheck.missedInfoFlagged;
              prismFlags.missedInfoScore = recheck.missedInfoScore;
              if (recheck.missedInfoFlagged) {
                sourceWarning = {
                  kind: 'missed_info',
                  message:
                    'Some details in this brief may still be missing. Please review the source text.',
                  dismissed: false,
                };
              }
            }
          }

          verificationMeta = recomputeVerificationMeta(verificationMeta, spans);
        } catch {
          // Never discard attempt-1 verified facts on retry error.
          sourceWarning = {
            kind: 'missed_info',
            message:
              'Some details in this brief may not have been extracted. Please review the source text.',
            dismissed: false,
          };
        }
      } else {
        sourceWarning = {
          kind: 'missed_info',
          message:
            'Some details in this brief may not have been extracted (tight time budget). Please review the source text.',
          dismissed: false,
        };
      }
    }
  }

  const clashResult = detectScopeClashes({
    analyzedText: request.rawText,
    spans,
    fields,
    checklist,
    existingConflicts: conflicts,
  });

  const mergedAnalysis = {
    isProjectRequest: verified.analysis.isProjectRequest,
    detectedProjectType: verified.analysis.detectedProjectType,
    spans,
    ambiguousItems,
    missingItems,
    fields,
    checklist,
    questions: [] as ClarifyingQuestion[],
    conflicts: clashResult.conflicts,
  };
  verificationMeta = {
    ...verificationMeta,
    clashRuleCount: clashResult.clashRuleCount,
  };

  // Phase B: state-aware clarifying questions (PII-masked structured brief state; zero raw chat/spans/rawClaims)
  const remainingAfterVerify = totalDeadline - now();
  const hasGaps =
    hasUnresolvedGaps(mergedAnalysis) ||
    hasCurrencyTbcBudget(fields) ||
    getConfirmedOpenEndedBudgetValue(fields) !== null;
  if (signal?.aborted || !mergedAnalysis.isProjectRequest || !hasGaps) {
    return parseAnalyzeResponseOrThrow({
      analysis: {
        ...mergedAnalysis,
        questions: [],
      },
      verificationMeta,
      source: 'live',
      phaseBStatus: 'skipped',
      sourceWarning,
      prismFlags,
    });
  }
  if (remainingAfterVerify < PHASE_B_MIN_REMAINING_MS) {
    logPhaseBDiagnostic('skipped_insufficient_budget', {
      remainingMs: remainingAfterVerify,
      minRequiredMs: PHASE_B_MIN_REMAINING_MS,
    });
    return parseAnalyzeResponseOrThrow({
      analysis: {
        ...mergedAnalysis,
        questions: [],
      },
      verificationMeta,
      source: 'live',
      phaseBStatus: 'failed',
      sourceWarning,
      prismFlags,
    });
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
      hasGaps,
    },
  });

  const phaseBDeadline = Math.min(totalDeadline, now() + PHASE_B_BUDGET_MS);
  const phaseBResult = await runPhaseBCandidates({
    payloadInput: {
      projectType: request.projectType ?? mergedAnalysis.detectedProjectType,
      fields: mergedAnalysis.fields,
      checklist: mergedAnalysis.checklist,
      missingItems: withOpenEndedBudgetGap(
        mergedAnalysis.missingItems,
        mergedAnalysis.fields,
        new Set(),
      ),
      ambiguousItems: mergedAnalysis.ambiguousItems,
      conflicts: mergedAnalysis.conflicts,
    },
    env,
    now,
    signal,
    phaseBDeadline,
    sarvamPhaseB,
    adaptionPhaseB,
  });

  return parseAnalyzeResponseOrThrow({
    analysis: {
      ...mergedAnalysis,
      questions: phaseBResult.questions,
    },
    verificationMeta,
    source: 'live',
    phaseBStatus: phaseBResult.phaseBStatus,
    sourceWarning,
    prismFlags,
  });
}

/**
 * State-aware Phase B follow-up questions & Ready Check pipeline (`POST /api/questions`).
 * Accepts ONLY PII-masked structured brief state (zero raw chat text, spans, or rawClaims).
 */
export async function runQuestionsPipeline(
  request: QuestionsRequest,
  deps?: QuestionsPipelineDeps,
): Promise<QuestionsResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const signal = deps?.signal;
  const sarvamPhaseB = deps?.callSarvamPhaseB ?? callSarvamPhaseB;
  const adaptionPhaseB = deps?.callAdaptionPhaseB ?? callAdaptionPhaseB;
  const runReadyCheck = deps?.evaluateReadyCheckPrism ?? evaluateReadyCheckPrism;

  const suppressed = new Set([
    ...request.dismissedGapIds,
    ...(request.settledGapIds ?? []),
  ]);

  const activeConflicts = request.conflicts.filter((c) => !suppressed.has(c.id));
  const activeAmbiguous = request.ambiguousItems.filter(
    (a) => !suppressed.has(a.id),
  );
  const activeMissing = withOpenEndedBudgetGap(
    request.missingItems.filter((m) => !suppressed.has(m.id)),
    request.fields,
    suppressed,
  );
  const activeBlockerOrWarningMissing = activeMissing.filter(
    (m) => m.severity === 'blocker' || m.severity === 'warning',
  );
  const currencyTbc = hasCurrencyTbcBudget(request.fields);
  const pendingCount = request.pendingConflictCount ?? 0;

  if (pendingCount > 0) {
    return QuestionsResponseSchema.parse({
      questions: [],
      phaseBStatus: 'skipped',
      loopStatus: 'open',
      readyNote: 'Resolve pending conflicts before marking this brief ready.',
    });
  }

  const needsQuestions =
    activeConflicts.length > 0 ||
    activeAmbiguous.length > 0 ||
    activeBlockerOrWarningMissing.length > 0 ||
    currencyTbc;

  if (!needsQuestions) {
    // Run fail-safe Prism ready_check before declaring Ready.
    const readyCheck = await runReadyCheck({
      structuredState: buildPhaseBPayloadFromQuestionsRequest(request) as unknown as Record<
        string,
        unknown
      >,
      apiKey: env.sarvamApiKey,
      model: env.sarvamPrismModel,
      timeoutMs: PRISM_TIMEOUT_MS,
      signal,
    });

    if (readyCheck.ready === false) {
      return QuestionsResponseSchema.parse({
        questions: [],
        phaseBStatus: 'ok',
        loopStatus: 'open',
        readyNote:
          'A quick review is recommended before finalizing an estimate — check for unconfirmed details or constraints.',
      });
    }

    return QuestionsResponseSchema.parse({
      questions: [],
      phaseBStatus: 'skipped',
      loopStatus: 'ready',
      readyNote: null,
    });
  }

  const phaseBDeadline = now() + PHASE_B_BUDGET_MS;
  const result = await runPhaseBCandidates({
    payloadInput: {
      projectType: request.projectType,
      fields: request.fields,
      checklist: request.checklist,
      missingItems: activeMissing,
      ambiguousItems: activeAmbiguous,
      conflicts: activeConflicts,
      dismissedGapIds: request.dismissedGapIds,
      askedGapIds: request.askedGapIds,
      settledGapIds: request.settledGapIds,
      maxQuestions: request.maxQuestions,
    },
    env,
    now,
    signal,
    phaseBDeadline,
    standalone: true,
    sarvamPhaseB,
    adaptionPhaseB,
  });

  return QuestionsResponseSchema.parse({
    questions: result.questions,
    phaseBStatus: result.phaseBStatus,
    loopStatus: 'open',
    readyNote:
      result.phaseBStatus === 'failed'
        ? 'Could not generate follow-up questions right now. Please retry.'
        : null,
  });
}
