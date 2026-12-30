/**
 * Deterministic Readiness % selector — pure TypeScript, zero React imports.
 *
 * Non-negotiable invariants:
 * - `isProjectRequest === false` ALWAYS returns `score: 0`.
 * - ONLY `origin === 'quote'` or `origin === 'user_override'` count as confirmed
 *   (`fields` also require non-empty `value`; `checklist` also requires
 *   `status !== 'needs_review'`).
 * - `needs_review` ("Unverified") and `ai_suggestion` are strictly excluded
 *   from confirmed counts and score uplift until confirmed by the user.
 */
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  FieldKey,
  ProjectType,
} from './contracts';

export type ReadinessTone = 'verified' | 'unverified' | 'clash';

export function getReadinessTone(score: number): ReadinessTone {
  if (score >= 75) return 'verified';
  if (score >= 40) return 'unverified';
  return 'clash';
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

export function hasNonEmptyValue(value: string | null | undefined): value is string {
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
    Pick<BriefAnalysis['checklist'][number], 'origin' | 'status'>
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
        !isConfirmedOrigin(item.origin) || item.status !== 'confirmed',
    )
  );
}

/**
 * Compute deterministic Readiness % and breakdown from a `BriefAnalysis`.
 */
export function computeReadiness(
  analysis: BriefAnalysis,
  projectType?: ProjectType | null,
): ReadinessBreakdown {
  // Reserved for future per-project-type weighting while keeping Phase 2 deterministic
  const _effectiveProjectType = projectType ?? analysis.detectedProjectType;
  void _effectiveProjectType;

  const totalFields = analysis.fields.length;
  const confirmedFieldEntries = analysis.fields.filter(
    (field) => isConfirmedOrigin(field.origin) && hasNonEmptyValue(field.value),
  );
  const confirmedFields = confirmedFieldEntries.length;

  const totalChecklist = analysis.checklist.length;
  const confirmedChecklist = analysis.checklist.filter(
    (item) => isConfirmedOrigin(item.origin) && item.status === 'confirmed',
  ).length;

  const conflictCount = analysis.conflicts.length;
  const missingCount = analysis.missingItems.length;

  const downgradedItemIds = new Set<string>();
  const overriddenItemIds = new Set<string>();
  for (const f of analysis.fields) {
    if (f.origin === 'needs_review') downgradedItemIds.add(f.id);
    if (f.origin === 'user_override') overriddenItemIds.add(f.id);
  }
  for (const c of analysis.checklist) {
    if (c.origin === 'needs_review') downgradedItemIds.add(c.id);
    if (c.origin === 'user_override') overriddenItemIds.add(c.id);
  }
  for (const a of analysis.ambiguousItems) {
    if (a.origin === 'needs_review') downgradedItemIds.add(a.id);
    if (a.origin === 'user_override') overriddenItemIds.add(a.id);
  }
  const orphanUnverifiedSpanCount = analysis.spans.filter(
    (span) =>
      span.verificationStatus === 'unverified' &&
      !span.linkedItemIds.some(
        (id) => downgradedItemIds.has(id) || overriddenItemIds.has(id),
      ),
  ).length;
  const unverifiedCount = downgradedItemIds.size + orphanUnverifiedSpanCount;

  // Gap IDs resolved by a confirmed clarifying question answer (option or confirmed custom reply)
  const resolvedGapIds = new Set<string>();
  for (const question of analysis.questions) {
    if (isQuestionResolved(question)) {
      for (const gapId of question.linkedGapIds) {
        resolvedGapIds.add(gapId);
      }
    }
  }

  // Field keys explicitly overridden by the user
  const overriddenFieldKeys = new Set<string>();
  for (const field of analysis.fields) {
    if (field.origin === 'user_override' && hasNonEmptyValue(field.value)) {
      overriddenFieldKeys.add(field.key);
    }
  }

  const openBlockerItems = analysis.missingItems.filter(
    (item) =>
      item.severity === 'blocker' &&
      !resolvedGapIds.has(item.id) &&
      !overriddenFieldKeys.has(item.field),
  );
  const openBlockers = openBlockerItems.length;

  if (!analysis.isProjectRequest) {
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

  const baseScore = (FIELD_SHARE * fieldRatio + CHECKLIST_SHARE * checklistRatio) * 100;

  let conflictPenalty = 0;
  for (const conflict of analysis.conflicts) {
    if (resolvedGapIds.has(conflict.id)) continue;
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
