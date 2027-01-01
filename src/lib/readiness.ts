/**
 * Deterministic Readiness % selector — pure TypeScript, zero React imports.
 *
 * Non-negotiable invariants:
 * - `isProjectRequest === false` ALWAYS returns `score: 0`.
 * - ONLY `origin === 'quote'` or `origin === 'user_override'` count as confirmed
 *   (`fields` also require non-empty `value`; `checklist` also requires
 *   `status !== 'needs_review'` and `!excluded`).
 * - `needs_review` ("Unverified") and `ai_suggestion` are strictly excluded
 *   from confirmed counts and score uplift until confirmed by the user.
 */
import { FIELD_LABELS } from './constants';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  FieldKey,
  MissingItem,
  ProjectType,
} from './contracts';
import { hasOpenEndedBudget } from './scope-clash';

export const BUDGET_CEILING_GAP_ID = 'missing-budget-ceiling';

export type ReadinessTone = 'verified' | 'unverified' | 'clash';

export function getReadinessTone(score: number): ReadinessTone {
  if (score >= 75) return 'verified';
  if (score >= 40) return 'unverified';
  return 'clash';
}

export interface ActiveGapsOptions {
  dismissedGapIds?: readonly string[];
}

export interface ReadinessBreakdown {
  score: number;
  confirmedFields: number;
  totalFields: number;
  confirmedChecklist: number;
  totalChecklist: number;
  openBlockers: number;
  conflictCount: number;
  unverifiedCount: number;
  missingCount: number;
}

/**
 * Field importance weights summing to 100.
 * Critical scoping fields (`goal`, `deliverables`, `budget`, `timeline`,
 * `platform`) carry higher weight than supporting context fields.
 */
const FIELD_WEIGHTS: Record<FieldKey, number> = {
  goal: 15,
  deliverables: 15,
  budget: 15,
  timeline: 15,
  platform: 15,
  audience: 9,
  tech_stack: 8,
  constraints: 8,
};

const TOTAL_FIELD_WEIGHT = Object.values(FIELD_WEIGHTS).reduce(
  (sum, weight) => sum + weight,
  0,
);

const FIELD_SHARE = 0.8;
const CHECKLIST_SHARE = 0.2;
const BLOCKER_MISSING_PENALTY = 4;
const BLOCKER_CONFLICT_PENALTY = 12;
const WARNING_CONFLICT_PENALTY = 6;

export function isConfirmedOrigin(origin: string): boolean {
  return origin === 'quote' || origin === 'user_override';
}

export function hasNonEmptyValue(
  value: string | null | undefined,
): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Pure single-source-of-truth resolver check shared by Readiness, export graph,
 * and WhatsApp/Email copy templates.
 *
 * Unconfirmed free-text replies (`needs_confirmation`) and dismissed questions
 * NEVER count as resolved.
 */
export function isQuestionResolved(question: ClarifyingQuestion): boolean {
  if (question.dismissed) return false;

  const status = question.responseStatus;
  if (status === 'needs_confirmation') return false;

  if (status === 'answered_option') {
    return (
      question.selectedOptionId !== null &&
      question.options.some((opt) => opt.id === question.selectedOptionId)
    );
  }

  if (status === 'answered_custom') {
    return (
      hasNonEmptyValue(question.clientResponse) ||
      hasNonEmptyValue(question.resolvedValue)
    );
  }

  // Legacy shape (no explicit responseStatus): resolved only via a selected option.
  return question.selectedOptionId !== null;
}

export function hasUnresolvedGaps(analysis: {
  readonly fields: ReadonlyArray<
    Pick<BriefAnalysis['fields'][number], 'origin'> & {
      value?: string | null;
      hasValue?: boolean;
    }
  >;
  readonly checklist: ReadonlyArray<
    Pick<BriefAnalysis['checklist'][number], 'origin' | 'status' | 'excluded'>
  >;
  readonly missingItems: ReadonlyArray<unknown>;
  readonly ambiguousItems: ReadonlyArray<unknown>;
  readonly conflicts: ReadonlyArray<unknown>;
}): boolean {
  return (
    analysis.missingItems.length > 0 ||
    analysis.ambiguousItems.length > 0 ||
    analysis.conflicts.length > 0 ||
    analysis.fields.some((field) => {
      if (!isConfirmedOrigin(field.origin)) return true;
      if (typeof field.hasValue === 'boolean') return !field.hasValue;
      return !hasNonEmptyValue(field.value);
    }) ||
    analysis.checklist.some(
      (item) =>
        !item.excluded &&
        (!isConfirmedOrigin(item.origin) || item.status !== 'confirmed'),
    )
  );
}

/**
 * Keep the historical records for evidence links, expose only outstanding work.
 * Honors `settledGapIds` from answered questions and user `dismissedGapIds`.
 */
