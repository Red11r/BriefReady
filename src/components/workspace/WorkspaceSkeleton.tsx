'use client';

import {
  ArrowLeft,
  ChatCircleText,
  FileText,
  ListChecks,
  Warning,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PROJECT_TYPE_LABELS, type BadgeVariant } from '@/lib/constants';
import type { SampleBrief, Severity, Span } from '@/lib/contracts';

export interface WorkspaceSkeletonProps {
  sample: SampleBrief;
  onBack: () => void;
}

type PaneId = 'source' | 'brief' | 'questions';

function getSpanBadgeVariant(span: Span): BadgeVariant {
  if (span.verificationStatus === 'unverified') return 'needs_review';
  if (span.kind === 'clash') return 'scope_clash';
  if (span.kind === 'ambiguous') return 'needs_review';
  return 'quote';
}

function getSeverityClasses(severity: Severity): string {
  switch (severity) {
    case 'blocker':
      return 'bg-badge-clash-bg text-badge-clash-fg border-badge-clash-border';
    case 'warning':
      return 'bg-badge-unverified-bg text-badge-unverified-fg border-badge-unverified-border';
    default:
      return 'bg-badge-fallback-bg text-badge-fallback-fg border-badge-fallback-border';
  }
}

export function WorkspaceSkeleton({ sample, onBack }: WorkspaceSkeletonProps) {
  const [activePane, setActivePane] = useState<PaneId>('source');

  const { analysis, verificationMeta } = sample.response;
  const projectTypeLabel = analysis.detectedProjectType
    ? PROJECT_TYPE_LABELS[analysis.detectedProjectType]
    : 'Undetected';
  const sortedQuestions = [...analysis.questions].sort(
    (a, b) => a.rank - b.rank,
  );
  const hasConflicts = analysis.conflicts.length > 0;

  const tabs: ReadonlyArray<{
    id: PaneId;
    label: string;
    count: number;
    Icon: typeof FileText;
  }> = [
    {
      id: 'source',
      label: 'Source',
      count: analysis.spans.length,
      Icon: FileText,
    },
    {
      id: 'brief',
      label: 'Brief',
      count: analysis.fields.length,
      Icon: ListChecks,
    },
    {
      id: 'questions',
      label: 'Questions',
      count: sortedQuestions.length,
      Icon: ChatCircleText,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-surface-muted text-ink">
      <header className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeft size={14} weight="bold" aria-hidden="true" />
              <span>Back to samples</span>
            </button>

            <div className="hidden h-5 w-px bg-line sm:block" aria-hidden="true" />

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-ink">
                  BriefReady
                </span>
                <span className="hidden truncate text-xs text-ink-muted sm:inline">
                  / {sample.title}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-ink">
              {projectTypeLabel}
            </span>
            <StatusBadge variant="demo_fallback" size="sm" />
            {hasConflicts && <StatusBadge variant="scope_clash" size="sm" />}
          </div>
        </div>

        {/* Responsive tab switcher (< lg) */}
        <div
          role="tablist"
          aria-label="Workspace panes"
          className="grid grid-cols-3 border-t border-line bg-surface lg:hidden"
        >
          {tabs.map(({ id, label, count, Icon }) => {
            const isSelected = activePane === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                id={`tab-${id}`}
                aria-selected={isSelected}
                aria-controls={`pane-${id}`}
                onClick={() => setActivePane(id)}
                className={`inline-flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-accent ${
                  isSelected
                    ? 'border-accent text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Icon
                  size={14}
                  weight={isSelected ? 'fill' : 'regular'}
                  aria-hidden="true"
                />
                <span>{label}</span>
                <span className="tabular-nums rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] text-ink-muted">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-3">
        {/* LEFT PANE: Source */}
        <section
          id="pane-source"
          role="region"
          aria-labelledby="heading-source"
          className={`flex min-w-0 flex-col gap-4 ${
            activePane === 'source' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <FileText
                  size={16}
                  weight="duotone"
                  aria-hidden="true"
                  className="text-ink-muted"
                />
                <h2
                  id="heading-source"
                  className="text-sm font-semibold text-ink"
                >
                  Source Brief
                </h2>
              </div>
              <span className="tabular-nums text-[11px] text-ink-muted">
                {sample.rawText.length.toLocaleString('en-US')} chars
              </span>
            </div>

            <div className="mt-3 max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-muted p-3 text-xs leading-relaxed text-ink">
              {sample.rawText}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Extracted Spans ({analysis.spans.length})
              </h3>
              <span className="tabular-nums text-[11px] text-ink-muted">
                {verificationMeta.exactCount} exact ·{' '}
                {verificationMeta.normalizedCount} norm ·{' '}
                {verificationMeta.unverifiedCount} unverified
              </span>
            </div>

            {analysis.spans.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No source spans extracted yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {analysis.spans.map((span) => (
                  <li
                    key={span.id}
                    className="rounded-lg border border-line bg-surface-muted p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusBadge
                        variant={getSpanBadgeVariant(span)}
                        size="sm"
                      />
                      <span className="tabular-nums text-[11px] text-ink-muted">
                        {span.start !== null && span.end !== null
                          ? `chars ${span.start}–${span.end}`
                          : 'no verified offset'}
                      </span>
                    </div>
                    <p className="mt-1.5 break-words text-xs text-ink">
                      &ldquo;{span.quote}&rdquo;
                    </p>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Kind: {span.kind} · Check: {span.verificationStatus}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {analysis.ambiguousItems.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <h4 className="text-xs font-semibold text-ink">
                  Ambiguous terms ({analysis.ambiguousItems.length})
                </h4>
                <ul className="mt-2 space-y-1.5">
                  {analysis.ambiguousItems.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-lg border border-badge-unverified-border bg-badge-unverified-bg px-2.5 py-2 text-xs text-badge-unverified-fg"
                    >
                      <span className="font-semibold">
                        &ldquo;{item.term}&rdquo;
                      </span>{' '}
                      — {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-1.5">
                <Warning
                  size={15}
                  weight="bold"
                  aria-hidden="true"
                  className="text-badge-unverified-fg"
                />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Missing / TBC Tray ({analysis.missingItems.length})
                </h3>
              </div>
            </div>

            {analysis.missingItems.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No missing fields flagged in this brief.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {analysis.missingItems.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-lg border border-line bg-surface-muted p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {item.label}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${getSeverityClasses(
                          item.severity,
                        )}`}
                      >
                        {item.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                      {item.reason}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* MIDDLE PANE: Brief */}
        <section
          id="pane-brief"
          role="region"
          aria-labelledby="heading-brief"
          className={`flex min-w-0 flex-col gap-4 ${
            activePane === 'brief' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {hasConflicts && (
            <div className="space-y-2.5 rounded-xl border border-badge-clash-border bg-badge-clash-bg p-4">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge variant="scope_clash" size="md" />
                <span className="tabular-nums text-[11px] font-medium text-badge-clash-fg">
                  {analysis.conflicts.length} detected
                </span>
              </div>

              {analysis.conflicts.map((conflict) => (
                <div
                  key={conflict.id}
                  className="rounded-lg border border-badge-clash-border bg-surface p-3"
                >
                  <h3 className="text-xs font-semibold text-ink">
                    {conflict.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {conflict.summary}
                  </p>
                  {conflict.rawClaims.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {conflict.rawClaims.map((claimObj, index) => (
                        <li
                          key={`${conflict.id}-claim-${index}`}
                          className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px] text-ink"
                        >
                          &ldquo;{claimObj.claim}&rdquo;
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <ListChecks
                  size={16}
                  weight="duotone"
                  aria-hidden="true"
                  className="text-ink-muted"
                />
                <h2
                  id="heading-brief"
                  className="text-sm font-semibold text-ink"
                >
                  Structured Brief
                </h2>
              </div>
              <span className="text-[11px] text-ink-muted">
                Read-only Phase 1 preview
              </span>
            </div>

            {analysis.fields.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No brief fields extracted.
              </p>
            ) : (
              <dl className="mt-3 space-y-2.5">
                {analysis.fields.map((field) => (
                  <div
                    key={field.id}
                    className="rounded-lg border border-line bg-surface-muted p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <dt className="text-xs font-semibold text-ink">
                        {field.label}
                      </dt>
                      <StatusBadge variant={field.origin} size="sm" />
                    </div>
                    <dd className="mt-1.5 break-words text-xs leading-relaxed text-ink">
                      {field.value !== null ? (
                        field.value
                      ) : (
                        <span className="italic text-ink-muted">
                          Not specified — tracked in Missing / TBC
                        </span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="border-b border-line pb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Checklist ({analysis.checklist.length})
              </h3>
            </div>

            {analysis.checklist.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No checklist items extracted yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {analysis.checklist.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-lg border border-line bg-surface-muted p-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        {item.label}
                      </span>
                      <StatusBadge variant={item.origin} size="sm" />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase tracking-wide">
                        {item.status.replace('_', ' ')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* RIGHT PANE: Questions */}
        <section
          id="pane-questions"
          role="region"
          aria-labelledby="heading-questions"
          className={`flex min-w-0 flex-col gap-4 ${
            activePane === 'questions' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <ChatCircleText
                  size={16}
                  weight="duotone"
                  aria-hidden="true"
                  className="text-ink-muted"
                />
                <h2
                  id="heading-questions"
                  className="text-sm font-semibold text-ink"
                >
                  Blocker-Ranked Questions
                </h2>
              </div>
              <span className="tabular-nums text-[11px] text-ink-muted">
                {sortedQuestions.length} open
              </span>
            </div>

            {sortedQuestions.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                No clarifying questions generated for this brief.
              </p>
            ) : (
              <ol className="mt-3 space-y-3">
                {sortedQuestions.map((question) => (
                  <li
                    key={question.id}
                    className="rounded-lg border border-line bg-surface-muted p-3"
                  >
                    <div className="flex items-start gap-2">
                      <span className="tabular-nums inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-fg">
                        {question.rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold leading-snug text-ink">
                          {question.prompt}
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                          {question.whyItMatters}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 space-y-1.5">
                      {question.options.map((option) => (
                        <div
                          key={option.id}
                          className="rounded-md border border-line bg-surface px-2.5 py-2"
                        >
                          <div className="flex items-start gap-2">
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-line bg-surface-muted text-[10px] font-semibold text-ink">
                              {option.label}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs text-ink">{option.text}</p>
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                Impact: {option.impact}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
