/**
 * Pure deterministic brief merge engine — zero React imports, zero LLM calls,
 * zero brute-force Hinglish regex dictionaries.
 *
 * Responsibilities:
 * - Apply staged option chips (`user_override`, including currency confirmation
 *   and checklist exclusions).
 * - Resolve concise copied-order shorthand replies (`"1B, 2A"`) strictly against
 *   `copiedQuestionsSnapshot` when unambiguous and options are unedited.
 * - Merge verified follow-up text deltas (`quote`), keeping `needs_review`
 *   uncredited and flagging exclusions (`excluded: true`) instead of deleting.
 * - Protect `user_override` and currently staged option chips: disagreements
 *   become `PendingConflict` items so neither side silently overwrites.
 * - Re-run deterministic `recheckClashes()` and `computeReadiness()`.
 */
import {
  FIELD_LABELS,
  isFieldKey,
  makeUniqueId,
  normalizeText,
} from './constants';
import type {
  AmbiguousItem,
  BriefAnalysis,
  BriefField,
  ChecklistItem,
  ClarifyingQuestion,
  ConflictItem,
  CopiedQuestionsSnapshot,
  FieldKey,
  OptionEffect,
  PendingConflict,
  QuestionOption,
  Span,
  TurnRecord,
  UpdateResponse,
} from './contracts';
import {
  BUDGET_CEILING_GAP_ID,
  computeReadiness,
  hasNonEmptyValue,
  isBriefEstimateReady,
  isConfirmedOrigin,
  isQuestionResolved,
  type ReadinessBreakdown,
} from './readiness';
import {
  conflictsMatch,
  hasOpenEndedBudget,
  recheckClashes,
} from './scope-clash';

function valuesDiffer(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeText(a ?? '') !== normalizeText(b ?? '');
}

