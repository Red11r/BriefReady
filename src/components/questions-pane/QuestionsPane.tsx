'use client';

import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowRight,
  ChatCircleText,
  Check,
  CheckCircle,
  Copy,
  EnvelopeSimple,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { scrollWithinPane } from '@/components/workspace/scroll-within-pane';
import {
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import {
  FieldKeySchema,
  type BriefAnalysis,
  type ClarifyingQuestion,
  type FieldKey,
  type PhaseBStatus,
  type ProjectType,
  type QuestionOption,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import { hasUnresolvedGaps, isQuestionResolved } from '@/lib/readiness';

export interface QuestionsPaneProps {
  analysis: BriefAnalysis;
  projectType: ProjectType | null;
  phaseBStatus: PhaseBStatus | null;
  piiEntries: readonly PiiEntry[];
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  onResolveQuestion: (questionId: string, optionId: string | null) => void;
  onEditQuestion?: (payload: {
    questionId: string;
    prompt: string;
    whyItMatters: string;
    options?: QuestionOption[];
  }) => void;
  onAddQuestion?: (payload: {
    id: string;
    prompt: string;
    whyItMatters: string;
    linkedGapIds?: string[];
  }) => void;
  onToggleDismissQuestion?: (questionId: string, dismissed?: boolean) => void;
  onSetClientResponse?: (questionId: string, response: string) => void;
  onConfirmClientResponse?: (questionId: string) => void;
  onApplyResponseToField?: (payload: {
    questionId: string;
    fieldKey: FieldKey;
    fieldLabel: string;
    value: string;
  }) => void;
  onRetryQuestions: () => void;
  isRetryingQuestions?: boolean;
  retryError?: string | null;
}

type CopyChannel = 'whatsapp' | 'email';

const FIELD_LABELS: Record<FieldKey, string> = {
  goal: 'Project Goal',
  audience: 'Target Audience',
  platform: 'Platform',
  deliverables: 'Deliverables',
  budget: 'Budget',
  timeline: 'Timeline',
  tech_stack: 'Tech Stack',
  constraints: 'Constraints',
};

function findApplyTargetField(
  question: ClarifyingQuestion,
  analysis: BriefAnalysis,
): { key: FieldKey; label: string } | null {
  for (const gapId of question.linkedGapIds) {
    const field = analysis.fields.find((f) => f.id === gapId);
    if (field) return { key: field.key, label: field.label };

    const missing = analysis.missingItems.find((m) => m.id === gapId);
    if (missing) {
      const parsedKey = FieldKeySchema.safeParse(missing.field);
      if (parsedKey.success) {
        return { key: parsedKey.data, label: FIELD_LABELS[parsedKey.data] };
      }
    }
  }
  return null;
}

function isQuestionActive(
  question: ClarifyingQuestion,
  activeItemId: string | null,
  analysis: BriefAnalysis,
): boolean {
  if (!activeItemId) return false;
  if (
    question.id === activeItemId ||
    question.linkedGapIds.includes(activeItemId)
  ) {
    return true;
  }

  for (const field of analysis.fields) {
    if (
      field.spanIds.includes(activeItemId) &&
      question.linkedGapIds.includes(field.id)
    ) {
      return true;
    }
  }
  for (const item of analysis.checklist) {
    if (
      item.spanIds.includes(activeItemId) &&
      question.linkedGapIds.includes(item.id)
    ) {
      return true;
    }
  }
  for (const item of analysis.ambiguousItems) {
    if (
      item.spanId === activeItemId &&
      question.linkedGapIds.includes(item.id)
    ) {
      return true;
    }
  }
  for (const conflict of analysis.conflicts) {
    if (
      conflict.rawClaims.some((rc) => rc.spanId === activeItemId) &&
      question.linkedGapIds.includes(conflict.id)
    ) {
      return true;
    }
  }
  return false;
}

export function QuestionsPane({
  analysis,
  projectType,
  phaseBStatus,
  piiEntries,
  activeItemId,
  onSelectItem,
  onResolveQuestion,
  onEditQuestion,
  onAddQuestion,
  onToggleDismissQuestion,
  onSetClientResponse,
  onConfirmClientResponse,
  onApplyResponseToField,
  onRetryQuestions,
  isRetryingQuestions = false,
  retryError = null,
}: QuestionsPaneProps) {
  const [copyChannel, setCopyChannel] = useState<CopyChannel>('whatsapp');
  const { status: copyFeedback, copy } = useCopyFeedback(2_000, 2_500);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editWhy, setEditWhy] = useState('');
  const [editOptions, setEditOptions] = useState<QuestionOption[]>([]);

  const [isAdding, setIsAdding] = useState(false);
  const [newPrompt, setNewPrompt] = useState('');
  const [newWhy, setNewWhy] = useState('');
  const [newGapId, setNewGapId] = useState('');

  const [showDismissed, setShowDismissed] = useState(false);

  const sortedQuestions = useMemo(
    () =>
      [...analysis.questions]
        .filter((q) => !q.dismissed)
        .sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  const dismissedQuestions = useMemo(
    () =>
      [...analysis.questions]
        .filter((q) => Boolean(q.dismissed))
        .sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  const openCount = useMemo(
    () => sortedQuestions.filter((q) => !isQuestionResolved(q)).length,
    [sortedQuestions],
  );

  const gapOptions = useMemo(
    () => [
      ...analysis.conflicts.map((c) => ({ id: c.id, label: `Clash: ${c.title}` })),
      ...analysis.missingItems.map((m) => ({
        id: m.id,
        label: `Missing: ${m.label}`,
      })),
      ...analysis.ambiguousItems.map((a) => ({
        id: a.id,
        label: `Ambiguous: ${a.term}`,
      })),
    ],
    [analysis.conflicts, analysis.missingItems, analysis.ambiguousItems],
  );

  const hasGaps = hasUnresolvedGaps(analysis);

  const showRetryBanner =
    phaseBStatus === 'failed' || (phaseBStatus === 'skipped' && hasGaps);

  const formattedMessage = useMemo(() => {
    const opts = {
      projectType: projectType ?? analysis.detectedProjectType,
      piiEntries,
    };
    return copyChannel === 'whatsapp'
      ? formatWhatsAppFollowUp(sortedQuestions, opts)
      : formatEmailFollowUp(sortedQuestions, opts);
  }, [
    copyChannel,
    sortedQuestions,
    projectType,
    analysis.detectedProjectType,
    piiEntries,
  ]);

  useEffect(() => {
    if (!activeItemId || !containerRef.current) return;
    const match = sortedQuestions.find((q) =>
      isQuestionActive(q, activeItemId, analysis),
    );
    if (!match) return;
    const el = containerRef.current.querySelector<HTMLElement>(
      `[data-question-id="${match.id}"]`,
    );
    if (!el) return;
    scrollWithinPane(containerRef.current, el);
  }, [activeItemId, sortedQuestions, analysis]);

  function handleCopyMessage() {
    void copy(formattedMessage, true);
  }

  function startEditQuestion(question: ClarifyingQuestion) {
    setEditingId(question.id);
    setEditPrompt(question.prompt);
    setEditWhy(question.whyItMatters);
    setEditOptions(question.options.map((opt) => ({ ...opt })));
  }

  function cancelEditQuestion() {
    setEditingId(null);
    setEditPrompt('');
    setEditWhy('');
    setEditOptions([]);
  }

  function saveEditQuestion(questionId: string) {
    if (!onEditQuestion || !editPrompt.trim()) return;
    onEditQuestion({
      questionId,
      prompt: editPrompt,
      whyItMatters: editWhy,
      options: editOptions.length > 0 ? editOptions : undefined,
    });
    cancelEditQuestion();
  }

  function submitNewQuestion() {
    if (!onAddQuestion || !newPrompt.trim()) return;
    const id = `custom-q-${Date.now().toString(36)}`;
    onAddQuestion({
      id,
      prompt: newPrompt,
      whyItMatters: newWhy,
      linkedGapIds: newGapId ? [newGapId] : [],
    });
    setNewPrompt('');
    setNewWhy('');
    setNewGapId('');
    setIsAdding(false);
  }

  return (
    <div ref={containerRef} className="flex min-w-0 flex-col gap-6">
      {/* Blocker-ranked questions */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
          <div className="flex items-center gap-2">
            <ChatCircleText
              size={18}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <h2
              id="heading-questions"
              className="font-display text-lg font-medium tracking-[-0.02em] text-ink"
            >
              Blocker Questions
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="tabular-nums text-xs font-medium text-ink-muted">
              {openCount} open / {sortedQuestions.length}
            </span>
            {onAddQuestion && !isAdding && (
              <button
                type="button"
                onClick={() => setIsAdding(true)}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface/70 px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <Plus size={12} weight="bold" aria-hidden="true" />
                <span>Add</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline add custom question composer */}
        {isAdding && onAddQuestion && (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-line-strong bg-surface-muted/65 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink">Add custom question</p>
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setNewPrompt('');
                  setNewWhy('');
                  setNewGapId('');
                }}
                aria-label="Cancel adding question"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
              >
                <X size={13} weight="bold" aria-hidden="true" />
              </button>
            </div>

            <div>
              <label
                htmlFor="new-question-prompt"
                className="sr-only"
              >
                Question prompt
              </label>
              <textarea
                id="new-question-prompt"
                rows={2}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Ask the client to clarify scope, budget, or timeline…"
                className="w-full resize-y rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              />
            </div>

            <div>
              <label htmlFor="new-question-why" className="sr-only">
                Why it matters
              </label>
              <input
                id="new-question-why"
                type="text"
                value={newWhy}
                onChange={(e) => setNewWhy(e.target.value)}
                placeholder="Why it matters (optional)"
                className="w-full rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              />
            </div>

            {gapOptions.length > 0 && (
              <div>
                <label htmlFor="new-question-gap" className="sr-only">
                  Link to gap
                </label>
                <select
                  id="new-question-gap"
                  value={newGapId}
                  onChange={(e) => setNewGapId(e.target.value)}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  <option value="">Standalone question (unlinked)</option>
                  {gapOptions.map((gap) => (
                    <option key={gap.id} value={gap.id}>
                      {gap.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-muted hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newPrompt.trim()}
                onClick={submitNewQuestion}
                className="inline-flex items-center gap-1 rounded-full bg-accent px-3.5 py-1 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ink"
              >
                <Plus size={12} weight="bold" aria-hidden="true" />
                <span>Add question</span>
              </button>
            </div>
          </div>
        )}

        {showRetryBanner && (
          <div
            role="status"
            className="mt-4 rounded-2xl border border-badge-unverified-border bg-badge-unverified-bg p-3.5 text-badge-unverified-fg"
          >
            <div className="flex items-start gap-2.5">
              <WarningCircle
                size={16}
                weight="bold"
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold">
                  {phaseBStatus === 'failed'
                    ? 'Questions generation failed (partial success)'
                    : 'Questions were skipped for this run'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                  Your verified Source and Brief panes are intact. Retry Phase B
                  using verified structured gaps only (zero raw chat sent).
                </p>
                {retryError && (
                  <p className="mt-1.5 text-[11px] font-medium text-badge-clash-fg">
                    {retryError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={onRetryQuestions}
                  disabled={isRetryingQuestions}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-badge-unverified-border bg-void/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-void focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <ArrowClockwise
                    size={13}
                    weight="bold"
                    aria-hidden="true"
                    className={
                      isRetryingQuestions
                        ? 'animate-spin motion-reduce:animate-none'
                        : ''
                    }
                  />
                  <span>
                    {isRetryingQuestions ? 'Retrying…' : 'Retry questions'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {sortedQuestions.length === 0 ? (
          <p className="mt-4 text-xs leading-relaxed text-ink-muted">
            {hasGaps
              ? 'No active clarifying questions yet. Use Retry questions above or Add to write one manually.'
              : 'No clarifying questions needed — zero open gaps flagged.'}
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {sortedQuestions.map((question, idx) => {
              const isActive = isQuestionActive(
                question,
                activeItemId,
                analysis,
              );
              const isEditing = editingId === question.id;
              const isResolved = isQuestionResolved(question);
              const isPendingConfirmation =
                question.responseStatus === 'needs_confirmation';
              const isCustomAnswered =
                question.responseStatus === 'answered_custom';
              const isUserEdited =
                question.origin === 'user_override' || Boolean(question.isCustom);
              const applyTarget = isResolved
                ? findApplyTargetField(question, analysis)
                : null;
              const answerValueToApply = (
                question.clientResponse ??
                question.resolvedValue ??
                ''
              ).trim();

              return (
                <li
                  key={question.id}
                  data-question-id={question.id}
                  className={`rounded-xl px-2 py-4 transition-colors ${
                    isActive ? 'bg-surface ring-1 ring-ink/50' : ''
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <label
                        htmlFor={`edit-q-prompt-${question.id}`}
                        className="sr-only"
                      >
                        Edit question prompt
                      </label>
                      <textarea
                        id={`edit-q-prompt-${question.id}`}
                        rows={2}
                        value={editPrompt}
                        onChange={(e) => setEditPrompt(e.target.value)}
                        className="w-full resize-y rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                      />
                      <label
                        htmlFor={`edit-q-why-${question.id}`}
                        className="sr-only"
                      >
                        Edit why it matters
                      </label>
                      <input
                        id={`edit-q-why-${question.id}`}
                        type="text"
                        value={editWhy}
                        onChange={(e) => setEditWhy(e.target.value)}
                        placeholder="Why it matters"
                        className="w-full rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                      />
                      {editOptions.length > 0 && (
                        <div className="space-y-1.5">
                          {editOptions.map((opt, optIdx) => (
                            <div
                              key={opt.id}
                              className="flex items-start gap-2 rounded-lg border border-line bg-surface-muted/50 p-2"
                            >
                              <span className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] font-semibold text-ink-muted">
                                {opt.label}
                              </span>
                              <div className="min-w-0 flex-1 space-y-1">
                                <input
                                  type="text"
                                  aria-label={`Option ${opt.label} text`}
                                  value={opt.text}
                                  onChange={(e) => {
                                    const next = [...editOptions];
                                    next[optIdx] = {
                                      ...next[optIdx],
                                      text: e.target.value,
                                    };
                                    setEditOptions(next);
                                  }}
                                  className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                                />
                                <input
                                  type="text"
                                  aria-label={`Option ${opt.label} impact`}
                                  value={opt.impact}
                                  onChange={(e) => {
                                    const next = [...editOptions];
                                    next[optIdx] = {
                                      ...next[optIdx],
                                      impact: e.target.value,
                                    };
                                    setEditOptions(next);
                                  }}
                                  placeholder="Impact"
                                  className="w-full rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!editPrompt.trim()}
                          onClick={() => saveEditQuestion(question.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-fg hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ink"
                        >
                          <Check size={12} weight="bold" aria-hidden="true" />
                          <span>Save question</span>
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditQuestion}
                          className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-muted hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                        >
                          <X size={12} weight="bold" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start gap-2.5">
                        <span className="tabular-nums inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-surface-elevated px-1.5 text-[11px] font-semibold text-ink">
                          {idx + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            aria-pressed={isActive}
                            onClick={() =>
                              onSelectItem(
                                isActive
                                  ? null
                                  : (question.linkedGapIds[0] ?? question.id),
                              )
                            }
                            className="w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <span className="block break-words text-xs font-semibold leading-snug text-ink">
                              {question.prompt}
                            </span>
                            <span className="mt-1 block break-words text-[11px] leading-relaxed text-ink-muted">
                              {question.whyItMatters}
                            </span>
                          </button>

                          {/* Status badges & question actions */}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isResolved && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2 py-0.5 text-[10px] font-medium text-badge-override-fg">
                                  <CheckCircle
                                    size={11}
                                    weight="fill"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {isCustomAnswered
                                      ? 'Client reply confirmed'
                                      : 'Answered'}
                                  </span>
                                </span>
                              )}

                              {isPendingConfirmation && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-badge-unverified-border bg-badge-unverified-bg px-2 py-0.5 text-[10px] font-medium text-badge-unverified-fg">
                                  <WarningCircle
                                    size={11}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Needs confirmation</span>
                                </span>
                              )}

                              {isUserEdited && !isResolved && (
                                <StatusBadge variant="user_override" size="sm" />
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {onEditQuestion && (
                                <button
                                  type="button"
                                  onClick={() => startEditQuestion(question)}
                                  aria-label={`Edit question ${idx + 1}`}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                >
                                  <PencilSimple
                                    size={11}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Edit</span>
                                </button>
                              )}

                              {onToggleDismissQuestion && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onToggleDismissQuestion(question.id, true)
                                  }
                                  aria-label={`Dismiss question ${idx + 1}`}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted hover:text-badge-clash-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                >
                                  <Trash
                                    size={11}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                  <span>Dismiss</span>
                                </button>
                              )}

                              {question.selectedOptionId !== null && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onResolveQuestion(question.id, null)
                                  }
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                >
                                  <X size={11} weight="bold" aria-hidden="true" />
                                  <span>Clear choice</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* A/B/C quick-pick options */}
                      {question.options.length > 0 && (
                        <div
                          className="mt-3 space-y-1.5"
                          role="group"
                          aria-label={`Options for question ${idx + 1}`}
                        >
                          {question.options.map((option) => {
                            const isSelected =
                              question.selectedOptionId === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() =>
                                  onResolveQuestion(
                                    question.id,
                                    isSelected ? null : option.id,
                                  )
                                }
                                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                                  isSelected
                                    ? 'border-badge-override-border bg-badge-override-bg text-ink'
                                    : 'border-line bg-surface-muted/70 text-ink hover:border-line-strong hover:bg-surface'
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <span
                                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
                                      isSelected
                                        ? 'border-badge-override-fg bg-badge-override-fg text-void'
                                        : 'border-line-strong bg-transparent text-ink-muted'
                                    }`}
                                  >
                                    {isSelected ? (
                                      <Check
                                        size={10}
                                        weight="bold"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      option.label
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <span className="block break-words text-xs font-medium text-ink">
                                      {option.text}
                                    </span>
                                    <span className="mt-0.5 block break-words text-[11px] text-ink-muted">
                                      Impact: {option.impact}
                                    </span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Per-question client response input (local-only, requires explicit confirm) */}
                      {onSetClientResponse && (
                        <div className="mt-3 rounded-xl border border-line bg-surface-muted/40 p-2.5">
                          <label
                            htmlFor={`client-reply-${question.id}`}
                            className="block text-[10.5px] font-medium text-ink-subtle"
                          >
                            Client response (optional · stays local)
                          </label>
                          <textarea
                            id={`client-reply-${question.id}`}
                            rows={2}
                            value={question.clientResponse ?? ''}
                            onChange={(e) =>
                              onSetClientResponse(question.id, e.target.value)
                            }
                            placeholder="Paste or type what the client replied…"
                            className="mt-1.5 w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                          />
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {isPendingConfirmation && onConfirmClientResponse && (
                              <button
                                type="button"
                                onClick={() =>
                                  onConfirmClientResponse(question.id)
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2.5 py-1 text-[11px] font-medium text-badge-override-fg transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-ink"
                              >
                                <Check
                                  size={11}
                                  weight="bold"
                                  aria-hidden="true"
                                />
                                <span>Confirm answer</span>
                              </button>
                            )}

                            {question.clientResponse && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSetClientResponse(question.id, '')
                                }
                                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                              >
                                <X size={11} weight="bold" aria-hidden="true" />
                                <span>Clear reply</span>
                              </button>
                            )}

                            {applyTarget &&
                              answerValueToApply &&
                              onApplyResponseToField && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onApplyResponseToField({
                                      questionId: question.id,
                                      fieldKey: applyTarget.key,
                                      fieldLabel: applyTarget.label,
                                      value: answerValueToApply,
                                    })
                                  }
                                  className="ml-auto inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-ink"
                                >
                                  <span>Apply to {applyTarget.label}</span>
                                  <ArrowRight
                                    size={11}
                                    weight="bold"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        {/* Soft-dismissed questions recovery */}
        {dismissedQuestions.length > 0 && onToggleDismissQuestion && (
          <div className="mt-4 border-t border-line pt-3">
            <button
              type="button"
              aria-expanded={showDismissed}
              onClick={() => setShowDismissed((prev) => !prev)}
              className="text-[11px] font-medium text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              {showDismissed ? 'Hide' : 'Show'} dismissed questions (
              {dismissedQuestions.length})
            </button>

            {showDismissed && (
              <ul className="mt-2 space-y-1.5">
                {dismissedQuestions.map((question) => (
                  <li
                    key={question.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-line bg-surface-muted/40 px-3 py-2 text-xs text-ink-muted"
                  >
                    <span className="min-w-0 flex-1 break-words line-through">
                      {question.prompt}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleDismissQuestion(question.id, false)
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-ink hover:border-line-strong focus-visible:outline-2 focus-visible:outline-ink"
                    >
                      <ArrowCounterClockwise
                        size={11}
                        weight="bold"
                        aria-hidden="true"
                      />
                      <span>Restore</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Copy for Client section */}
      <div className="border-t border-line pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-ink">Copy for Client</h3>

          <div
            role="group"
            aria-label="Follow-up message format"
            className="inline-flex rounded-full border border-line bg-surface-muted p-0.5"
          >
            <button
              type="button"
              aria-pressed={copyChannel === 'whatsapp'}
              onClick={() => setCopyChannel('whatsapp')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                copyChannel === 'whatsapp'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <WhatsappLogo
                size={13}
                weight={copyChannel === 'whatsapp' ? 'fill' : 'regular'}
                aria-hidden="true"
              />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              aria-pressed={copyChannel === 'email'}
              onClick={() => setCopyChannel('email')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                copyChannel === 'email'
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <EnvelopeSimple
                size={13}
                weight={copyChannel === 'email' ? 'fill' : 'regular'}
                aria-hidden="true"
              />
              <span>Email</span>
            </button>
          </div>
        </div>

        <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-surface-muted p-4 font-sans text-xs leading-relaxed text-ink/90">
          {formattedMessage}
        </pre>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-ink-subtle">
            {piiEntries.length > 0
              ? 'Open questions only · PII restored locally on copy'
              : 'Open questions only — resolved choices omitted'}
          </span>

          <span className="sr-only" aria-live="polite">
            {copyFeedback === 'copied'
              ? 'Follow-up message copied to clipboard'
              : copyFeedback === 'error'
                ? 'Could not copy follow-up message to clipboard'
                : ''}
          </span>

          <button
            type="button"
            onClick={handleCopyMessage}
            className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {copyFeedback === 'copied' ? (
              <>
                <Check size={13} weight="bold" aria-hidden="true" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy size={13} weight="bold" aria-hidden="true" />
                <span>
                  {copyFeedback === 'error' ? 'Copy failed' : 'Copy message'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
