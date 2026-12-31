import { FieldKeySchema } from './contracts';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  FieldKey,
  OptionEffect,
  PendingConflict,
  Span,
} from './contracts';
import { sourceText } from './brief-draft';
import { fieldForGap, fieldLabels, optionEffects } from './option-effects';
import { recheckClashes } from './scope-clash';
import { isConfirmedOrigin, isQuestionResolved } from './readiness';
import { remapSpanToOriginal, type PiiEntry } from './pii';
import type { WorkspaceState } from './state/workspace-reducer';
import type {
  NeedsReviewItem,
  NewMissingItem,
  VerifiedUpdateChange,
} from './update-contracts';

type Decision = {
  target: string;
  value: string;
  action: OptionEffect['action'];
  questions: string[];
  gaps: string[];
  spanId?: string;
  optionId?: string;
  correction?: boolean;
  explicit?: boolean;
};

const normalized = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const unique = (ids: string[]) => [...new Set(ids)];

function fieldGaps(a: BriefAnalysis, key: FieldKey): string[] {
  return [
    ...a.fields.filter((f) => f.key === key).map((f) => f.id),
    ...a.missingItems.filter((m) => m.field === key).map((m) => m.id),
    ...a.ambiguousItems
      .filter((m) => {
        if (key === 'budget') return /budget|cost|price/i.test(m.term);
        if (key === 'timeline') return /deadline|timeline|asap|jaldi|launch/i.test(m.term);
        return false;
      })
      .map((m) => m.id),
  ];
}

function markAnswered(q: ClarifyingQuestion, d: Decision, now: string | null) {
  const option = d.questions.includes(q.id)
    ? q.options.find((o) => o.id === d.optionId)
    : undefined;
  q.selectedOptionId = option?.id ?? null;
  q.resolvedValue = option?.text ?? d.value;
  q.clientResponse = null;
  q.answerOrigin = d.spanId ? 'quote' : 'user_override';
  q.answerSpanIds = d.spanId ? [d.spanId] : [];
  q.settledGapIds = d.gaps.filter((id) => q.linkedGapIds.includes(id));
  q.responseStatus = option ? 'answered_option' : 'answered_custom';
  q.respondedAt = now;
}

export function reconcileFields(a: BriefAnalysis, changed: Set<string>) {
  for (const field of a.fields) {
    if (!changed.has(field.key)) continue;
    const gaps = fieldGaps(a, field.key);
    for (const q of a.questions) {
      if (q.dismissed || !q.linkedGapIds.some((id) => gaps.includes(id))) continue;
      if (!field.value) {
        if (!isQuestionResolved(q)) continue;
        Object.assign(q, {
          selectedOptionId: null,
          resolvedValue: null,
          responseStatus: 'open',
          settledGapIds: [],
          clientResponse: null,
          answerOrigin: undefined,
          answerSpanIds: [],
          respondedAt: null,
        });
      } else if (q.linkedGapIds.every((id) => gaps.includes(id))) {
        markAnswered(
          q,
          { target: field.key, action: 'set', value: field.value, gaps, questions: [] },
          null,
        );
      }
    }
  }
  a.conflicts = recheckClashes(a, changed);
}

function taggedDecisions(
  a: BriefAnalysis,
  choices: Record<string, string>,
): Decision[] {
  const proposals: Decision[] = [];
  for (const [id, optionId] of Object.entries(choices)) {
    const q = a.questions.find((question) => question.id === id && !question.dismissed);
    const option = q?.options.find((o) => o.id === optionId);
    if (!q || !option) continue;
    const effects = option.effects?.length
      ? option.effects
      : optionEffects(a, q.linkedGapIds, option);
    if (!effects.length) {
      proposals.push({
        target: q.id,
        action: 'answer',
        value: option.text,
        questions: [q.id],
        gaps: [],
        optionId,
        explicit: true,
      });
      continue;
    }
    for (const effect of effects) {
      const key = effect.action === 'set' ? fieldForGap(a, effect.target) : undefined;
      proposals.push({
        ...effect,
        target: key ? 'field:' + key : effect.target,
        questions: [q.id],
        gaps: key ? fieldGaps(a, key) : [effect.target],
        optionId,
        explicit: true,
      });
    }
  }
  return proposals;
}

