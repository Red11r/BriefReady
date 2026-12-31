import { FieldKeySchema } from './contracts';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  FieldKey,
  OptionEffect,
  Span,
} from './contracts';
import { readNumberedAnswers, sourceText } from './brief-draft';
import { fieldForGap, fieldLabels, negative, optionEffects, tentative } from './option-effects';
import { recheckClashes } from './scope-clash';
import { isConfirmedOrigin, isQuestionResolved } from './readiness';
import { remapSpanToOriginal, type PiiEntry } from './pii';
import type { WorkspaceState } from './state/workspace-reducer';
import type { UpdateChange } from './update-contracts';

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

function fieldGaps(a: BriefAnalysis, key: FieldKey) {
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
  q.clientResponse = option ? null : d.value;
  q.answerOrigin = d.spanId ? 'quote' : 'user_override';
  q.answerSpanIds = d.spanId ? [d.spanId] : [];
  // A new message can clarify a gap that was added after the question was first shown.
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

function selectedDecisions(
  a: BriefAnalysis,
  { choices, numbers }: ReturnType<typeof readNumberedAnswers>,
  evidence: (span: Span) => string,
) {
  const proposals: Decision[] = [];
  for (const [id, optionId] of choices) {
    const q = a.questions.find((question) => question.id === id && !question.dismissed);
    const option = q?.options.find((o) => o.id === optionId);
    if (!q || !option) continue;
    const code = numbers.get(id);
    const spanId =
      code &&
      evidence({
        id: '',
        quote: code.token,
        start: code.start,
        end: code.start + code.token.length,
        offsetHint: null,
        kind: 'fact',
        linkedItemIds: [],
        verificationStatus: 'exact',
      });
    // Recompute inferred effects after edits and hydration. Only local review
    // questions carry a direct choice between competing values.
    const effects = q.review
      ? (option.effects ?? [])
      : optionEffects(a, q.linkedGapIds, option);
    if (!effects.length) {
      proposals.push({
        target: q.id,
        action: 'answer',
        value: option.text,
        questions: [q.id],
        gaps: [],
        optionId,
        spanId,
      });
    }
    for (const effect of effects) {
      const key = effect.action === 'set' ? fieldForGap(a, effect.target) : undefined;
      const target = key ? 'field:' + key : effect.target;
      proposals.push({
        ...effect,
        target,
        questions: [q.id],
        gaps: key ? fieldGaps(a, key) : q.review ? q.linkedGapIds : [effect.target],
        optionId,
        spanId,
        explicit: !code,
      });
    }
  }

  return proposals;
}

function textDecisions(a: BriefAnalysis, change: UpdateChange, spanId: string) {
  const { value, kind, targets, field, correction } = change;
  const proposals: Decision[] = [];
  const questions = a.questions.filter(
    (q) => targets.includes(q.id) && !q.dismissed && !q.review && !isQuestionResolved(q),
  );
  const gaps = targets.filter((id) => {
    const key = fieldForGap(a, id);
    if (key && key !== field && kind !== 'answer') return false;
    return a.missingItems.some((m) => m.id === id) || a.ambiguousItems.some((m) => m.id === id);
  });
  const common = { value, questions: questions.map((q) => q.id), spanId, correction };
  if (kind === 'field' && field) {
    common.questions = questions
      .filter((q) => {
        const keys = q.linkedGapIds.map((id) => fieldForGap(a, id)).filter(Boolean);
        return !keys.length || keys.includes(field);
      })
      .map((q) => q.id);
    proposals.push({
      ...common,
      target: 'field:' + field,
      action: 'set',
      gaps: unique([...fieldGaps(a, field), ...gaps]),
    });
  } else if (kind === 'include' || kind === 'exclude') {
    common.questions = questions
      .filter(
        (q) =>
          !q.linkedGapIds.some((id) => {
            const key = fieldForGap(a, id);
            return key && key !== 'deliverables' && key !== 'tech_stack';
          }),
      )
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
    proposals.push({ ...common, target, action: kind, gaps: unique([...gaps, target]) });
  } else if (kind === 'answer') {
    const allLinks = unique([...gaps, ...questions.flatMap((q) => q.linkedGapIds)]);
    const keys = new Set(
      allLinks.map((id) => fieldForGap(a, id)).filter((k) => k !== undefined),
    );
    const key = keys.size === 1 ? [...keys][0] : null;
    if (
      key &&
      !/^(yes|no|ok|haan|nahi)$/i.test(value) &&
      allLinks.every((id) => fieldGaps(a, key).includes(id))
    ) {
      proposals.push({
        ...common,
        target: 'field:' + key,
        action: 'set',
        gaps: fieldGaps(a, key),
      });
    } else if (questions.length || gaps.length) {
      proposals.push({
        ...common,
        target: questions[0]?.id ?? gaps[0],
        action: 'answer',
        gaps,
      });
    }
  }
  return proposals;
}

function groupDecisions(proposals: Decision[]) {
  // Resolve competing proposals by target before changing any committed value.
  const groups = new Map<string, Decision[]>();
  for (const d of proposals) {
    const group = groups.get(d.target) ?? [];
    const equivalent = group.find(
      (p) => p.action === d.action && normalized(p.value) === normalized(d.value),
    );
    if (equivalent) {
      equivalent.questions = unique([...equivalent.questions, ...d.questions]);
      equivalent.gaps = unique([...equivalent.gaps, ...d.gaps]);
    } else group.push(d);
    groups.set(d.target, group);
  }

  return groups;
}

function addReview(
  a: BriefAnalysis,
  alternatives: Decision[],
  label: string,
  nextId: () => string,
) {
  const d = alternatives[0];
  const target = d.target;
  const prompt = 'Which ' + label + ' should we use?';
  const options = alternatives.slice(0, 3).map((p, i) => ({
    id: nextId(),
    label: (['A', 'B', 'C'] as const)[i],
    text:
      (p.action === 'exclude' ? 'Exclude ' : p.action === 'include' ? 'Include ' : '') +
      p.value,
    impact: 'Use this in the brief.',
    effects: [{ target, value: p.value, action: p.action }],
  }));
  if (
    !a.questions.some(
      (q) =>
        q.review && q.options[0]?.effects?.[0]?.target === target && !isQuestionResolved(q),
    )
  ) {
    a.questions.unshift({
      id: nextId(),
      prompt,
      rank: 1,
      review: true,
      whyItMatters: 'The answers disagree. Your previous brief is unchanged here.',
      options,
      linkedGapIds: d.gaps,
      selectedOptionId: null,
      resolvedValue: null,
    });
    return true;
  }

  return false;
}

type Submission = {
  changes: UpdateChange[];
  entries: PiiEntry[];
  selectionsOnly: boolean;
  now: string;
};

export function mergeUpdate(state: WorkspaceState, submission: Submission) {
  if (!state.analysis || !state.verificationMeta) return null;
  const { now, changes, entries, selectionsOnly } = submission;
  const a = structuredClone(state.analysis);
  const meta = { ...state.verificationMeta };
  const draft = state.updateDraft;
  const text = selectionsOnly ? '' : draft.text.trim();
  // A retried message cannot append a duplicate source, re-answer questions or inflate counts.
  if (text && state.sources.at(-1)?.text === text && !Object.keys(draft.choices).length)
    return null;
  const parsed = readNumberedAnswers({ ...draft, text }, a);
  const { invalid } = parsed;
  if (invalid.length && !parsed.choices.size) return null;
  const sourceId = 'update-' + (state.revision + 1);
  const sources = text ? [...state.sources, { id: sourceId, text }] : state.sources;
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

  const changed = new Set<string>();
  const proposals: Decision[] = [];
  let saved = 0;
  let reviews = 0;
  function evidence(span: Span) {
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

  proposals.push(...selectedDecisions(a, parsed, evidence));

  for (const change of changes) {
    const { value, kind, quote, field, correction } = change;
    const spanId = evidence(change.span);
    const span = a.spans.find((s) => s.id === spanId)!;
    if (
      span.verificationStatus === 'unverified' ||
      kind === 'tentative' ||
      tentative.test(quote) ||
      /\?\s*$/.test(quote) ||
      (kind === 'include' && negative.test(quote)) ||
      (kind === 'exclude' && !negative.test(quote)) ||
      (kind === 'field' && negative.test(quote) && !correction) ||
      (/^(yes|no|haan|ok|nahi)$/i.test(value) &&
        a.questions.filter((q) => !q.dismissed && !isQuestionResolved(q)).length > 1)
    ) {
      if (!a.ambiguousItems.some((item) => item.term === quote)) {
        const id = nextId();
        span.kind = 'ambiguous';
        a.ambiguousItems.push({
          id,
          term: quote,
          spanId,
          origin: 'needs_review',
          reason: 'Clarify this point in the shared input to update the brief.',
        });
        meta.downgradedItemIds = [...meta.downgradedItemIds, id];
        span.linkedItemIds.push(id);
        reviews++;
      }
      continue;
    }
    if (kind === 'missing') {
      if (!a.missingItems.some((m) => normalized(m.label) === normalized(value))) {
        const id = nextId();
        a.missingItems.push({
          id,
          label: value,
          field: field ?? id,
          reason: 'Left open in an update.',
          severity: 'warning',
        });
        span.linkedItemIds.push(id);
        saved++;
      }
      continue;
    }
    proposals.push(...textDecisions(a, change, spanId));
  }

  const groups = groupDecisions(proposals);
  for (const [target, group] of groups) {
    const d = group[0];
    const key =
      d.action === 'set' && target.startsWith('field:')
        ? FieldKeySchema.safeParse(target.slice(6)).data
        : null;
    if (d.action === 'set' && !key) continue;
    const field = a.fields.find((f) => f.key === key);
    const item = a.checklist.find((c) => c.id === target);
    const current = field ?? item;
    const previous = field?.value ?? item?.label;
    const differs = field
      ? normalized(previous ?? '') !== normalized(d.value)
      : item && Boolean(item.excluded) !== (d.action === 'exclude');
    const protectedValue =
      current &&
      previous &&
      isConfirmedOrigin(current.origin) &&
      differs &&
      !d.explicit &&
      !(d.correction && current.origin === 'quote');
    if (group.length > 1 || protectedValue) {
      const alternatives = [...group];
      if (protectedValue)
        alternatives.unshift({
          ...d,
          value: previous,
          action: field ? 'set' : item?.excluded ? 'exclude' : 'include',
        });
      const label = field?.label ?? (key ? fieldLabels[key] : (item?.label ?? 'answer'));
      if (addReview(a, alternatives, label, nextId)) reviews++;
      continue;
    }

    const spanIds = d.spanId ? [d.spanId] : [];
    const origin = d.spanId ? ('quote' as const) : ('user_override' as const);
    const links: string[] = [];
    if (key) {
      const id = field?.id ?? nextId();
      // Repeated client text must never downgrade a human confirmation.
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
      links.push(id);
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
      else if (differs || item.origin !== 'user_override') Object.assign(item, updated);
      links.push(id);
      changed.add('checklist');
    }

    for (const q of a.questions) {
      if (q.dismissed) continue;
      const direct = d.questions.includes(q.id) || (target === q.id && d.action === 'answer');
      const covered =
        q.linkedGapIds.length > 0 && q.linkedGapIds.every((id) => d.gaps.includes(id));
      if (!direct && (!covered || (isQuestionResolved(q) && !differs))) continue;
      markAnswered(q, d, now);
      links.push(q.id);
    }
    for (const id of d.gaps) {
      const gap =
        a.missingItems.find((m) => m.id === id) ?? a.ambiguousItems.find((m) => m.id === id);
      if (
        !gap ||
        (key && 'field' in gap) ||
        a.questions.some((q) => q.settledGapIds?.includes(id))
      )
        continue;
      const anchor = a.questions.find((q) => links.includes(q.id) && isQuestionResolved(q));
      if (anchor) {
        anchor.linkedGapIds = unique([...anchor.linkedGapIds, id]);
        anchor.settledGapIds = unique([...(anchor.settledGapIds ?? []), id]);
        continue;
      }
      // Answers to gaps without a generated question still belong in the brief.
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
      links.push(q.id);
    }
    if (d.spanId) a.spans.find((s) => s.id === d.spanId)?.linkedItemIds.push(...links);
    saved++;
  }
  if (!saved && !reviews) return null;
  if (changed.size) {
    const oldConflicts = a.conflicts;
    a.conflicts = recheckClashes(a, changed);
    const retired = new Set(
      oldConflicts.filter((c) => !a.conflicts.some((now) => now.id === c.id)).map((c) => c.id),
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
  const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
  const answered =
    a.questions.filter(isQuestionResolved).length -
    state.analysis.questions.filter(isQuestionResolved).length;
  const summary = [
    saved && count(saved, 'decision') + ' saved',
    answered > 0 && count(answered, 'question') + ' answered',
    reviews && count(reviews, 'item') + ' to review',
    invalid.length && 'Check unmatched replies: ' + invalid.join(', '),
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
        id: sourceId + '-' + e.id,
        origStart: e.origStart + offset,
        origEnd: e.origEnd + offset,
      })),
    ],
    updateDraft: {
      ...draft,
      choices: {},
      text:
        selectionsOnly ||
        (!saved && !a.questions.some((q) => q.review && !isQuestionResolved(q)))
          ? draft.text
          : invalid.join(', '),
    },
  };
}
