'use client';

import {
  ArrowClockwise,
  ChatCircleText,
  Check,
  CheckCircle,
  Copy,
  EnvelopeSimple,
  WarningCircle,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  PhaseBStatus,
  ProjectType,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';

export interface QuestionsPaneProps {
  analysis: BriefAnalysis;
  projectType: ProjectType | null;
  phaseBStatus: PhaseBStatus | null;
  piiEntries: readonly PiiEntry[];
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  onResolveQuestion: (questionId: string, optionId: string | null) => void;
  onRetryQuestions: () => void;
  isRetryingQuestions?: boolean;
  retryError?: string | null;
}

type CopyChannel = 'whatsapp' | 'email';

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

  // Also highlight when the active ID is a source span backing a linked item
  // (e.g., clicking a field title sets activeItemId to field.spanIds[0]).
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
  onRetryQuestions,
  isRetryingQuestions = false,
  retryError = null,
}: QuestionsPaneProps) {
  const [copyChannel, setCopyChannel] = useState<CopyChannel>('whatsapp');
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'error'>(
    'idle',
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const sortedQuestions = useMemo(
    () => [...analysis.questions].sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  const openCount = useMemo(
    () => sortedQuestions.filter((q) => q.selectedOptionId === null).length,
    [sortedQuestions],
  );

  const hasGaps =
    analysis.missingItems.length > 0 ||
    analysis.ambiguousItems.length > 0 ||
    analysis.conflicts.length > 0;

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
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [activeItemId, sortedQuestions, analysis]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyMessage() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(formattedMessage);
      setCopyFeedback('copied');
      copyTimerRef.current = setTimeout(() => setCopyFeedback('idle'), 2_000);
    } catch {
      setCopyFeedback('error');
      copyTimerRef.current = setTimeout(() => setCopyFeedback('idle'), 2_500);
    }
  }

  return (
    <div ref={containerRef} className="flex min-w-0 flex-col gap-4">
      <div className="rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <ChatCircleText
              size={16}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <h2
              id="heading-questions"
              className="text-sm font-semibold text-ink"
            >
              Blocker-Ranked Questions
            </h2>
          </div>
          <span className="tabular-nums text-[11px] font-medium text-ink-muted">
            {openCount} open / {sortedQuestions.length} total
          </span>
        </div>

        {showRetryBanner && (
          <div
            role="status"
            className="mt-3 rounded-lg border border-badge-unverified-border bg-badge-unverified-bg p-3 text-badge-unverified-fg"
          >
            <div className="flex items-start gap-2">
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
                <p className="mt-0.5 text-[11px] leading-relaxed">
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
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-badge-unverified-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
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
          <p className="mt-3 text-xs leading-relaxed text-ink-muted">
            {hasGaps
              ? 'No clarifying questions loaded yet. Use Retry questions above to generate A/B/C options from verified gaps.'
              : 'No clarifying questions needed — zero open gaps flagged.'}
          </p>
        ) : (
          <ol className="mt-3 space-y-3">
            {sortedQuestions.map((question) => {
              const isActive = isQuestionActive(question, activeItemId, analysis);
              const hasSelection = question.selectedOptionId !== null;

              return (
                <li
                  key={question.id}
                  data-question-id={question.id}
                  className={`rounded-lg border p-3 transition-colors ${
                    isActive
                      ? 'border-accent bg-surface-elevated ring-2 ring-accent'
                      : 'border-line bg-surface-muted'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="tabular-nums inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-fg">
                      {question.rank}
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
                        className="w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="block text-xs font-semibold leading-snug text-ink">
                          {question.prompt}
                        </span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-ink-muted">
                          {question.whyItMatters}
                        </span>
                      </button>

                      {hasSelection && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2 py-0.5 text-[10px] font-medium text-badge-override-fg">
                            <CheckCircle
                              size={11}
                              weight="fill"
                              aria-hidden="true"
                            />
                            <span>Answered</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onResolveQuestion(question.id, null)
                            }
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            <X size={11} weight="bold" aria-hidden="true" />
                            <span>Clear choice</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1.5" role="group" aria-label={`Options for question ${question.rank}`}>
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
                          className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                            isSelected
                              ? 'border-badge-override-border bg-badge-override-bg text-ink'
                              : 'border-line bg-surface text-ink hover:border-accent/50 hover:bg-surface-elevated'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <span
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-semibold ${
                                isSelected
                                  ? 'border-badge-override-fg bg-badge-override-fg text-accent-fg'
                                  : 'border-line bg-surface-muted text-ink'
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
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* Copy for Client panel */}
      <div className="rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Copy for Client
          </h3>

          <div
            role="group"
            aria-label="Follow-up message format"
            className="inline-flex rounded-lg border border-line bg-surface-muted p-0.5"
          >
            <button
              type="button"
              aria-pressed={copyChannel === 'whatsapp'}
              onClick={() => setCopyChannel('whatsapp')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                copyChannel === 'whatsapp'
                  ? 'bg-surface text-ink shadow-xs'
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
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                copyChannel === 'email'
                  ? 'bg-surface text-ink shadow-xs'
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

        <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-muted p-3 font-sans text-[11px] leading-relaxed text-ink">
          {formattedMessage}
        </pre>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-ink-muted">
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
            className="inline-flex min-w-[7.5rem] items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