const MULTI_VALUE_FIELDS = new Set<FieldKey>(['constraints', 'deliverables', 'tech_stack']);
const STRICT_SCALAR_FIELDS = new Set<FieldKey>(['budget', 'timeline', 'platform']);

function isCompatibleQuestionTarget(
  q: ClarifyingQuestion,
  a: BriefAnalysis,
  field: FieldKey,
): boolean {
  const linkedKeys = q.linkedGapIds.map((id) => fieldForGap(a, id)).filter(Boolean) as FieldKey[];
  if (!linkedKeys.length || linkedKeys.includes(field)) return true;
  // Block obvious cross-scalar mismatches (e.g., budget value settling a timeline question),
  // while still honoring explicit LLM question matches for multi-value/general questions.
  if (STRICT_SCALAR_FIELDS.has(field) && linkedKeys.every((k) => STRICT_SCALAR_FIELDS.has(k))) {
    return false;
  }
  return true;
}

function textDecisions(
  a: BriefAnalysis,
  change: VerifiedUpdateChange,
  spanId: string,
): Decision[] {
  const { value, kind, targets, field, correction } = change;
  const questions = a.questions.filter(
    (q) => targets.includes(q.id) && !q.dismissed && !isQuestionResolved(q),
  );
  const gaps = targets.filter((id) => {
    const key = fieldForGap(a, id);
    if (key && key !== field && kind !== 'answer') return false;
    return a.missingItems.some((m) => m.id === id) || a.ambiguousItems.some((m) => m.id === id);
  });
  const common = { value, questions: questions.map((q) => q.id), spanId, correction };

  if (kind === 'field' && field) {
    common.questions = questions
      .filter((q) => isCompatibleQuestionTarget(q, a, field))
      .map((q) => q.id);
    return [{
      ...common,
      target: 'field:' + field,
      action: 'set',
      gaps: unique([...fieldGaps(a, field), ...gaps]),
    }];
  }

  if (kind === 'include' || kind === 'exclude') {
    common.questions = questions
      .filter((q) => isCompatibleQuestionTarget(q, a, 'deliverables'))
      .map((q) => q.id);
    const item =
      a.checklist.find((c) => normalized(c.label) === normalized(value)) ??
      a.checklist.find(
        (c) =>
          targets.includes(c.id) &&
          (normalized(c.label).includes(normalized(value)) ||
            normalized(value).includes(normalized(c.label))),
      );
    const target = item?.id ?? 'feature:' + normalized(value);
    return [{ ...common, target, action: kind, gaps: unique([...gaps, target]) }];
  }

  const allLinks = unique([...gaps, ...questions.flatMap((q) => q.linkedGapIds)]);
  const keys = new Set(allLinks.map((id) => fieldForGap(a, id)).filter((k) => k !== undefined));
  const key = keys.size === 1 ? [...keys][0] : null;
  if (
    key &&
    !/^(yes|no|ok|haan|nahi)$/i.test(value) &&
    allLinks.every((id) => fieldGaps(a, key).includes(id))
  ) {
    return [{ ...common, target: 'field:' + key, action: 'set', gaps: fieldGaps(a, key) }];
  }
  if (questions.length || gaps.length) {
    return [{ ...common, target: questions[0]?.id ?? gaps[0], action: 'answer', gaps }];
  }
  return [];
}