export function activeGaps(
  analysis: BriefAnalysis,
  options?: ActiveGapsOptions,
): BriefAnalysis {
  const dismissed = new Set(options?.dismissedGapIds ?? []);
  const settled = new Set(
    analysis.questions
      .filter(isQuestionResolved)
      .flatMap((q) => q.settledGapIds ?? q.linkedGapIds),
  );
  const isSuppressed = (id: string) => settled.has(id) || dismissed.has(id);

  const confirmed = new Set(
    analysis.fields
      .filter((f) => hasNonEmptyValue(f.value) && isConfirmedOrigin(f.origin))
      .map((f) => String(f.key)),
  );
  const overriddenSpanIds = new Set(
    analysis.fields
      .filter((f) => f.origin === 'user_override' && hasNonEmptyValue(f.value))
      .flatMap((f) => f.spanIds),
  );
  const activeMissing = analysis.missingItems.filter(
    (m) => !isSuppressed(m.id) && !confirmed.has(m.field),
  );
  const suppressedFields = new Set(
    analysis.missingItems
      .filter((m) => isSuppressed(m.id))
      .map((m) => m.field),
  );

  // Surface any absent core field (counted in the 8-field Readiness denominator)
  // even if the LLM forgot to emit a `missingItems` row for it.
  // Use non-blocker severities so Readiness scores on existing samples stay unchanged.
  const missingFields = new Set(activeMissing.map((m) => m.field));
  const existingFieldKeys = new Set(analysis.fields.map((f) => String(f.key)));
  const synthesizedMissing: MissingItem[] = [];
  if (analysis.isProjectRequest) {
    for (const key of Object.keys(FIELD_WEIGHTS) as FieldKey[]) {
      const syntheticId = `missing-core-${key}`;
      if (
        confirmed.has(key) ||
        missingFields.has(key) ||
        suppressedFields.has(key) ||
        existingFieldKeys.has(key) ||
        isSuppressed(syntheticId)
      ) {
        continue;
      }
      synthesizedMissing.push({
        id: syntheticId,
        field: key,
        label: FIELD_LABELS[key],
        reason: 'Not specified in the brief yet.',
        severity:
          key === 'audience' || key === 'tech_stack' || key === 'constraints'
            ? 'info'
            : 'warning',
      });
    }

    // Open-ended lower-bound budget (e.g. "₹15,000+", "above ₹15,000") keeps
    // budget flexibility confirmed while tracking the revised upper ceiling as TBC.
    const confirmedBudget = analysis.fields.find(
      (f) =>
        f.key === 'budget' &&
        isConfirmedOrigin(f.origin) &&
        hasNonEmptyValue(f.value),
    );
    if (
      confirmedBudget &&
      hasOpenEndedBudget(confirmedBudget.value) &&
      !isSuppressed(BUDGET_CEILING_GAP_ID) &&
      !activeMissing.some((m) => m.id === BUDGET_CEILING_GAP_ID)
    ) {
      synthesizedMissing.push({
        id: BUDGET_CEILING_GAP_ID,
        field: 'budget_ceiling',
        label: 'Revised budget ceiling',
        reason: `Open-ended lower-bound budget (${confirmedBudget.value!.trim()}) confirmed — upper budget ceiling is TBC.`,
        severity: 'warning',
      });
    }
  }

  return {
    ...analysis,
    missingItems: [...activeMissing, ...synthesizedMissing],
    ambiguousItems: analysis.ambiguousItems.filter(
      (a) =>
        !isSuppressed(a.id) &&
        a.origin !== 'user_override' &&
        !(a.spanId !== null && overriddenSpanIds.has(a.spanId)),
    ),
    conflicts: analysis.conflicts.filter((c) => !isSuppressed(c.id)),
  };
}

export function uncoveredGaps(
  analysis: BriefAnalysis,
  options?: ActiveGapsOptions,
): BriefAnalysis {
  const active = activeGaps(analysis, options);
  const covered = new Set(
    analysis.questions
      .filter((q) => !isQuestionResolved(q))
      .flatMap((q) => q.linkedGapIds),
  );
  const uncovered = (item: { id: string }) => !covered.has(item.id);
  return {
    ...active,
    missingItems: active.missingItems.filter(uncovered),
    // Never promote an unmatched model quote into question context.
    ambiguousItems: active.ambiguousItems.filter(
      (item) =>
        uncovered(item) &&
        active.spans.some(
          (span) =>
            span.id === item.spanId && span.verificationStatus !== 'unverified',
        ),
    ),
    conflicts: active.conflicts.filter(uncovered),
    fields: active.fields.filter(
      (f) =>
        uncovered(f) &&
        (!isConfirmedOrigin(f.origin) || !hasNonEmptyValue(f.value)),
    ),
    checklist: active.checklist.filter(
      (c) =>
        !c.excluded &&
        uncovered(c) &&
        (!isConfirmedOrigin(c.origin) || c.status !== 'confirmed'),
    ),
  };
}

export function remainingSlots(analysis: BriefAnalysis): number {
  return Math.max(
    0,
    4 -
      analysis.questions.filter(
        (q) => !q.isCustom && !q.dismissed && !isQuestionResolved(q),
      ).length,
  );
}

