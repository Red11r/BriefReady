'use client';

import {
  Eye,
  EyeSlash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { OverlayScrollArea } from '@/components/ui/OverlayScrollArea';
import type { SourceEntry, Span } from '@/lib/contracts';
import { buildMaskedDisplay } from '@/lib/pii';
import { buildRenderRuns, type RenderHighlight } from '@/lib/verifier';

export interface SpanJumpTarget {
  spanId: string;
  sourceId?: string;
  nonce: number;
}

export interface SourcePaneProps {
  sources: readonly SourceEntry[];
  rawText: string;
  spans: readonly Span[];
  jumpTarget: SpanJumpTarget | null;
  onSelectSpan?: (spanId: string, linkedItemIds: string[]) => void;
  onDismissWarning: (sourceId: string) => void;
}

const HIGHLIGHT_CLASSES: Record<Exclude<RenderHighlight, 'none'>, string> = {
  verified: 'source-mark-verified',
  ambiguous: 'source-mark-ambiguous',
  clash: 'source-mark-clash',
};

const ACTIVE_HIGHLIGHT_RING: Record<Exclude<RenderHighlight, 'none'>, string> = {
  verified: 'ring-2 ring-badge-verified-fg/80 ring-offset-1 ring-offset-void',
  ambiguous: 'ring-2 ring-badge-unverified-fg/85 ring-offset-1 ring-offset-void',
  clash: 'ring-2 ring-badge-clash-fg/85 ring-offset-1 ring-offset-void',
};

interface FormattedTimestamp {
  label: string;
  title: string;
}

function formatSubmittedTimestamp(iso: string): FormattedTimestamp | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfToday.getDate() - 1);
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );

  let timeStr = '';
  let fullTitle = '';
  try {
    timeStr = date.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    fullTitle = date.toLocaleString([], {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    timeStr = date.toISOString().slice(11, 16);
    fullTitle = date.toISOString();
  }

  let label: string;
  if (startOfDate.getTime() === startOfToday.getTime()) {
    label = timeStr;
  } else if (startOfDate.getTime() === startOfYesterday.getTime()) {
    label = 'Yesterday';
  } else if (date.getFullYear() === now.getFullYear()) {
    try {
      label = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch {
      label = date.toISOString().slice(5, 10);
    }
  } else {
    try {
      label = date.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      label = date.toISOString().slice(0, 10);
    }
  }

  return { label, title: fullTitle };
}

export function SourcePane({
  sources,
  rawText,
  spans,
  jumpTarget,
  onSelectSpan,
  onDismissWarning,
}: SourcePaneProps) {
  const [maskPreview, setMaskPreview] = useState(false);
  const [activeSpanId, setActiveSpanId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveSources = useMemo<readonly SourceEntry[]>(() => {
    if (sources.length > 0) return sources;
    if (!rawText) return [];
    return [
      {
        id: 'src-1',
        label: 'Source 1: Original brief',
        text: rawText,
        submittedAt: '',
        piiEntries: [],
        warning: null,
      },
    ];
  }, [sources, rawText]);

  const totalPiiCount = useMemo(
    () =>
      effectiveSources.reduce(
        (sum, entry) => sum + entry.piiEntries.length,
        0,
      ),
    [effectiveSources],
  );

  // Partition spans by sourceId (legacy/Turn-0 spans without sourceId attach to first source).
  const spansBySourceId = useMemo(() => {
    const map = new Map<string, Span[]>();
    const defaultSourceId = effectiveSources[0]?.id ?? 'src-1';
    for (const src of effectiveSources) {
      map.set(src.id, []);
    }
    for (const span of spans) {
      const targetId =
        span.sourceId && map.has(span.sourceId)
          ? span.sourceId
          : defaultSourceId;
      const list = map.get(targetId);
      if (list) list.push(span);
    }
    return map;
  }, [effectiveSources, spans]);

  useEffect(() => {
    if (!jumpTarget) return;
    setActiveSpanId(jumpTarget.spanId);

    const frame = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      const target = container.querySelector<HTMLElement>(
        `[data-span-id~="${CSS.escape(jumpTarget.spanId)}"]`,
      );
      if (!target) return;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'center',
      });
    });

    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = setTimeout(() => {
      setActiveSpanId((curr) => (curr === jumpTarget.spanId ? null : curr));
    }, 2800);

    return () => {
      cancelAnimationFrame(frame);
      if (fadeTimerRef.current) {
        clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };
  }, [jumpTarget]);

  const unverifiedSpanCount = useMemo(
    () => spans.filter((s) => s.verificationStatus === 'unverified').length,
    [spans],
  );

  return (
    <div
      ref={containerRef}
      className="flex min-h-0 flex-1 flex-col bg-void"
    >
      {/* Pane header */}
      <div
        data-pet-perch="pane-ribbon"
        className="sticky top-0 z-10 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line bg-void/95 pl-3 pr-2 backdrop-blur-sm"
      >
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="font-display text-[17px] font-medium leading-none tracking-[-0.015em] text-ink">
            <span className="text-trim">Source</span>
          </h2>
          <span className="font-mono text-[12px] font-medium leading-none text-ink-subtle tabular-nums">
            {effectiveSources.length}
          </span>
          {unverifiedSpanCount > 0 ? (
            <span
              title={`${unverifiedSpanCount} unverified quote(s) excluded from highlights and Readiness`}
              className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium leading-none text-badge-unverified-fg tabular-nums"
            >
              <WarningCircle size={11} weight="bold" aria-hidden="true" className="shrink-0" />
              <span>{unverifiedSpanCount}</span>
            </span>
          ) : null}
        </div>

        {(() => {
          const isMaskedView = maskPreview && totalPiiCount > 0;
          const tipText =
            totalPiiCount === 0
              ? 'No PII detected'
              : isMaskedView
                ? 'Show original'
                : 'Preview masked PII';
          return (
            <span title={tipText} className="inline-flex shrink-0">
              <button
                type="button"
                onClick={() => setMaskPreview((prev) => !prev)}
                aria-pressed={isMaskedView}
                aria-label={tipText}
                disabled={totalPiiCount === 0}
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 ease-[var(--ease-out)] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-40 ${
                  isMaskedView
                    ? 'bg-badge-override-bg text-badge-override-fg'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <span className="relative block h-4 w-4">
                  <EyeSlash
                    size={16}
                    weight="regular"
                    aria-hidden="true"
                    className={`absolute inset-0 transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                      isMaskedView ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <Eye
                    size={16}
                    weight="regular"
                    aria-hidden="true"
                    className={`absolute inset-0 transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                      isMaskedView ? 'opacity-0' : 'opacity-100'
                    }`}
                  />
                </span>
              </button>
            </span>
          );
        })()}
      </div>

      {/* Scrollable unified Original brief + Follow-ups */}
      <OverlayScrollArea
        className="bg-surface-muted/35"
        scrollClassName="p-2.5"
        contentClassName="space-y-3"
      >
        {effectiveSources.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-subtle">
            No source messages recorded yet.
          </p>
        ) : (
          <>
            {(() => {
              const renderSourceBody = (
                entry: SourceEntry,
                inlineMeta?: React.ReactNode,
              ) => {
                const sourceSpans = spansBySourceId.get(entry.id) ?? [];
                const display =
                  maskPreview && entry.piiEntries.length > 0
                    ? buildMaskedDisplay(
                        entry.text,
                        sourceSpans,
                        entry.piiEntries,
                      )
                    : { text: entry.text, spans: sourceSpans };
                const runs = buildRenderRuns(display.text.length, display.spans);
                const showWarning =
                  entry.warning !== null &&
                  entry.warning !== undefined &&
                  !entry.warning.dismissed;

                return (
                  <div key={entry.id} data-source-id={entry.id}>
                    {showWarning && entry.warning ? (
                      <div
                        role="note"
                        className="mb-2.5 flex items-start justify-between gap-2.5 rounded-xl border border-badge-unverified-border bg-badge-unverified-bg px-3 py-2 text-badge-unverified-fg"
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <WarningCircle
                            size={14}
                            weight="bold"
                            aria-hidden="true"
                            className="mt-0.5 shrink-0"
                          />
                          <div className="min-w-0 text-[11.5px] leading-snug">
                            <span className="font-semibold">
                              Unverified ·{' '}
                            </span>
                            <span className="text-ink/90">
                              {entry.warning.message}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDismissWarning(entry.id)}
                          aria-label={`Dismiss warning for ${entry.label}`}
                          className="shrink-0 rounded-full p-0.5 text-badge-unverified-fg transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-unverified-fg"
                        >
                          <X size={13} weight="bold" aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}

                    <div className="flow-root whitespace-pre-wrap break-words text-[13px] leading-[1.68] text-ink/95">
                      {inlineMeta}
                      {runs.map((run) => {
                        const segment = display.text.slice(run.start, run.end);
                        if (run.highlight === 'none') {
                          return (
                            <span key={`${entry.id}-${run.start}-${run.end}`}>
                              {segment}
                            </span>
                          );
                        }

                        const isJumpActive =
                          activeSpanId !== null &&
                          run.spanIds.includes(activeSpanId);

                        return (
                          <mark
                            key={`${entry.id}-${run.start}-${run.end}`}
                            data-span-id={run.spanIds.join(' ')}
                            role={onSelectSpan ? 'button' : undefined}
                            tabIndex={onSelectSpan ? 0 : undefined}
                            onClick={
                              onSelectSpan
                                ? () =>
                                    onSelectSpan(
                                      run.spanIds[0],
                                      run.linkedItemIds,
                                    )
                                : undefined
                            }
                            onKeyDown={
                              onSelectSpan
                                ? (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      onSelectSpan(
                                        run.spanIds[0],
                                        run.linkedItemIds,
                                      );
                                    }
                                  }
                                : undefined
                            }
                            className={`${HIGHLIGHT_CLASSES[run.highlight]} ${
                              isJumpActive
                                ? ACTIVE_HIGHLIGHT_RING[run.highlight]
                                : ''
                            } ${onSelectSpan ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink' : ''}`}
                          >
                            {segment}
                          </mark>
                        );
                      })}
                    </div>
                  </div>
                );
              };

              const original = effectiveSources[0];
              const followUps = effectiveSources.slice(1);
              const originalStamp = formatSubmittedTimestamp(original.submittedAt);

              return (
                <>
                  <article className="overflow-hidden rounded-xl border border-line bg-surface/80">
                    <header className="flex h-9 items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3">
                      <h3 className="text-[12px] font-semibold leading-none text-ink-muted">
                        Original brief
                      </h3>
                      <div className="flex items-center gap-2 font-mono text-[10.5px] leading-none text-ink-subtle tabular-nums">
                        {original.piiEntries.length > 0 ? (
                          <span className="font-sans text-[10.5px] font-medium text-badge-override-fg">
                            {original.piiEntries.length} masked
                          </span>
                        ) : null}
                        {originalStamp ? (
                          <time
                            dateTime={original.submittedAt}
                            title={originalStamp.title}
                          >
                            {originalStamp.label}
                          </time>
                        ) : null}
                        <span>{original.text.length.toLocaleString('en-US')} ch</span>
                      </div>
                    </header>
                    <div className="px-3 py-2.5">
                      {renderSourceBody(original)}
                    </div>
                  </article>

                  {followUps.length > 0 ? (
                    <section
                      aria-label="Follow-ups"
                      className="overflow-hidden rounded-xl border border-line bg-surface/80"
                    >
                      <header className="flex h-9 items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3">
                        <h3 className="text-[12px] font-semibold leading-none text-ink-muted">
                          Follow-ups
                        </h3>
                        <span className="font-mono text-[10.5px] leading-none text-ink-subtle tabular-nums">
                          {followUps.length}
                        </span>
                      </header>
                      <div className="divide-y divide-line">
                        {followUps.map((entry) => {
                          const stamp = formatSubmittedTimestamp(entry.submittedAt);
                          const inlineMeta =
                            stamp || entry.piiEntries.length > 0 ? (
                              <span className="float-right ml-3 inline-flex h-[1.68em] items-center gap-1.5 font-mono text-[10px] leading-none text-ink-subtle tabular-nums">
                                {entry.piiEntries.length > 0 ? (
                                  <span className="font-sans text-[10px] font-medium text-badge-override-fg">
                                    {entry.piiEntries.length} masked
                                  </span>
                                ) : null}
                                {stamp ? (
                                  <time
                                    dateTime={entry.submittedAt}
                                    title={stamp.title}
                                  >
                                    {stamp.label}
                                  </time>
                                ) : null}
                              </span>
                            ) : null;
                          return (
                            <div key={entry.id} className="px-3 py-2.5">
                              {renderSourceBody(entry, inlineMeta)}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : null}
                </>
              );
            })()}
          </>
        )}
      </OverlayScrollArea>
    </div>
  );
}