function groupDecisions(proposals: Decision[]) {
  const groups = new Map<string, Decision[]>();
  for (const d of proposals) {
    const group = groups.get(d.target) ?? [];
    const equivalent = group.find(
      (p) => p.action === d.action && normalized(p.value) === normalized(d.value),
    );
    if (equivalent) {
      equivalent.questions = unique([...equivalent.questions, ...d.questions]);
      equivalent.gaps = unique([...equivalent.gaps, ...d.gaps]);
      equivalent.explicit = equivalent.explicit || d.explicit;
      continue;
    }

    // Multiple non-explicit facts from the same update targeting a multi-value field
    // (e.g. constraints: "quick loading", "good seo", "concurrency") or the same open
    // question are complementary priorities, not competing contradictions.
    const isMultiValueTarget =
      d.target.startsWith('field:') &&
      MULTI_VALUE_FIELDS.has(d.target.slice(6) as FieldKey);
    const mergeable =
      !d.explicit &&
      group.find(
        (p) =>
          !p.explicit &&
          p.action === d.action &&
          (d.action === 'answer' || isMultiValueTarget),
      );
    if (mergeable) {
      mergeable.value = `${mergeable.value} · ${d.value}`;
      mergeable.questions = unique([...mergeable.questions, ...d.questions]);
      mergeable.gaps = unique([...mergeable.gaps, ...d.gaps]);
      continue;
    }

    group.push(d);
    groups.set(d.target, group);
  }
  return groups;
}

function formatDecisionLabel(d: Decision): string {
  if (d.action === 'exclude') return `Exclude ${d.value}`;
  if (d.action === 'include') return `Include ${d.value}`;
  return d.value;
}

export interface UpdateSubmission {
  changes: VerifiedUpdateChange[];
  needsReview: NeedsReviewItem[];
  newMissing: NewMissingItem[];
  entries: PiiEntry[];
  selectionsOnly: boolean;
  now: string;
}