function stripCurrencyTbc(value: string): string {
  return value.replace(/\s*\(currency\s+tbc\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

function ensureCurrencyTbc(value: string): string {
  if (/\(currency\s+tbc\)/i.test(value)) return value.trim();
  return `${value.trim()} (currency TBC)`;
}

function formatBudgetWithCurrency(
  currentValue: string | null,
  currencyCode: string,
  fallbackText?: string,
): string {
  const cleanCode = currencyCode.trim();
  const base = stripCurrencyTbc(currentValue ?? '');
  if (!base) return fallbackText?.trim() || cleanCode;
  if (base.toLowerCase().includes(cleanCode.toLowerCase())) {
    return base;
  }
  return `${base} (${cleanCode})`;
}

function isBudgetCeilingSettled(
  fields: readonly BriefField[],
  requireApplied: boolean,
  appliedCoreFields?: ReadonlySet<FieldKey>,
): boolean {
  if (requireApplied && !appliedCoreFields?.has('budget')) return false;
  const budgetField = fields.find((f) => f.key === 'budget');
  return Boolean(
    budgetField &&
      isConfirmedOrigin(budgetField.origin) &&
      hasNonEmptyValue(budgetField.value) &&
      !hasOpenEndedBudget(budgetField.value),
  );
}

function getCoreFieldForGap(
  gapId: string,
  missingItems: readonly BriefAnalysis['missingItems'][number][],
): FieldKey | null {
  if (gapId.startsWith('missing-core-')) {
    const candidate = gapId.slice('missing-core-'.length);
    return isFieldKey(candidate) ? candidate : null;
  }
  const missing = missingItems.find((m) => m.id === gapId);
  if (missing && isFieldKey(missing.field)) {
    return missing.field;
  }
  return null;
}

function computeSettledGapIdsForQuestion(params: {
  question: ClarifyingQuestion;
  fields: readonly BriefField[];
  missingItems: readonly BriefAnalysis['missingItems'][number][];
  ambiguousItems: readonly AmbiguousItem[];
  checklist: readonly ChecklistItem[];
  appliedCoreFields: ReadonlySet<FieldKey>;
  appliedChecklistIds: ReadonlySet<string>;
  currencyConfirmedByAction: boolean;
}): string[] {
  const {
    question,
    fields,
    missingItems,
    ambiguousItems,
    checklist,
    appliedCoreFields,
    appliedChecklistIds,
    currencyConfirmedByAction,
  } = params;
  const settled: string[] = [];
  for (const gapId of question.linkedGapIds) {
    const coreField = getCoreFieldForGap(gapId, missingItems);
    if (coreField !== null) {
      const fieldNow = fields.find((f) => f.key === coreField);
      if (
        appliedCoreFields.has(coreField) &&
        fieldNow &&
        isConfirmedOrigin(fieldNow.origin) &&
        hasNonEmptyValue(fieldNow.value)
      ) {
        settled.push(gapId);
      }
      continue;
    }

    if (gapId === BUDGET_CEILING_GAP_ID) {
      if (isBudgetCeilingSettled(fields, true, appliedCoreFields)) {
        settled.push(gapId);
      }
      continue;
    }

    if (ambiguousItems.some((a) => a.id === gapId)) {
      if (question.kind === 'currency') {
        const budgetField = fields.find((f) => f.key === 'budget');
        if (
          currencyConfirmedByAction ||
          budgetField?.currencyConfirmed === true
        ) {
          settled.push(gapId);
        }
        continue;
      }
      settled.push(gapId);
      continue;
    }

    if (checklist.some((c) => c.id === gapId)) {
      if (appliedChecklistIds.has(gapId)) {
        settled.push(gapId);
      }
      continue;
    }

    settled.push(gapId);
  }
  return Array.from(new Set(settled));
}

// ---------------------------------------------------------------------------
// Copied-Order Shorthand Resolver ("1B, 2A")
// ---------------------------------------------------------------------------

export interface ShorthandMatch {
  questionId: string;
  optionId: string;
  label: 'A' | 'B' | 'C';
  text: string;
  token?: string;
  start?: number;
  end?: number;
}

export interface ShorthandParseResult {
  matched: ShorthandMatch[];
  ambiguous: boolean;
}

const SHORTHAND_TOKEN_RE = /^\s*(\d+)\s*[\).:\-]?\s*([ABCabc])\s*$/;

function splitWithOffsets(
  input: string,
  separator: RegExp,
  baseOffset = 0,
): Array<{ raw: string; start: number; end: number }> {
  const result: Array<{ raw: string; start: number; end: number }> = [];
  const re = new RegExp(separator.source, separator.flags.includes('g') ? separator.flags : `${separator.flags}g`);
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    if (match.index > cursor) {
      const slice = input.slice(cursor, match.index);
      const lead = slice.length - slice.trimStart().length;
      const trail = slice.length - slice.trimEnd().length;
      const start = cursor + lead;
      const end = match.index - trail;
      if (end > start) {
        result.push({
          raw: input.slice(start, end),
          start: baseOffset + start,
          end: baseOffset + end,
        });
      }
    }
    cursor = match.index + match[0].length;
    if (match[0].length === 0) break;
  }
  if (cursor < input.length) {
    const slice = input.slice(cursor);
    const lead = slice.length - slice.trimStart().length;
    const trail = slice.length - slice.trimEnd().length;
    const start = cursor + lead;
    const end = input.length - trail;
    if (end > start) {
      result.push({
        raw: input.slice(start, end),
        start: baseOffset + start,
        end: baseOffset + end,
      });
    }
  }
  return result;
}

/**
 * Resolve concise client shorthand replies like `"1B, 2A"` or `"1) B; 2) A"`
 * strictly against the snapshot captured when WA/Email questions were copied.
 *
 * Returns `null` when the message is not pure shorthand (so natural sentences
 * go through `/api/update` instead).
 */
export function parseShorthandReplies(
  text: string,
  snapshot: CopiedQuestionsSnapshot | null | undefined,
  currentQuestions: readonly ClarifyingQuestion[],
): ShorthandParseResult | null {
  if (!snapshot || snapshot.items.length === 0) return null;

  if (!text.trim()) return null;

  // Reject messages that clearly look like normal prose.
  const rawParts = splitWithOffsets(text, /(?:[,;\n]+|\s+and\s+)/gi);

  if (rawParts.length === 0) return null;

  const pairs: Array<{
    index: number;
    label: 'A' | 'B' | 'C';
    token: string;
    start: number;
    end: number;
  }> = [];
  for (const part of rawParts) {
    // Allow space-separated tokens like "1B 2A" as well.
    const subParts = SHORTHAND_TOKEN_RE.test(part.raw)
      ? [part]
      : splitWithOffsets(part.raw, /\s+/g, part.start);
    for (const sub of subParts) {
      const m = SHORTHAND_TOKEN_RE.exec(sub.raw);
      if (!m) return null;
      const index = Number.parseInt(m[1], 10);
      const label = m[2].toUpperCase() as 'A' | 'B' | 'C';
      if (!Number.isFinite(index) || index <= 0) return null;
      pairs.push({ index, label, token: sub.raw, start: sub.start, end: sub.end });
    }
  }

  if (pairs.length === 0) return null;

  const snapshotByIndex = new Map(snapshot.items.map((item) => [item.index, item]));
  const questionById = new Map(currentQuestions.map((q) => [q.id, q]));
  const seenByIndex = new Map<number, 'A' | 'B' | 'C'>();
  const matched: ShorthandMatch[] = [];
  let ambiguous = false;

  for (const pair of pairs) {
    const prev = seenByIndex.get(pair.index);
    if (prev !== undefined) {
      if (prev !== pair.label) {
        ambiguous = true;
      }
      continue;
    }
    seenByIndex.set(pair.index, pair.label);

    const snapItem = snapshotByIndex.get(pair.index);
    if (!snapItem) {
      ambiguous = true;
      continue;
    }
    const snapOpt = snapItem.options.find((opt) => opt.label === pair.label);
    if (!snapOpt) {
      ambiguous = true;
      continue;
    }

    const currentQ = questionById.get(snapItem.questionId);
    if (!currentQ || currentQ.dismissed) {
      ambiguous = true;
      continue;
    }
    const currentOpt = currentQ.options.find((opt) => opt.id === snapOpt.optionId);
    if (
      !currentOpt ||
      currentOpt.label !== snapOpt.label ||
      normalizeText(currentOpt.text) !== normalizeText(snapOpt.text)
    ) {
      // Option was edited or removed after copy — refuse silent match.
      ambiguous = true;
      continue;
    }

    matched.push({
      questionId: currentQ.id,
      optionId: currentOpt.id,
      label: currentOpt.label,
      text: currentOpt.text,
      token: pair.token,
      start: pair.start,
      end: pair.end,
    });
  }

  if (ambiguous) {
    return { matched: [], ambiguous: true };
  }

  return { matched, ambiguous: false };
}

// ---------------------------------------------------------------------------
// Merge Engine
// ---------------------------------------------------------------------------

export interface MergeBriefTurnInput {
  analysis: BriefAnalysis;
  stagedSelections?: Record<string, string>;
  shorthandSelections?: readonly ShorthandMatch[];
  updateDelta?: UpdateResponse | null;
  dismissedGapIds?: readonly string[];
  sourceId?: string | null;
  turnId?: string;
  now?: string;
}

export interface MergeBriefTurnResult {
  analysis: BriefAnalysis;
  readiness: ReadinessBreakdown;
  isReady: boolean;
  appliedOptionCount: number;
  addedFactsCount: number;
  pendingConflictsAdded: number;
  answeredQuestionIds: string[];
  summary: string;
  turnRecord: TurnRecord;
}

function normalizeEffectAction(
  action: OptionEffect['action'],
): 'set' | 'set_currency' | 'include' | 'exclude' | 'answer' {
  switch (action) {
    case 'set_field':
      return 'set';
    case 'include_checklist':
      return 'include';
    case 'exclude_checklist':
      return 'exclude';
    default:
      return action;
  }
}

function findChecklistIndex(
  checklist: readonly ChecklistItem[],
  target: string,
): number {
  const byId = checklist.findIndex((item) => item.id === target);
  if (byId !== -1) return byId;
  const normTarget = normalizeText(target);
  return checklist.findIndex((item) => normalizeText(item.label) === normTarget);
}

export function mergeBriefTurn(
  input: MergeBriefTurnInput,
): MergeBriefTurnResult {
  const now = input.now ?? new Date().toISOString();
  const sourceId = input.sourceId ?? input.updateDelta?.sourceId ?? null;
  const dismissedGapIds = input.dismissedGapIds ?? [];

  const spans: Span[] = input.analysis.spans.map((s) => ({ ...s }));
  const fields: BriefField[] = input.analysis.fields.map((f) => ({
    ...f,
    spanIds: [...f.spanIds],
  }));
  const checklist: ChecklistItem[] = input.analysis.checklist.map((c) => ({
    ...c,
    spanIds: [...c.spanIds],
  }));
  const ambiguousItems: AmbiguousItem[] = input.analysis.ambiguousItems.map(
    (a) => ({ ...a }),
  );
  const missingItems = input.analysis.missingItems.map((m) => ({ ...m }));
  const conflicts: ConflictItem[] = input.analysis.conflicts.map((cf) => ({
    ...cf,
    rawClaims: cf.rawClaims.map((rc) => ({ ...rc })),
  }));
  const questions: ClarifyingQuestion[] = input.analysis.questions.map((q) => ({
    ...q,
    linkedGapIds: [...q.linkedGapIds],
    settledGapIds: q.settledGapIds ? [...q.settledGapIds] : undefined,
    answerSpanIds: q.answerSpanIds ? [...q.answerSpanIds] : undefined,
    options: q.options.map((o) => ({
      ...o,
      effects: o.effects ? o.effects.map((e) => ({ ...e })) : undefined,
    })),
  }));
  const pendingConflicts: PendingConflict[] = (
    input.analysis.pendingConflicts ?? []
  ).map((pc) => ({
    ...pc,
    questionIds: [...pc.questionIds],
    gapIds: [...pc.gapIds],
  }));

  const usedSpanIds = new Set(spans.map((s) => s.id));
  const usedFieldIds = new Set(fields.map((f) => f.id));
  const usedChecklistIds = new Set(checklist.map((c) => c.id));
  const usedPendingIds = new Set(pendingConflicts.map((p) => p.id));
  const usedAmbiguousIds = new Set(ambiguousItems.map((a) => a.id));
  const usedConflictIds = new Set(conflicts.map((c) => c.id));

  const changedKeys = new Set<string>();
  const answeredQuestionIds = new Set<string>();
  let appliedOptionCount = 0;
  let addedFactsCount = 0;
  let pendingConflictsAdded = 0;

  const pushPending = (pc: Omit<PendingConflict, 'id'>) => {
    const duplicate = pendingConflicts.some(
      (existing) =>
        existing.targetType === pc.targetType &&
        existing.targetId === pc.targetId &&
        normalizeText(existing.incomingValue) === normalizeText(pc.incomingValue) &&
        existing.incomingAction === pc.incomingAction,
    );
    if (duplicate) return;
    pendingConflicts.push({
      ...pc,
      id: makeUniqueId(`pc-${pc.targetType}-${pc.targetId}`, usedPendingIds),
    });
    pendingConflictsAdded += 1;
  };

  // Track which field keys / checklist items / questions are locked by staged chips
  const stagedQuestionIds = new Set<string>();
  const stagedFieldKeys = new Set<FieldKey>();

  const applyEffect = (
    effect: OptionEffect,
    origin: 'user_override' | 'quote',
    question: ClarifyingQuestion,
    option: QuestionOption,
    spanIds: string[],
    appliedCoreFields: Set<FieldKey>,
    appliedChecklistIds: Set<string>,
    appliedCurrencyConfirmed: { confirmed: boolean },
  ) => {
    const action = normalizeEffectAction(effect.action);

    if (action === 'set' || action === 'set_currency') {
      const targetKey: FieldKey | null =
        action === 'set_currency'
          ? 'budget'
          : isFieldKey(effect.target)
            ? effect.target
            : null;
      if (!targetKey) return;

      const existingIdx = fields.findIndex((f) => f.key === targetKey);
      const existing = existingIdx !== -1 ? fields[existingIdx] : null;
      const nextValue =
        action === 'set_currency'
          ? formatBudgetWithCurrency(
              existing?.value ?? null,
              effect.value,
              option.text,
            )
          : effect.value.trim();
      if (!nextValue) return;

      if (
        existing &&
        origin === 'quote' &&
        (existing.origin === 'user_override' || stagedFieldKeys.has(targetKey)) &&
        (valuesDiffer(existing.value, nextValue) ||
          (action === 'set_currency' && !existing.currencyConfirmed))
      ) {
        pushPending({
          targetType: 'field',
          targetId: existing.id,
          fieldKey: targetKey,
          label: existing.label,
          currentValue: existing.value ?? '(empty)',
          incomingValue: nextValue,
          incomingAction: 'set',
          incomingSpanId: spanIds[0] ?? null,
          questionIds: [question.id],
          gapIds: [...question.linkedGapIds],
          incomingOrigin: 'quote',
        });
        return;
      }

      if (
        existing &&
        origin === 'user_override' &&
        stagedFieldKeys.has(targetKey) &&
        valuesDiffer(existing.value, nextValue)
      ) {
        pushPending({
          targetType: 'field',
          targetId: existing.id,
          fieldKey: targetKey,
          label: existing.label,
          currentValue: existing.value ?? '(empty)',
          incomingValue: nextValue,
          incomingAction: 'set',
          incomingSpanId: null,
          questionIds: [question.id],
          gapIds: [...question.linkedGapIds],
          incomingOrigin: 'user_override',
        });
        return;
      }

      if (origin === 'user_override') {
        stagedFieldKeys.add(targetKey);
      }
      changedKeys.add(targetKey);

      if (existing) {
        fields[existingIdx] = {
          ...existing,
          value: nextValue,
          origin,
          sourceQuestionId: question.id,
          spanIds:
            origin === 'quote'
              ? Array.from(new Set([...existing.spanIds, ...spanIds]))
              : [...existing.spanIds],
          ...(action === 'set_currency' ? { currencyConfirmed: true } : {}),
        };
      } else {
        fields.push({
          id: makeUniqueId(`f-${targetKey}`, usedFieldIds),
          key: targetKey,
          label: FIELD_LABELS[targetKey],
          value: nextValue,
          origin,
          sourceQuestionId: question.id,
          spanIds: origin === 'quote' ? [...spanIds] : [],
          ...(action === 'set_currency' ? { currencyConfirmed: true } : {}),
        });
      }
      if (hasNonEmptyValue(nextValue)) {
        appliedCoreFields.add(targetKey);
        if (action === 'set_currency') {
          appliedCurrencyConfirmed.confirmed = true;
        }
      }
      return;
    }

    if (action === 'exclude' || action === 'include') {
      const idx = findChecklistIndex(checklist, effect.target);
      const wantExcluded = action === 'exclude';
      if (idx !== -1) {
        const existing = checklist[idx];
        if (
          origin === 'quote' &&
          existing.origin === 'user_override' &&
          Boolean(existing.excluded) !== wantExcluded
        ) {
          pushPending({
            targetType: 'checklist',
            targetId: existing.id,
            fieldKey: null,
            label: existing.label,
            currentValue: existing.excluded ? 'Excluded' : 'Included',
            incomingValue: wantExcluded ? 'Exclude' : 'Include',
            incomingAction: action,
            incomingSpanId: spanIds[0] ?? null,
            questionIds: [question.id],
            gapIds: [...question.linkedGapIds],
            incomingOrigin: 'quote',
          });
          return;
        }
        checklist[idx] = {
          ...existing,
          excluded: wantExcluded,
          origin,
          sourceQuestionId: question.id,
          spanIds:
            origin === 'quote'
              ? Array.from(new Set([...existing.spanIds, ...spanIds]))
              : [...existing.spanIds],
          status: wantExcluded ? existing.status : 'confirmed',
        };
        appliedChecklistIds.add(existing.id);
        changedKeys.add('checklist');
      } else if (action === 'include' && effect.value.trim().length > 0) {
        const newId = makeUniqueId('chk-added', usedChecklistIds);
        checklist.push({
          id: newId,
          label: effect.value.trim(),
          category: 'Scope',
          origin,
          sourceQuestionId: question.id,
          spanIds: origin === 'quote' ? [...spanIds] : [],
          status: 'confirmed',
          excluded: false,
        });
        appliedChecklistIds.add(newId);
        changedKeys.add('checklist');
      }
      void option;
    }
  };

  const computeSettledGapIds = (
    question: ClarifyingQuestion,
    appliedCoreFields: ReadonlySet<FieldKey>,
    appliedChecklistIds: ReadonlySet<string>,
    currencyConfirmedByAction: boolean,
  ): string[] =>
    computeSettledGapIdsForQuestion({
      question,
      fields,
      missingItems,
      ambiguousItems,
      checklist,
      appliedCoreFields,
      appliedChecklistIds,
      currencyConfirmedByAction,
    });

  const applyOptionSelection = (
    questionId: string,
    optionId: string,
    origin: 'user_override' | 'quote',
    spanIds: string[] = [],
  ) => {
    const qIdx = questions.findIndex((q) => q.id === questionId);
    if (qIdx === -1) return;
    const question = questions[qIdx];
    const option = question.options.find((opt) => opt.id === optionId);
    if (!option) return;

    if (
      origin === 'quote' &&
      (stagedQuestionIds.has(questionId) ||
        (question.answerOrigin === 'user_override' &&
          isQuestionResolved(question))) &&
      question.selectedOptionId !== optionId
    ) {
      pushPending({
        targetType: 'question',
        targetId: question.id,
        fieldKey: null,
        label: question.tag ?? question.prompt,
        currentValue: question.resolvedValue ?? question.clientResponse ?? 'Current answer',
        incomingValue: option.text,
        incomingAction: 'answer',
        incomingSpanId: spanIds[0] ?? null,
        questionIds: [question.id],
        gapIds: [...question.linkedGapIds],
        incomingOrigin: 'quote',
      });
      return;
    }

    if (origin === 'user_override') {
      stagedQuestionIds.add(questionId);
    }

    const appliedCoreFields = new Set<FieldKey>();
    const appliedChecklistIds = new Set<string>();
    const appliedCurrencyConfirmed = { confirmed: false };

    if (option.effects && option.effects.length > 0) {
      for (const effect of option.effects) {
        applyEffect(
          effect,
          origin,
          question,
          option,
          spanIds,
          appliedCoreFields,
          appliedChecklistIds,
          appliedCurrencyConfirmed,
        );
      }
    }

    const settledGapIds = computeSettledGapIds(
      question,
      appliedCoreFields,
      appliedChecklistIds,
      appliedCurrencyConfirmed.confirmed,
    );

    questions[qIdx] = {
      ...question,
      selectedOptionId: option.id,
      resolvedValue: option.text,
      responseStatus: 'answered_option',
      answerOrigin: origin,
      answerSpanIds: spanIds.length > 0 ? [...spanIds] : question.answerSpanIds,
      // Always write settledGapIds explicitly (even []) so readiness never
      // falls back to linkedGapIds for meta-options that didn't populate a field.
      settledGapIds,
      clientResponse: origin === 'quote' ? option.text : question.clientResponse ?? null,
      respondedAt: now,
      prismNote: undefined,
    };

    appliedOptionCount += 1;
    answeredQuestionIds.add(question.id);
  };

  // 1. Apply staged option chips (user_override)
  const stagedEntries = Object.entries(input.stagedSelections ?? {});
  for (const [questionId, optionId] of stagedEntries) {
    applyOptionSelection(questionId, optionId, 'user_override');
  }

  // 2. Apply local copied-order shorthand replies ("1B, 2A")
  for (const match of input.shorthandSelections ?? []) {
    const matchSpanIds: string[] = [];
    if (
      sourceId &&
      match.token !== undefined &&
      match.start !== undefined &&
      match.end !== undefined
    ) {
      const shSpanId = makeUniqueId(`sp-sh-${match.questionId}`, usedSpanIds);
      spans.push({
        id: shSpanId,
        sourceId,
        quote: match.token,
        start: match.start,
        end: match.end,
        offsetHint: match.start,
        kind: 'fact',
        linkedItemIds: [match.questionId],
        verificationStatus: 'exact',
      });
      matchSpanIds.push(shSpanId);
    }
    applyOptionSelection(match.questionId, match.optionId, 'quote', matchSpanIds);
  }

  // 3. Merge verified follow-up text deltas
  const delta = input.updateDelta;
  if (delta) {
    const spanIdMap = new Map<string, string>();
    const verifiedSpanIds = new Set<string>();
    const tentativeSpanIds = new Set(delta.prismFlags.tentativeSpanIds);
    const correctionSpanIds = new Set(delta.prismFlags.correctionSpanIds);

    for (const span of delta.spans) {
      const uniqueId = makeUniqueId(span.id, usedSpanIds);
      spanIdMap.set(span.id, uniqueId);
      spans.push({
        ...span,
        id: uniqueId,
        sourceId: span.sourceId ?? delta.sourceId,
      });
      if (span.verificationStatus !== 'unverified') {
        verifiedSpanIds.add(uniqueId);
      }
    }

    const remapSpanIds = (ids: readonly string[]) =>
      ids.map((id) => spanIdMap.get(id) ?? id);
    const hasTentativeSpan = (origIds: readonly string[]) =>
      origIds.some((id) => tentativeSpanIds.has(id));
    const hasCorrectionSpan = (origIds: readonly string[]) =>
      origIds.some((id) => correctionSpanIds.has(id));

    // Merge fields
    for (const incoming of delta.fields) {
      const mappedSpanIds = remapSpanIds(incoming.spanIds);
      const isVerifiedQuote =
        incoming.origin === 'quote' &&
        hasNonEmptyValue(incoming.value) &&
        mappedSpanIds.some((id) => verifiedSpanIds.has(id));
      const existingIdx = fields.findIndex((f) => f.key === incoming.key);
      const existing = existingIdx !== -1 ? fields[existingIdx] : null;

      // Never overwrite a confirmed field with needs_review or ai_suggestion,
      // but DO surface it when no field exists yet OR the existing field is
      // empty / unconfirmed so concrete figures like "50,000 (currency TBC)"
      // are never silently dropped for the user to review & confirm.
      if (!isVerifiedQuote) {
        if (hasNonEmptyValue(incoming.value)) {
          const nextOrigin =
            incoming.origin === 'ai_suggestion'
              ? ('ai_suggestion' as const)
              : ('needs_review' as const);
          const nextCurrencyConfirmed =
            incoming.key === 'budget' &&
            delta.prismFlags.currencyExplicit === false
              ? false
              : incoming.currencyConfirmed;
          const nextValue =
            incoming.key === 'budget' && nextCurrencyConfirmed === false
              ? ensureCurrencyTbc(incoming.value)
              : incoming.value.trim();

          if (!existing) {
            fields.push({
              ...incoming,
              id: makeUniqueId(incoming.id, usedFieldIds),
              value: nextValue,
              origin: nextOrigin,
              sourceQuestionId: undefined,
              spanIds: mappedSpanIds,
              currencyConfirmed: nextCurrencyConfirmed,
            });
            changedKeys.add(incoming.key);
          } else if (
            !isConfirmedOrigin(existing.origin) ||
            !hasNonEmptyValue(existing.value)
          ) {
            fields[existingIdx] = {
              ...existing,
              value: nextValue,
              origin: nextOrigin,
              sourceQuestionId: undefined,
              spanIds: Array.from(
                new Set([...existing.spanIds, ...mappedSpanIds]),
              ),
              currencyConfirmed:
                nextCurrencyConfirmed !== undefined
                  ? nextCurrencyConfirmed
                  : existing.currencyConfirmed,
            };
            changedKeys.add(incoming.key);
          }
        }
        continue;
      }

      // Apply currencyExplicit === false strictly on budget fields (zero regex!).
      const incomingCurrencyConfirmed =
        incoming.key === 'budget' && delta.prismFlags.currencyExplicit === false
          ? false
          : incoming.currencyConfirmed;
      const incomingValue =
        incoming.key === 'budget' && incomingCurrencyConfirmed === false
          ? ensureCurrencyTbc(incoming.value!)
          : incoming.value!.trim();

      // Tentative wording from Prism: keep uncredited, never overwrite confirmed
      // truth, but fill empty/unconfirmed existing fields so users can confirm.
      if (hasTentativeSpan(incoming.spanIds)) {
        if (!existing) {
          fields.push({
            ...incoming,
            id: makeUniqueId(incoming.id, usedFieldIds),
            value: incomingValue,
            origin: 'needs_review',
            sourceQuestionId: undefined,
            spanIds: mappedSpanIds,
            currencyConfirmed: incomingCurrencyConfirmed,
          });
          changedKeys.add(incoming.key);
        } else if (
          !isConfirmedOrigin(existing.origin) ||
          !hasNonEmptyValue(existing.value)
        ) {
          fields[existingIdx] = {
            ...existing,
            value: incomingValue,
            origin: 'needs_review',
            sourceQuestionId: undefined,
            spanIds: Array.from(
              new Set([...existing.spanIds, ...mappedSpanIds]),
            ),
            currencyConfirmed:
              incomingCurrencyConfirmed !== undefined
                ? incomingCurrencyConfirmed
                : existing.currencyConfirmed,
          };
          changedKeys.add(incoming.key);
        }
        continue;
      }

      if (existing) {
        const isDifferent = valuesDiffer(existing.value, incomingValue);
        const existingProtected =
          existing.origin === 'user_override' ||
          stagedFieldKeys.has(incoming.key);
        const existingConfirmedQuote =
          existing.origin === 'quote' && hasNonEmptyValue(existing.value);

        if (
          isDifferent &&
          (existingProtected ||
            (existingConfirmedQuote && hasCorrectionSpan(incoming.spanIds)))
        ) {
          pushPending({
            targetType: 'field',
            targetId: existing.id,
            fieldKey: incoming.key,
            label: existing.label,
            currentValue: existing.value ?? '(empty)',
            incomingValue,
            incomingAction: 'set',
            incomingSpanId: mappedSpanIds[0] ?? null,
            questionIds: [],
            gapIds: [],
            incomingOrigin: 'quote',
            reason: existingProtected
              ? 'Follow-up disagrees with your confirmed value.'
              : 'Follow-up may revise the previous brief value.',
          });
          continue;
        }

        // Preserve user_override when incoming matches identically.
        if (existingProtected && !isDifferent) {
          continue;
        }

        fields[existingIdx] = {
          ...existing,
          value: incomingValue,
          origin: 'quote',
          sourceQuestionId: undefined,
          spanIds: Array.from(new Set([...existing.spanIds, ...mappedSpanIds])),
          currencyConfirmed:
            incomingCurrencyConfirmed !== undefined
              ? incomingCurrencyConfirmed
              : existing.currencyConfirmed,
        };
        changedKeys.add(incoming.key);
        addedFactsCount += 1;
      } else {
        fields.push({
          ...incoming,
          id: makeUniqueId(incoming.id, usedFieldIds),
          value: incomingValue,
          origin: 'quote',
          sourceQuestionId: undefined,
          spanIds: mappedSpanIds,
          currencyConfirmed: incomingCurrencyConfirmed,
        });
        changedKeys.add(incoming.key);
        addedFactsCount += 1;
      }
    }

    // Merge checklist items
    for (const incoming of delta.checklist) {
      const mappedSpanIds = remapSpanIds(incoming.spanIds);
      const isVerifiedQuote =
        incoming.origin === 'quote' &&
        mappedSpanIds.some((id) => verifiedSpanIds.has(id));
      const idx = findChecklistIndex(checklist, incoming.label);

      if (idx !== -1) {
        const existing = checklist[idx];
        if (!isVerifiedQuote) continue;
        if (existing.origin === 'user_override' && existing.excluded) {
          pushPending({
            targetType: 'checklist',
            targetId: existing.id,
            fieldKey: null,
            label: existing.label,
            currentValue: 'Excluded',
            incomingValue: incoming.label,
            incomingAction: 'include',
            incomingSpanId: mappedSpanIds[0] ?? null,
            questionIds: [],
            gapIds: [],
            incomingOrigin: 'quote',
          });
          continue;
        }
        checklist[idx] = {
          ...existing,
          origin: existing.origin === 'user_override' ? 'user_override' : 'quote',
          status: existing.origin === 'user_override' ? existing.status : 'confirmed',
          sourceQuestionId:
            existing.origin === 'user_override' ? existing.sourceQuestionId : undefined,
          spanIds: Array.from(new Set([...existing.spanIds, ...mappedSpanIds])),
        };
        changedKeys.add('checklist');
      } else {
        checklist.push({
          ...incoming,
          id: makeUniqueId(incoming.id, usedChecklistIds),
          origin: isVerifiedQuote
            ? 'quote'
            : incoming.origin === 'ai_suggestion'
              ? 'ai_suggestion'
              : 'needs_review',
          status: isVerifiedQuote
            ? 'confirmed'
            : incoming.origin === 'ai_suggestion'
              ? 'tbc'
              : 'needs_review',
          sourceQuestionId: undefined,
          spanIds: mappedSpanIds,
          excluded: false,
        });
        if (isVerifiedQuote) {
          changedKeys.add('checklist');
          addedFactsCount += 1;
        }
      }
    }

    // Merge exclusions (set excluded: true, NEVER delete)
    for (const ex of delta.exclusions) {
      const mappedSpanId = ex.spanId ? spanIdMap.get(ex.spanId) ?? null : null;
      const isVerified =
        ex.origin === 'quote' &&
        mappedSpanId !== null &&
        verifiedSpanIds.has(mappedSpanId);

      const idx = ex.matchedChecklistId
        ? findChecklistIndex(checklist, ex.matchedChecklistId)
        : findChecklistIndex(checklist, ex.targetLabel);

      if (idx !== -1) {
        const existing = checklist[idx];
        if (!isVerified) continue;
        if (existing.origin === 'user_override' && !existing.excluded) {
          pushPending({
            targetType: 'checklist',
            targetId: existing.id,
            fieldKey: null,
            label: existing.label,
            currentValue: 'Included',
            incomingValue: `Exclude: ${ex.targetLabel}`,
            incomingAction: 'exclude',
            incomingSpanId: mappedSpanId,
            questionIds: [],
            gapIds: [],
            incomingOrigin: 'quote',
          });
          continue;
        }
        checklist[idx] = {
          ...existing,
          excluded: true,
          sourceQuestionId: undefined,
          spanIds: mappedSpanId
            ? Array.from(new Set([...existing.spanIds, mappedSpanId]))
            : existing.spanIds,
        };
        changedKeys.add('checklist');
        addedFactsCount += 1;
      } else if (isVerified) {
        checklist.push({
          id: makeUniqueId('chk-excl', usedChecklistIds),
          label: ex.targetLabel,
          category: 'Excluded',
          origin: 'quote',
          status: 'confirmed',
          sourceQuestionId: undefined,
          spanIds: mappedSpanId ? [mappedSpanId] : [],
          excluded: true,
        });
        changedKeys.add('checklist');
        addedFactsCount += 1;
      }
    }

    // Merge ambiguous items (deduplicate by normalized term)
    for (const amb of delta.ambiguousItems) {
      const exists = ambiguousItems.some(
        (a) => normalizeText(a.term) === normalizeText(amb.term),
      );
      if (exists) continue;
      ambiguousItems.push({
        ...amb,
        id: makeUniqueId(amb.id, usedAmbiguousIds),
        spanId: amb.spanId ? spanIdMap.get(amb.spanId) ?? null : null,
      });
    }

    // Merge conflicts (claim-based deduplication so renamed duplicates collapse
    // while genuinely different conflicting figures are preserved).
    for (const cf of delta.conflicts) {
      const exists = conflicts.some((existing) =>
        conflictsMatch(existing, cf),
      );
      if (exists) continue;
      conflicts.push({
        ...cf,
        id: makeUniqueId(cf.id, usedConflictIds),
        rawClaims: cf.rawClaims.map((rc) => ({
          ...rc,
          spanId: rc.spanId ? spanIdMap.get(rc.spanId) ?? null : null,
        })),
      });
    }

    // Process Prism answer verdicts
    for (const verdict of delta.answerVerdicts) {
      const qIdx = questions.findIndex((q) => q.id === verdict.questionId);
      if (qIdx === -1) continue;
      const question = questions[qIdx];
      const mappedSpanId = verdict.spanId
        ? spanIdMap.get(verdict.spanId) ?? null
        : null;

      if (verdict.verdict === 'rejected') {
        continue;
      }

      if (verdict.verdict === 'needs_confirmation') {
        if (!isQuestionResolved(question) && !stagedQuestionIds.has(question.id)) {
          questions[qIdx] = {
            ...question,
            responseStatus: 'needs_confirmation',
            clientResponse: verdict.value,
            prismNote:
              verdict.note ??
              'Reply sounded tentative — please confirm before locking.',
          };
        }
        continue;
      }

      // verdict === 'accepted'
      const isProtected =
        stagedQuestionIds.has(question.id) ||
        (question.answerOrigin === 'user_override' &&
          isQuestionResolved(question));
      const existingVal =
        question.resolvedValue ?? question.clientResponse ?? '';
      if (
        isProtected &&
        (verdict.optionId !== null
          ? question.selectedOptionId !== verdict.optionId
          : valuesDiffer(existingVal, verdict.value))
      ) {
        pushPending({
          targetType: 'question',
          targetId: question.id,
          fieldKey: null,
          label: question.tag ?? question.prompt,
          currentValue: existingVal || 'Confirmed answer',
          incomingValue: verdict.value,
          incomingAction: 'answer',
          incomingSpanId: mappedSpanId,
          questionIds: [question.id],
          gapIds: [...question.linkedGapIds],
          incomingOrigin: 'quote',
          reason: verdict.isCorrection
            ? 'Client follow-up may replace your earlier answer.'
            : 'Follow-up conflicts with your staged selection.',
        });
        continue;
      }

      if (verdict.isCorrection && isQuestionResolved(question)) {
        if (valuesDiffer(existingVal, verdict.value)) {
          pushPending({
            targetType: 'question',
            targetId: question.id,
            fieldKey: null,
            label: question.tag ?? question.prompt,
            currentValue: existingVal || 'Previous answer',
            incomingValue: verdict.value,
            incomingAction: 'answer',
            incomingSpanId: mappedSpanId,
            questionIds: [question.id],
            gapIds: [...question.linkedGapIds],
            incomingOrigin: 'quote',
            reason: 'Client may be correcting a previously answered question.',
          });
        }
        continue;
      }

      if (
        verdict.optionId !== null &&
        question.options.some((opt) => opt.id === verdict.optionId)
      ) {
        applyOptionSelection(
          question.id,
          verdict.optionId,
          'quote',
          mappedSpanId ? [mappedSpanId] : [],
        );
      } else {
        const customSettled = question.linkedGapIds.filter((gapId) => {
          const coreField = getCoreFieldForGap(gapId, missingItems);
          if (coreField !== null) {
            const fieldNow = fields.find((f) => f.key === coreField);
            return Boolean(
              fieldNow &&
                isConfirmedOrigin(fieldNow.origin) &&
                hasNonEmptyValue(fieldNow.value),
            );
          }
          if (gapId === BUDGET_CEILING_GAP_ID) {
            return isBudgetCeilingSettled(fields, false);
          }
          if (
            question.kind === 'currency' &&
            ambiguousItems.some((a) => a.id === gapId)
          ) {
            const budgetField = fields.find((f) => f.key === 'budget');
            return budgetField?.currencyConfirmed === true;
          }
          return true;
        });
        questions[qIdx] = {
          ...question,
          selectedOptionId: null,
          resolvedValue: verdict.value,
          clientResponse: verdict.value,
          responseStatus: 'answered_custom',
          answerOrigin: 'quote',
          answerSpanIds: mappedSpanId ? [mappedSpanId] : undefined,
          settledGapIds: Array.from(new Set(customSettled)),
          respondedAt: now,
          prismNote: verdict.note ?? undefined,
        };
        if (mappedSpanId) {
          for (let i = 0; i < fields.length; i += 1) {
            const f = fields[i];
            if (!f.spanIds.includes(mappedSpanId)) continue;
            const matchesQuestion =
              question.linkedGapIds.some(
                (gapId) => getCoreFieldForGap(gapId, missingItems) === f.key,
              ) ||
              (question.kind === 'currency' && f.key === 'budget');
            if (matchesQuestion) {
              fields[i] = { ...f, sourceQuestionId: question.id };
            }
          }
          for (let i = 0; i < checklist.length; i += 1) {
            const c = checklist[i];
            if (!c.spanIds.includes(mappedSpanId)) continue;
            if (question.linkedGapIds.includes(c.id)) {
              checklist[i] = { ...c, sourceQuestionId: question.id };
            }
          }
        }
        answeredQuestionIds.add(question.id);
      }
    }
  }

  const draftAnalysis: BriefAnalysis = {
    ...input.analysis,
    spans,
    fields,
    checklist,
    ambiguousItems,
    missingItems,
    conflicts,
    questions,
    pendingConflicts,
  };

  // Re-evaluate scope clashes against active commitments only.
  const nextConflicts = recheckClashes(draftAnalysis, changedKeys, {
    dismissedGapIds,
  });
  const nextAnalysis: BriefAnalysis = {
    ...draftAnalysis,
    conflicts: nextConflicts,
  };

  const readiness = computeReadiness(nextAnalysis, undefined, {
    dismissedGapIds,
  });
  const isReady = isBriefEstimateReady(nextAnalysis, { dismissedGapIds });

  const parts: string[] = [];
  if (appliedOptionCount > 0) {
    parts.push(
      `Applied ${appliedOptionCount} answer${appliedOptionCount === 1 ? '' : 's'}`,
    );
  }
  if (addedFactsCount > 0) {
    parts.push(
      `${addedFactsCount} verified update${addedFactsCount === 1 ? '' : 's'}`,
    );
  }
  if (pendingConflictsAdded > 0) {
    parts.push(
      `${pendingConflictsAdded} conflict${pendingConflictsAdded === 1 ? '' : 's'} to review`,
    );
  }
  const summary = parts.length > 0 ? parts.join(' · ') : 'No new changes detected';

  const turnRecord: TurnRecord = {
    id: input.turnId ?? `turn-${Date.now()}`,
    sourceId,
    submittedAt: now,
    summary,
    appliedOptionCount,
    addedFactsCount,
    pendingConflictCount: pendingConflictsAdded,
    answeredQuestionIds: Array.from(answeredQuestionIds),
  };

  return {
    analysis: nextAnalysis,
    readiness,
    isReady,
    appliedOptionCount,
    addedFactsCount,
    pendingConflictsAdded,
    answeredQuestionIds: Array.from(answeredQuestionIds),
    summary,
    turnRecord,
  };
}

// ---------------------------------------------------------------------------
// Pending Conflict Resolver ("Keep current" / "Use new")
// ---------------------------------------------------------------------------

export function resolvePendingConflict(
  analysis: BriefAnalysis,
  conflictId: string,
  decision: 'keep_current' | 'use_new',
  options?: { dismissedGapIds?: readonly string[]; now?: string },
): { analysis: BriefAnalysis; readiness: ReadinessBreakdown } {
  const existingPending = analysis.pendingConflicts ?? [];
  const target = existingPending.find((pc) => pc.id === conflictId);
  if (!target) {
    return {
      analysis,
      readiness: computeReadiness(analysis, undefined, {
        dismissedGapIds: options?.dismissedGapIds,
      }),
    };
  }

  const remainingPending = existingPending.filter((pc) => pc.id !== conflictId);
  if (decision === 'keep_current') {
    const nextAnalysis: BriefAnalysis = {
      ...analysis,
      pendingConflicts: remainingPending,
    };
    return {
      analysis: nextAnalysis,
      readiness: computeReadiness(nextAnalysis, undefined, {
        dismissedGapIds: options?.dismissedGapIds,
      }),
    };
  }

  const now = options?.now ?? new Date().toISOString();
  const changedKeys = new Set<string>();
  let fields = analysis.fields;
  let checklist = analysis.checklist;
  let questions = analysis.questions;

  if (target.targetType === 'field') {
    fields = analysis.fields.map((f) => {
      if (f.id !== target.targetId) return f;
      changedKeys.add(f.key);
      return {
        ...f,
        value: target.incomingValue,
        origin: 'user_override' as const,
        sourceQuestionId: target.questionIds[0],
        spanIds: target.incomingSpanId
          ? Array.from(new Set([...f.spanIds, target.incomingSpanId]))
          : f.spanIds,
      };
    });
  } else if (target.targetType === 'checklist') {
    checklist = analysis.checklist.map((item) => {
      if (item.id !== target.targetId) return item;
      changedKeys.add('checklist');
      const exclude = target.incomingAction === 'exclude';
      return {
        ...item,
        excluded: exclude,
        status: exclude ? item.status : 'confirmed',
        origin: 'user_override' as const,
        sourceQuestionId: target.questionIds[0],
        spanIds: target.incomingSpanId
          ? Array.from(new Set([...item.spanIds, target.incomingSpanId]))
          : item.spanIds,
      };
    });
  } else if (target.targetType === 'question') {
    const q = analysis.questions.find((item) => item.id === target.targetId);
    if (q) {
      const matchingOption = q.options.find(
        (opt) => normalizeText(opt.text) === normalizeText(target.incomingValue),
      );
      let nextFields = fields;
      let nextChecklist = checklist;
      const appliedCore = new Set<FieldKey>();
      const appliedChecklist = new Set<string>();
      let currencyConfirmedByAction = false;

      if (matchingOption?.effects && matchingOption.effects.length > 0) {
        nextFields = fields.map((f) => ({ ...f, spanIds: [...f.spanIds] }));
        nextChecklist = checklist.map((c) => ({ ...c, spanIds: [...c.spanIds] }));
        for (const eff of matchingOption.effects) {
          const action = normalizeEffectAction(eff.action);
          if (action === 'set' || action === 'set_currency') {
            const key: FieldKey | null =
              action === 'set_currency'
                ? 'budget'
                : isFieldKey(eff.target)
                  ? eff.target
                  : null;
            if (!key) continue;
            const idx = nextFields.findIndex((f) => f.key === key);
            const val =
              action === 'set_currency'
                ? formatBudgetWithCurrency(idx !== -1 ? nextFields[idx].value : null, eff.value)
                : eff.value.trim();
            if (!val) continue;
            if (idx !== -1) {
              nextFields[idx] = {
                ...nextFields[idx],
                value: val,
                origin: 'user_override',
                sourceQuestionId: q.id,
                ...(action === 'set_currency' ? { currencyConfirmed: true } : {}),
              };
            } else {
              nextFields.push({
                id: `f-${key}`,
                key,
                label: FIELD_LABELS[key],
                value: val,
                origin: 'user_override',
                sourceQuestionId: q.id,
                spanIds: [],
                ...(action === 'set_currency' ? { currencyConfirmed: true } : {}),
              });
            }
            appliedCore.add(key);
            changedKeys.add(key);
            if (action === 'set_currency') currencyConfirmedByAction = true;
          } else if (action === 'exclude' || action === 'include') {
            const idx = findChecklistIndex(nextChecklist, eff.target);
            if (idx !== -1) {
              nextChecklist[idx] = {
                ...nextChecklist[idx],
                excluded: action === 'exclude',
                origin: 'user_override',
                sourceQuestionId: q.id,
                status: action === 'exclude' ? nextChecklist[idx].status : 'confirmed',
              };
              appliedChecklist.add(nextChecklist[idx].id);
              changedKeys.add('checklist');
            }
          }
        }
        fields = nextFields;
        checklist = nextChecklist;
      }

      const settledGapIds = computeSettledGapIdsForQuestion({
        question: q,
        fields,
        missingItems: analysis.missingItems,
        ambiguousItems: analysis.ambiguousItems,
        checklist: analysis.checklist,
        appliedCoreFields: appliedCore,
        appliedChecklistIds: appliedChecklist,
        currencyConfirmedByAction,
      });

      questions = analysis.questions.map((item) =>
        item.id !== target.targetId
          ? item
          : {
              ...item,
              selectedOptionId: matchingOption?.id ?? null,
              resolvedValue: target.incomingValue,
              clientResponse: target.incomingValue,
              responseStatus: matchingOption
                ? 'answered_option'
                : 'answered_custom',
              answerOrigin: 'user_override' as const,
              answerSpanIds: target.incomingSpanId
                ? [target.incomingSpanId]
                : item.answerSpanIds,
              settledGapIds: Array.from(new Set(settledGapIds)),
              respondedAt: now,
              prismNote: undefined,
            },
      );
    }
  }

  const draft: BriefAnalysis = {
    ...analysis,
    fields,
    checklist,
    questions,
    pendingConflicts: remainingPending,
  };
  const nextConflicts = recheckClashes(draft, changedKeys, {
    dismissedGapIds: options?.dismissedGapIds,
  });
  const nextAnalysis: BriefAnalysis = { ...draft, conflicts: nextConflicts };

  return {
    analysis: nextAnalysis,
    readiness: computeReadiness(nextAnalysis, undefined, {
      dismissedGapIds: options?.dismissedGapIds,
    }),
  };
}
