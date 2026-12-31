'use client';

import { ArrowCounterClockwise, ArrowUp, SpinnerGap, X } from '@phosphor-icons/react';
import { useMemo, useRef } from 'react';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import { isQuestionResolved } from '@/lib/readiness';
import { useWorkspace } from './WorkspaceProvider';

export function BriefComposer() {
  const { state, dispatch, updates, isRetryingQuestions } = useWorkspace();
  const input = useRef<HTMLTextAreaElement>(null);
  const { choices, text } = state.updateDraft;
  const tooLong = text.length > MAX_BRIEF_CHARS;

  // Compute mention-tag chips (`Q1 · B`, `Q2 · A`) using the exact same open-question order as QuestionsPane.
  const taggedAnswers = useMemo(() => {
    const analysis = state.analysis;
    if (!analysis) return [];
    const orderedOpen = [...analysis.questions]
      .filter((q) => !q.dismissed && !isQuestionResolved(q))
      .sort((a, b) => a.rank - b.rank);
    const labelById = new Map<string, string>();
    orderedOpen.forEach((q, idx) => labelById.set(q.id, `Q${idx + 1}`));

    return Object.entries(choices).flatMap(([questionId, optionId]) => {
      const question = analysis.questions.find((q) => q.id === questionId);
      const option = question?.options.find((o) => o.id === optionId);
      if (!question || !option) return [];
      return [
        {
          questionId,
          tag: labelById.get(questionId) ?? `Q${question.rank}`,
          optionLabel: option.label,
          optionText: option.text,
          prompt: question.prompt,
        },
      ];
    });
  }, [state.analysis, choices]);

  const count = taggedAnswers.length;
  const hasDraft = count > 0 || text.trim().length > 0;
  const conflictCount = state.analysis?.pendingConflicts?.length ?? 0;

  function removeTag(questionId: string) {
    updates.clearError();
    dispatch({ type: 'STAGE_OPTION', questionId, optionId: null });
    input.current?.focus();
  }

  function jumpToQuestion(questionId: string) {
    dispatch({ type: 'SET_ACTIVE_PANE', payload: { pane: 'questions' } });
    dispatch({ type: 'SET_ACTIVE_ITEM', payload: { itemId: questionId } });
  }

  return (
    <form
      aria-label="Update brief"
      data-pet-perch="bar"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasDraft && !tooLong) void updates.submit();
        else input.current?.focus();
      }}
      className="sticky bottom-0 z-10 shrink-0 border-t border-line bg-surface px-4 py-3 sm:px-6"
    >
      <div className="mx-auto max-w-5xl">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
          <label className="font-medium text-ink" htmlFor="brief-update">
            {count > 0
              ? `${count} ${count === 1 ? 'answer' : 'answers'} tagged · Add context or update`
              : 'Add context or paste a client reply'}
          </label>
          <div className="flex flex-wrap items-center gap-3 text-ink-muted">
            <span role="status">
              {updates.pending ? 'Updating brief…' : state.summary}
            </span>
            {conflictCount > 0 && (
              <button
                type="button"
                className="font-medium text-badge-clash-fg underline"
                onClick={() => {
                  const first = state.analysis?.pendingConflicts?.[0];
                  if (!first) return;
                  dispatch({ type: 'SET_ACTIVE_PANE', payload: { pane: 'brief' } });
                  dispatch({ type: 'SET_ACTIVE_ITEM', payload: { itemId: first.targetId } });
                }}
              >
                {conflictCount} {conflictCount === 1 ? 'conflict' : 'conflicts'} to review
              </button>
            )}
            {state.undo &&
              !updates.pending &&
              !count &&
              (!text || state.undo.updateDraft.text === text) && (
                <button
                  type="button"
                  onClick={updates.undo}
                  className="inline-flex items-center gap-1 font-medium text-ink hover:underline"
                >
                  <ArrowCounterClockwise size={14} aria-hidden="true" /> Undo last update
                </button>
              )}
            {isRetryingQuestions && <span>Updating questions…</span>}
          </div>
        </div>

        {/* Unified mention-tag + multiline composer box */}
        <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-void p-1.5 focus-within:border-ink">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {taggedAnswers.length > 0 && (
              <div
                aria-label="Selected answer tags"
                className="flex flex-wrap items-center gap-1.5 px-1.5 pt-1"
              >
                {taggedAnswers.map((chip) => (
                  <span
                    key={chip.questionId}
                    title={`${chip.tag}: ${chip.prompt} → ${chip.optionLabel}. ${chip.optionText}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg pl-2 pr-1 py-0.5 text-[11px] font-medium text-badge-override-fg"
                  >
                    <button
                      type="button"
                      onClick={() => jumpToQuestion(chip.questionId)}
                      className="inline-flex min-w-0 items-center gap-1 truncate hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink rounded-full"
                    >
                      <span className="font-semibold">@{chip.tag}</span>
                      <span aria-hidden="true">·</span>
                      <span>{chip.optionLabel}</span>
                    </button>
                    <button
                      type="button"
                      disabled={updates.pending}
                      onClick={() => removeTag(chip.questionId)}
                      aria-label={`Remove ${chip.tag} option ${chip.optionLabel}`}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full hover:bg-badge-override-fg/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink disabled:opacity-45"
                    >
                      <X size={10} weight="bold" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <textarea
              id="brief-update"
              name="update"
              ref={input}
              rows={1}
              value={text}
              readOnly={updates.pending}
              aria-invalid={tooLong}
              aria-describedby="update-hint"
              onChange={(event) => {
                updates.clearError();
                dispatch({ type: 'SET_UPDATE_TEXT', text: event.target.value });
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Backspace' &&
                  text.length === 0 &&
                  taggedAnswers.length > 0 &&
                  !updates.pending
                ) {
                  event.preventDefault();
                  removeTag(taggedAnswers[taggedAnswers.length - 1].questionId);
                  return;
                }
                if (
                  (event.ctrlKey || event.metaKey) &&
                  event.key === 'Enter' &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                taggedAnswers.length > 0
                  ? 'Add any extra context, or press Update brief…'
                  : 'e.g. Launch in June. Use Razorpay and skip the admin panel.'
              }
              className="min-h-10 min-w-0 w-full resize-y rounded-xl bg-transparent px-2.5 py-2 text-base leading-6 text-ink outline-none [field-sizing:content] max-h-[22dvh] sm:text-sm"
            />
          </div>

          {updates.pending ? (
            <button
              key="cancel"
              type="button"
              onClick={(event) => {
                event.preventDefault();
                updates.cancel();
              }}
              className="flex min-h-10 shrink-0 items-center gap-2 px-3 text-sm"
            >
              <SpinnerGap className="motion-safe:animate-spin" aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button
              key="submit"
              type="submit"
              disabled={!hasDraft || tooLong}
              className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-accent px-3.5 text-sm font-medium text-accent-fg transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              <span className="sr-only sm:not-sr-only">Update brief</span>
              <span aria-hidden="true" className="sm:hidden">
                Update
              </span>
              <ArrowUp weight="bold" size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          id="update-hint"
          className="mt-1.5 flex flex-wrap justify-between gap-2 text-[11px] text-ink-muted"
        >
          <span>
            {state.piiEnabled ? 'PII masking on' : 'PII masking off'} · Text updates use AI
          </span>
          {tooLong ? (
            <span role="alert">Shorten by {text.length - MAX_BRIEF_CHARS} characters.</span>
          ) : (
            <span className="hidden sm:inline">
              {count > 0 ? 'Backspace removes last tag · ' : ''}Ctrl / ⌘ + Enter to update
            </span>
          )}
        </div>

        {updates.error && (
          <p role="alert" className="mt-1 text-xs text-badge-clash-fg">
            {updates.error}
            {count > 0 && text.trim() && (
              <button
                type="button"
                className="ml-2 font-medium underline"
                onClick={() => void updates.submit(true)}
              >
                Save tagged answers only
              </button>
            )}
          </p>
        )}
      </div>
    </form>
  );
}