/**
 * Deterministic convergence check for the **Brief Ready** state:
 * 1. Project request is true.
 * 2. Zero active conflicts.
 * 3. Zero pending conflicts awaiting user resolution.
 * 4. Zero active `blocker` or `warning` missing items and zero active ambiguous items.
 *    (Optional `info` missing items may remain skipped.)
 */
export function isBriefEstimateReady(
  analysis: BriefAnalysis,
  options?: ActiveGapsOptions,
): boolean {
  if (!analysis.isProjectRequest) return false;
  if ((analysis.pendingConflicts?.length ?? 0) > 0) return false;

  const active = activeGaps(analysis, options);
  if (active.conflicts.length > 0) return false;
  if (active.ambiguousItems.length > 0) return false;
  if (
    active.missingItems.some(
      (item) => item.severity === 'blocker' || item.severity === 'warning',
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Compute deterministic Readiness % and breakdown from a `BriefAnalysis`.
 */
export function computeReadiness(
  analysis: BriefAnalysis,
  projectType?: ProjectType | null,
  options?: ActiveGapsOptions,
): ReadinessBreakdown {
  // Reserved for future per-project-type weighting while keeping Phase 2 deterministic
  const _effectiveProjectType = projectType ?? analysis.detectedProjectType;
  void _effectiveProjectType;

  const active = activeGaps(analysis, options);
  const totalFields = Object.keys(FIELD_WEIGHTS).length;
  const confirmedFieldEntries = active.fields.filter(
    (field) => isConfirmedOrigin(field.origin) && hasNonEmptyValue(field.value),
  );
  const confirmedFields = new Set(confirmedFieldEntries.map((f) => f.key)).size;

  // Excluded checklist items are intentionally out of scope and excluded from the denominator.
  const activeChecklist = active.checklist.filter((item) => !item.excluded);
  const totalChecklist = activeChecklist.length;
  const confirmedChecklist = activeChecklist.filter(
    (item) => isConfirmedOrigin(item.origin) && item.status === 'confirmed',
  ).length;

  const conflictCount = active.conflicts.length;
  const missingCount = active.missingItems.length;

  const downgradedItemIds = new Set<string>();
  const overriddenItemIds = new Set<string>();
  for (const f of active.fields) {
    if (f.origin === 'needs_review') downgradedItemIds.add(f.id);
    if (f.origin === 'user_override') overriddenItemIds.add(f.id);
  }
  for (const c of activeChecklist) {
    if (c.origin === 'needs_review') downgradedItemIds.add(c.id);
    if (c.origin === 'user_override') overriddenItemIds.add(c.id);
  }
  for (const a of active.ambiguousItems) {
    if (a.origin === 'needs_review') downgradedItemIds.add(a.id);
    if (a.origin === 'user_override') overriddenItemIds.add(a.id);
  }
  const orphanUnverifiedSpanCount = active.spans.filter(
    (span) =>
      span.verificationStatus === 'unverified' &&
      !span.linkedItemIds.some(
        (id) => downgradedItemIds.has(id) || overriddenItemIds.has(id),
      ),
  ).length;
  const unverifiedCount = downgradedItemIds.size + orphanUnverifiedSpanCount;

  const openBlockers = active.missingItems.filter(
    (item) => item.severity === 'blocker',
  ).length;

  if (!active.isProjectRequest) {
    return {
      score: 0,
      confirmedFields,
      totalFields,
      confirmedChecklist,
      totalChecklist,
      openBlockers,
      conflictCount,
      unverifiedCount,
      missingCount,
    };
  }

  // Deduplicate confirmed fields by key so repeated entries cannot exceed 100%
  const confirmedKeys = new Set<FieldKey>();
  for (const field of confirmedFieldEntries) {
    confirmedKeys.add(field.key);
  }
  let confirmedFieldWeight = 0;
  for (const key of confirmedKeys) {
    confirmedFieldWeight += FIELD_WEIGHTS[key];
  }

  const fieldRatio = confirmedFieldWeight / TOTAL_FIELD_WEIGHT;
  const checklistRatio =
    totalChecklist > 0 ? confirmedChecklist / totalChecklist : 0;

  const baseScore =
    (FIELD_SHARE * fieldRatio + CHECKLIST_SHARE * checklistRatio) * 100;

  let conflictPenalty = 0;
  for (const conflict of active.conflicts) {
    if (conflict.severity === 'blocker') {
      conflictPenalty += BLOCKER_CONFLICT_PENALTY;
    } else if (conflict.severity === 'warning') {
      conflictPenalty += WARNING_CONFLICT_PENALTY;
    }
  }

  const missingPenalty = openBlockers * BLOCKER_MISSING_PENALTY;
  const score = Math.max(
    0,
    Math.min(100, Math.round(baseScore - missingPenalty - conflictPenalty)),
  );

  return {
    score,
    confirmedFields,
    totalFields,
    confirmedChecklist,
    totalChecklist,
    openBlockers,
    conflictCount,
    unverifiedCount,
    missingCount,
  };
}