export function applyUpdate(state: WorkspaceState, submission: UpdateSubmission) {
  if (!state.analysis || !state.verificationMeta) return null;
  const { now, changes, needsReview, newMissing, entries, selectionsOnly } = submission;
  const a = structuredClone(state.analysis);
  const meta = { ...state.verificationMeta };
  const pendingConflicts: PendingConflict[] = [...(a.pendingConflicts ?? [])];
  const draft = state.updateDraft;
  const text = selectionsOnly ? '' : draft.text.trim();
  const hasTags = Object.keys(draft.choices).length > 0;

  if (text && state.sources.at(-1)?.text === text && !hasTags) {
    return null;
  }

  const updateIndex = state.sources.length;
  const sourceId = 'update-' + (state.revision + 1);
  const sources = text
    ? [...state.sources, { id: sourceId, label: `Update ${updateIndex}`, text }]
    : state.sources;
  const offset = sourceText(sources).length - text.length;
  const spanStart = a.spans.length;

  const usedIds = new Set(
    [
      ...a.questions,
      ...a.spans,
      ...a.fields,
      ...a.checklist,
      ...a.ambiguousItems,
      ...a.missingItems,
      ...a.conflicts,
      ...pendingConflicts,
    ].map((item) => item.id),
  );
  let serial = 0;
  function nextId() {
    let id: string;
    do {
      id = sourceId + '-' + ++serial;
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  }

  function addEvidence(span: Span): string {
    const location =
      span.start !== null && span.end !== null
        ? remapSpanToOriginal(span.start, span.end, entries)
        : null;
    const start = location ? location.origStart + offset : null;
    const end = location ? location.origEnd + offset : null;
    const existing = a.spans
      .slice(spanStart)
      .find((s) => s.start === start && s.end === end && s.quote === span.quote);
    if (existing) return existing.id;
    const id = nextId();
    a.spans.push({ ...span, id, start, end, sourceId, linkedItemIds: [] });
    meta.totalSpans++;
    if (span.verificationStatus === 'exact') meta.exactCount++;
    else if (span.verificationStatus === 'normalized') meta.normalizedCount++;
    else meta.unverifiedCount++;
    return id;
  }

  const changed = new Set<string>();
  const proposals: Decision[] = [...taggedDecisions(a, draft.choices)];
  let saved = 0;
  let conflictsAdded = 0;
  let reviewCount = 0;

  for (const item of needsReview) {
    const spanId = addEvidence(item.span);
    const span = a.spans.find((s) => s.id === spanId)!;
    if (!a.ambiguousItems.some((amb) => normalized(amb.term) === normalized(item.quote))) {
      const id = nextId();
      span.kind = 'ambiguous';
      a.ambiguousItems.push({
        id,
        term: item.quote,
        spanId,
        origin: 'needs_review',
        reason: item.reason,
      });
      meta.downgradedItemIds = [...meta.downgradedItemIds, id];
      span.linkedItemIds.push(id);
      reviewCount++;
    }
  }

  for (const missing of newMissing) {
    const spanId = addEvidence(missing.span);
    if (!a.missingItems.some((m) => normalized(m.label) === normalized(missing.label))) {
      const id = nextId();
      a.missingItems.push({
        id,
        label: missing.label,
        field: missing.field ?? id,
        reason: 'Left open in an update.',
        severity: 'warning',
      });
      a.spans.find((s) => s.id === spanId)?.linkedItemIds.push(id);
      saved++;
    }
  }

  for (const change of changes) {
    const spanId = addEvidence(change.span);
    proposals.push(...textDecisions(a, change, spanId));
  }

  const groups = groupDecisions(proposals);
  for (const [target, group] of groups) {
    const primary = group[0];
    const key =
      primary.action === 'set' && target.startsWith('field:')
        ? FieldKeySchema.safeParse(target.slice(6)).data
        : null;
    if (primary.action === 'set' && !key) continue;

    const field = key ? a.fields.find((f) => f.key === key) : undefined;
    const item = a.checklist.find((c) => c.id === target);
    const current = field ?? item;
    const previous = field?.value ?? item?.label;
    const differs = field
      ? normalized(previous ?? '') !== normalized(primary.value)
      : item
        ? Boolean(item.excluded) !== (primary.action === 'exclude')
        : false;

    const isAdditiveQuoteField =
      Boolean(
        key &&
          MULTI_VALUE_FIELDS.has(key) &&
          field &&
          field.origin === 'quote' &&
          field.value &&
          !primary.explicit &&
          !primary.correction &&
          group.length === 1,
      );

    if (isAdditiveQuoteField && field && field.value) {
      const existingParts = field.value.split(/\s+·\s+/).map((p) => normalized(p));
      const newParts = primary.value
        .split(/\s+·\s+/)
        .filter((p) => !existingParts.includes(normalized(p)));
      primary.value = newParts.length ? `${field.value} · ${newParts.join(' · ')}` : field.value;
      const { spanLinks } = applySingleDecision(
        a,
        primary,
        key,
        field,
        item,
        target,
        now,
        nextId,
        changed,
      );
      if (primary.spanId && spanLinks.length) {
        a.spans.find((s) => s.id === primary.spanId)?.linkedItemIds.push(...spanLinks);
      }
      saved++;
      continue;
    }

    const protectedValue =
      Boolean(current && previous && isConfirmedOrigin(current.origin) && differs) &&
      !primary.explicit &&
      !(primary.correction && current?.origin === 'quote');

    if (group.length > 1 || protectedValue) {
      const explicitChoice = group.find((d) => d.explicit);
      const incoming =
        group.length > 1
          ? (group.find((d) => d !== explicitChoice) ?? group[1])
          : primary;
      const keepVal =
        explicitChoice
          ? formatDecisionLabel(explicitChoice)
          : field?.value ??
            (item ? (item.excluded ? `Exclude ${item.label}` : `Include ${item.label}`) : formatDecisionLabel(group[0]));
      const targetType: PendingConflict['targetType'] = key
        ? 'field'
        : primary.action === 'include' || primary.action === 'exclude'
          ? 'checklist'
          : 'question';
      const targetId = field?.id ?? item?.id ?? target;
      const label = field?.label ?? (key ? fieldLabels[key] : (item?.label ?? 'answer'));
      const questionIds = unique(group.flatMap((d) => d.questions));
      const gapIds = unique(group.flatMap((d) => d.gaps));

      // Apply the explicit tagged decision cleanly if competing with incoming text,
      // while surfacing the incoming text as a PendingConflict (never silently dropping either).
      if (explicitChoice && group.length > 1) {
        const applied = applySingleDecision(a, explicitChoice, key, field, item, target, now, nextId, changed);
        if (applied.spanLinks.length && explicitChoice.spanId) {
          a.spans.find((s) => s.id === explicitChoice.spanId)?.linkedItemIds.push(...applied.spanLinks);
        }
      }

      const duplicate = pendingConflicts.some(
        (c) => c.targetId === targetId && normalized(c.incomingValue) === normalized(incoming.value),
      );
      if (!duplicate) {
        pendingConflicts.push({
          id: nextId(),
          targetType,
          targetId,
          fieldKey: key ?? null,
          label,
          currentValue: keepVal,
          incomingValue: incoming.value,
          incomingAction: incoming.action,
          incomingSpanId: incoming.spanId ?? null,
          questionIds,
          gapIds,
          incomingOrigin: incoming.spanId ? 'quote' : 'user_override',
        });
        conflictsAdded++;
      }
      continue;
    }

    // Clear any resolved pending conflict on this target when user explicitly updates it.
    for (let i = pendingConflicts.length - 1; i >= 0; i--) {
      if (
        pendingConflicts[i].targetId === (field?.id ?? item?.id ?? target) &&
        primary.explicit
      ) {
        pendingConflicts.splice(i, 1);
      }
    }

    const { spanLinks } = applySingleDecision(a, primary, key, field, item, target, now, nextId, changed);
    if (primary.spanId && spanLinks.length) {
      a.spans.find((s) => s.id === primary.spanId)?.linkedItemIds.push(...spanLinks);
    }
    saved++;
  }

  if (!saved && !conflictsAdded && !reviewCount) return null;

  a.pendingConflicts = pendingConflicts;

  if (changed.size) {
    const oldConflicts = a.conflicts;
    a.conflicts = recheckClashes(a, changed);
    const retired = new Set(
      oldConflicts.filter((c) => !a.conflicts.some((nowItem) => nowItem.id === c.id)).map((c) => c.id),
    );
    a.questions = a.questions.filter(
      (q) =>
        q.isCustom ||
        q.dismissed ||
        isQuestionResolved(q) ||
        !q.linkedGapIds.length ||
        !q.linkedGapIds.every((id) => retired.has(id)),
    );
  }

  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const answered =
    a.questions.filter(isQuestionResolved).length -
    state.analysis.questions.filter(isQuestionResolved).length;
  const summary = [
    saved && `${count(saved, 'update')} saved`,
    answered > 0 && `${count(answered, 'question')} answered`,
    conflictsAdded && `${count(conflictsAdded, 'conflict')} to review`,
    reviewCount && `${count(reviewCount, 'item')} needs clarity`,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    analysis: a,
    verificationMeta: meta,
    sources,
    summary,
    piiEntries: [
      ...state.piiEntries,
      ...entries.map((e) => ({
        ...e,
        id: `${sourceId}-${e.id}`,
        origStart: e.origStart + offset,
        origEnd: e.origEnd + offset,
      })),
    ],
    updateDraft: {
      text: selectionsOnly ? draft.text : '',
      choices: {},
    },
  };
}

function applySingleDecision(
  a: BriefAnalysis,
  d: Decision,
  key: FieldKey | null | undefined,
  field: BriefAnalysis['fields'][number] | undefined,
  item: BriefAnalysis['checklist'][number] | undefined,
  target: string,
  now: string,
  nextId: () => string,
  changed: Set<string>,
) {
  const spanIds = d.spanId ? [d.spanId] : [];
  const origin = d.spanId ? ('quote' as const) : ('user_override' as const);
  const spanLinks: string[] = [];
  const differs = field
    ? normalized(field.value ?? '') !== normalized(d.value)
    : item
      ? Boolean(item.excluded) !== (d.action === 'exclude')
      : true;

  if (key) {
    const id = field?.id ?? nextId();
    if (!field || differs || !isConfirmedOrigin(field.origin) || d.explicit) {
      const updated = {
        id,
        key,
        value: d.value,
        label: field?.label ?? fieldLabels[key],
        origin,
        spanIds,
      };
      if (field) Object.assign(field, updated);
      else a.fields.push(updated);
      changed.add(key);
    }
    spanLinks.push(id);
  } else if (d.action === 'include' || d.action === 'exclude') {
    const id = item?.id ?? nextId();
    const updated = {
      id,
      label: item?.label ?? d.value,
      category: item?.category ?? 'Scope',
      excluded: d.action === 'exclude',
      status: 'confirmed' as const,
      origin,
      spanIds,
    };
    if (!item) a.checklist.push(updated);
    else if (differs || item.origin !== 'user_override' || d.explicit) Object.assign(item, updated);
    spanLinks.push(id);
    changed.add('checklist');
  }

  for (const q of a.questions) {
    if (q.dismissed) continue;
    const direct = d.questions.includes(q.id) || (target === q.id && d.action === 'answer');
    const covered = q.linkedGapIds.length > 0 && q.linkedGapIds.every((id) => d.gaps.includes(id));
    if (!direct && (!covered || (isQuestionResolved(q) && !differs))) continue;
    markAnswered(q, d, now);
    spanLinks.push(q.id);
  }

  for (const id of d.gaps) {
    const gap =
      a.missingItems.find((m) => m.id === id) ?? a.ambiguousItems.find((m) => m.id === id);
    if (!gap || (key && 'field' in gap) || a.questions.some((q) => q.settledGapIds?.includes(id))) {
      continue;
    }
    const anchor = a.questions.find((q) => spanLinks.includes(q.id) && isQuestionResolved(q));
    if (anchor) {
      anchor.linkedGapIds = unique([...anchor.linkedGapIds, id]);
      anchor.settledGapIds = unique([...(anchor.settledGapIds ?? []), id]);
      continue;
    }
    const q: ClarifyingQuestion = {
      id: nextId(),
      prompt: 'label' in gap ? gap.label : gap.term,
      whyItMatters: gap.reason,
      options: [],
      rank: a.questions.length + 1,
      linkedGapIds: [id],
      resolvedValue: null,
      selectedOptionId: null,
    };
    markAnswered(q, d, now);
    a.questions.push(q);
    spanLinks.push(q.id);
  }

  return { spanLinks };
}

export function resolvePendingConflictInAnalysis(
  analysis: BriefAnalysis,
  conflictId: string,
  choice: 'keep' | 'use_incoming',
  now: string,
): BriefAnalysis {
  const conflicts = analysis.pendingConflicts ?? [];
  const conflict = conflicts.find((c) => c.id === conflictId);
  if (!conflict) return analysis;

  const next = structuredClone(analysis);
  next.pendingConflicts = (next.pendingConflicts ?? []).filter((c) => c.id !== conflictId);
  if (choice === 'keep') {
    return next;
  }

  const changed = new Set<string>();
  const spanIds = conflict.incomingSpanId ? [conflict.incomingSpanId] : [];
  const field = conflict.fieldKey
    ? next.fields.find((f) => f.key === conflict.fieldKey)
    : undefined;
  const item =
    conflict.targetType === 'checklist'
      ? next.checklist.find((c) => c.id === conflict.targetId)
      : undefined;

  if (conflict.fieldKey) {
    if (field) {
      Object.assign(field, {
        value: conflict.incomingValue,
        origin: 'user_override' as const,
        spanIds,
      });
    } else {
      next.fields.push({
        id: conflict.targetId,
        key: conflict.fieldKey,
        label: conflict.label,
        value: conflict.incomingValue,
        origin: 'user_override',
        spanIds,
      });
    }
    changed.add(conflict.fieldKey);
  } else if (conflict.incomingAction === 'include' || conflict.incomingAction === 'exclude') {
    if (item) {
      Object.assign(item, {
        excluded: conflict.incomingAction === 'exclude',
        status: 'confirmed' as const,
        origin: 'user_override' as const,
        spanIds,
      });
    } else {
      next.checklist.push({
        id: conflict.targetId,
        label: conflict.incomingValue,
        category: 'Scope',
        excluded: conflict.incomingAction === 'exclude',
        status: 'confirmed',
        origin: 'user_override',
        spanIds,
      });
    }
    changed.add('checklist');
  }

  for (const q of next.questions) {
    if (!conflict.questionIds.includes(q.id)) continue;
    markAnswered(
      q,
      {
        target: conflict.targetId,
        value: conflict.incomingValue,
        action: conflict.incomingAction,
        questions: [],
        gaps: conflict.gapIds,
        spanId: conflict.incomingSpanId ?? undefined,
      },
      now,
    );
    q.answerOrigin = 'user_override';
  }

  if (changed.size) {
    next.conflicts = recheckClashes(next, changed);
  }
  return next;
}
