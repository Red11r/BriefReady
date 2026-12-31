'use client';

import { ArrowUp, ArrowCounterClockwise, SpinnerGap } from '@phosphor-icons/react';
import { useRef } from 'react';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import { useWorkspace } from './WorkspaceProvider';

export function BriefComposer() {
  const { state, dispatch, updates, isRetryingQuestions } = useWorkspace();
  const input = useRef<HTMLTextAreaElement>(null);
  const { choices, text } = state.updateDraft;
  const count = Object.keys(choices).length;
  const hasDraft = count > 0 || text.trim().length > 0;
  const review = state.analysis?.questions.find(
    (q) => q.review && !q.selectedOptionId && !q.resolvedValue,
  );
  const tooLong = text.length > MAX_BRIEF_CHARS;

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
            {count
              ? count +
                (count === 1 ? ' answer selected' : ' answers selected') +
                ' · Add context if needed'
              : 'Add context or paste a client reply'}
          </label>
          <div className="flex flex-wrap items-center gap-3 text-ink-muted">
            <span role="status">
              {updates.pending ? 'Checking your update…' : state.summary}
            </span>
            {review && (
              <button
                type="button"
                className="font-medium text-badge-clash-fg underline"
                onClick={() => {
                  dispatch({ type: 'SET_ACTIVE_PANE', payload: { pane: 'questions' } });
                  dispatch({ type: 'SET_ACTIVE_ITEM', payload: { itemId: review.id } });
                }}
              >
                Review answers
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
                  <ArrowCounterClockwise size={14} /> Undo last update
                </button>
              )}
            {isRetryingQuestions && <span>Updating questions…</span>}
          </div>
        </div>
        <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-void p-1.5 focus-within:border-ink">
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
                (event.ctrlKey || event.metaKey) &&
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="e.g. Launch in June. Use Razorpay and skip the admin panel."
            className="min-h-10 min-w-0 flex-1 resize-y rounded-xl px-2.5 py-2 text-base leading-6 text-ink outline-none [field-sizing:content] max-h-[22dvh] sm:text-sm"
          />
          {updates.pending ? (
            <button
              key="cancel"
              type="button"
              onClick={(event) => {
                event.preventDefault();
                updates.cancel();
              }}
              className="flex min-h-10 items-center gap-2 px-3 text-sm"
            >
              <SpinnerGap className="motion-safe:animate-spin" /> Cancel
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
              <ArrowUp weight="bold" size={16} />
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
            <span className="hidden sm:inline">Ctrl / ⌘ + Enter to update</span>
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
                Save selected answers only
              </button>
            )}
          </p>
        )}
      </div>
    </form>
  );
}
