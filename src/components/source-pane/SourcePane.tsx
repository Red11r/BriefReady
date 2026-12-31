'use client';

import {
  Eye,
  EyeSlash,
  FileText,
  Info,
  Lightning,
  Question,
  ShieldCheck,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { scrollWithinPane } from '@/components/workspace/scroll-within-pane';
import type {
  BriefAnalysis,
  Severity,
  VerificationMeta,
} from '@/lib/contracts';
import { buildMaskedDisplay, type MaskedDisplay, type PiiEntry } from '@/lib/pii';
import { buildSourceRanges, type Sources } from '@/lib/brief-draft';
import { buildRenderRuns, type RenderHighlight } from '@/lib/verifier';

export interface SourcePaneProps {
  rawText: string;
  sources?: Sources;
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  piiEntries: readonly PiiEntry[];
  showMasked: boolean;
  onToggleShowMasked: (showMasked: boolean) => void;
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskWithEntries(
  text: string,
  piiEntries: readonly PiiEntry[],
): string {
  if (piiEntries.length === 0 || !text) return text;
  const lookup = new Map<string, string>();
  const nameEntries = new Set<string>();
  for (const entry of piiEntries) {
    if (entry.original.length > 0 && !lookup.has(entry.original)) {
      lookup.set(entry.original, entry.placeholder);
      if (entry.kind === 'name') {
        nameEntries.add(entry.original);
      }
    }
  }
  if (lookup.size === 0) return text;
  const alternation = [...lookup.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => {
      const escaped = escapeRegExp(key);
      // Guard salutation-derived names so short names like "Raj" never corrupt "Rajan".
      return nameEntries.has(key) ? `(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])` : escaped;
    })
    .join('|');
  const pattern = new RegExp(alternation, 'g');
  return text.replace(pattern, (match) => lookup.get(match) ?? match);
}

const HIGHLIGHT_CLASSES: Record<Exclude<RenderHighlight, 'none'>, string> = {
  verified:
    'bg-badge-verified-bg text-badge-verified-fg border-b border-badge-verified-fg/70 hover:brightness-115',
  ambiguous:
    'bg-badge-unverified-bg text-badge-unverified-fg border-b border-dashed border-badge-unverified-fg/75 hover:brightness-115',
  clash:
    'bg-badge-clash-bg text-badge-clash-fg border-b border-badge-clash-fg/85 hover:brightness-115',
};

const SEVERITY_CONFIG: Record<
  Severity,
  {
    label: string;
    classes: string;
    Icon: typeof Warning;
    weight: 'fill' | 'bold';
  }
> = {
  blocker: {
    label: 'Blocker',
    classes:
      'bg-badge-clash-bg text-badge-clash-fg border-badge-clash-border',
    Icon: Lightning,
    weight: 'fill',
  },
  warning: {
    label: 'Warning',
    classes:
      'bg-badge-unverified-bg text-badge-unverified-fg border-badge-unverified-border',
    Icon: Warning,
    weight: 'bold',
  },
  info: {
    label: 'Info',
    classes:
      'bg-badge-fallback-bg text-badge-fallback-fg border-badge-fallback-border',
    Icon: Info,
    weight: 'bold',
  },
};

export function SourcePane({
  rawText,
  sources,
  analysis,
  verificationMeta,
  piiEntries,
  showMasked,
  onToggleShowMasked,
  activeItemId,
  onSelectItem,
}: SourcePaneProps) {
  const paneRef = useRef<HTMLDivElement>(null);

  const hasPii = piiEntries.length > 0;
  const effectiveMasked = showMasked && hasPii;

  const display = useMemo<MaskedDisplay>(() => {
    if (!effectiveMasked) {
      return { text: rawText, spans: analysis.spans };
    }
    return buildMaskedDisplay(rawText, analysis.spans, piiEntries);
  }, [effectiveMasked, rawText, analysis.spans, piiEntries]);

  const renderRuns = useMemo(
    () => buildRenderRuns(display.text.length, display.spans),
    [display.text.length, display.spans],
  );

  // Separate visual sections when follow-up updates have been appended, preserving exact offsets.
  const sourceSections = useMemo(() => {
    if (!sources || sources.length <= 1) return null;
    const rawRanges = buildSourceRanges(sources);
    if (!effectiveMasked) {
      return rawRanges.map((r) => ({ ...r, displayStart: r.start, displayEnd: r.end }));
    }
    const validEntries = [...piiEntries]
      .filter((e) => e.origStart >= 0 && e.origEnd >= e.origStart && e.origEnd <= rawText.length)
      .sort((a, b) => a.origStart - b.origStart || a.origEnd - b.origEnd);
    let cursor = 0;
    const applied: Array<{ origStart: number; origEnd: number; delta: number }> = [];
    for (const e of validEntries) {
      if (e.origStart < cursor) continue;
      applied.push({ origStart: e.origStart, origEnd: e.origEnd, delta: e.placeholder.length - (e.origEnd - e.origStart) });
      cursor = e.origEnd;
    }
    const mapPos = (pos: number) => {
      let d = 0;
      for (const a of applied) {
        if (pos <= a.origStart) break;
        if (pos >= a.origEnd) {
          d += a.delta;
        } else {
          return a.origStart + d;
        }
      }
      return pos + d;
    };
    return rawRanges.map((r) => ({
      ...r,
      displayStart: mapPos(r.start),
      displayEnd: mapPos(r.end),
    }));
  }, [sources, effectiveMasked, piiEntries, rawText.length]);

  const unverifiedSpans = useMemo(
    () =>
      analysis.spans.filter(
        (span) =>
          span.verificationStatus === 'unverified' ||
          span.start === null ||
          span.end === null,
      ),
    [analysis.spans],
  );

  const verifiedCount =
    verificationMeta.exactCount + verificationMeta.normalizedCount;

  const displayText = (value: string): string =>
    effectiveMasked ? maskWithEntries(value, piiEntries) : value;

  useEffect(() => {
    if (!activeItemId || !paneRef.current) return;
    const target = paneRef.current.querySelector<HTMLElement>(
      '[data-active-match="true"]',
    );
    if (!target) return;
    scrollWithinPane(paneRef.current, target);
  }, [activeItemId]);

  return (
    <div ref={paneRef} className="flex min-w-0 flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText
              size={18}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <h2
              id="heading-source"
              className="font-display text-lg font-medium tracking-[-0.02em] text-ink"
            >
              Source Brief
            </h2>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted tabular-nums">
            <span>{verifiedCount} verified quotes</span>
            {verificationMeta.unverifiedCount > 0 && (
              <span className="font-medium text-badge-unverified-fg">
                · {verificationMeta.unverifiedCount} unverified
              </span>
            )}
          </p>
        </div>

        {hasPii && (
          <button
            type="button"
            aria-pressed={showMasked}
            aria-label={`Mask PII in preview (${piiEntries.length})`}
            onClick={() => onToggleShowMasked(!showMasked)}
            className="inline-flex min-w-[9.5rem] shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-surface/60 px-3 py-1.5 text-xs font-medium text-ink transition hover:border-line-strong hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            {showMasked ? (
              <EyeSlash size={14} weight="bold" aria-hidden="true" />
            ) : (
              <Eye size={14} weight="bold" aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {showMasked
                ? `Masked (${piiEntries.length})`
                : `Show masked (${piiEntries.length})`}
            </span>
          </button>
        )}
      </div>

      {/* Highlighted source text */}
      <div className="rounded-2xl bg-surface-muted/90 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-ink-subtle">
            {effectiveMasked
              ? 'Client text (PII masked preview)'
              : 'Original client text'}
          </span>
          {hasPii && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted tabular-nums">
              <ShieldCheck
                size={13}
                weight="fill"
                aria-hidden="true"
                className="text-badge-verified-fg"
              />
              {piiEntries.length}{' '}
              {piiEntries.length === 1 ? 'item' : 'items'} masked
            </span>
          )}
        </div>

        {display.text.length === 0 ? (
          <p className="text-xs italic text-ink-muted">
            No source text loaded. Add brief details manually in the Brief pane.
          </p>
        ) : sourceSections ? (
          <div className="space-y-4">
            {sourceSections.map((section, sectionIdx) => (
              <div
                key={section.id}
                className={sectionIdx > 0 ? 'border-t border-line pt-3' : undefined}
              >
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-ink-subtle">
                  {section.label}
                </p>
                <p className="whitespace-pre-wrap break-words font-sans text-sm leading-7 text-ink/92">
                  {renderRuns.map((run) => {
                    const start = Math.max(run.start, section.displayStart);
                    const end = Math.min(run.end, section.displayEnd);
                    if (end <= start) return null;
                    const segment = display.text.slice(start, end);
                    if (run.highlight === 'none') {
                      return <span key={`${section.id}-${start}-${end}`}>{segment}</span>;
                    }
                    const isActive =
                      activeItemId !== null &&
                      (run.spanIds.includes(activeItemId) ||
                        run.linkedItemIds.includes(activeItemId));
                    const targetId = run.linkedItemIds[0] ?? run.spanIds[0] ?? null;
                    return (
                      <button
                        key={`${section.id}-${start}-${end}`}
                        type="button"
                        data-active-match={isActive ? 'true' : undefined}
                        onClick={() => onSelectItem(isActive ? null : targetId)}
                        aria-pressed={isActive}
                        title={`Linked highlight (${run.highlight}) — click to sync panes`}
                        className={`inline cursor-pointer rounded-xs px-0.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${HIGHLIGHT_CLASSES[run.highlight]} ${
                          isActive
                            ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface-muted'
                            : ''
                        }`.trim()}
                      >
                        <mark className="bg-transparent text-inherit">{segment}</mark>
                      </button>
                    );
                  })}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words font-sans text-sm leading-7 text-ink/92">
            {renderRuns.map((run) => {
              const segment = display.text.slice(run.start, run.end);
              if (run.highlight === 'none') {
                return <span key={`${run.start}-${run.end}`}>{segment}</span>;
              }
              const isActive =
                activeItemId !== null &&
                (run.spanIds.includes(activeItemId) ||
                  run.linkedItemIds.includes(activeItemId));
              const targetId = run.linkedItemIds[0] ?? run.spanIds[0] ?? null;

              return (
                <button
                  key={`${run.start}-${run.end}`}
                  type="button"
                  data-active-match={isActive ? 'true' : undefined}
                  onClick={() => onSelectItem(isActive ? null : targetId)}
                  aria-pressed={isActive}
                  title={`Linked highlight (${run.highlight}) — click to sync panes`}
                  className={`inline cursor-pointer rounded-xs px-0.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${HIGHLIGHT_CLASSES[run.highlight]} ${
                    isActive
                      ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface-muted'
                      : ''
                  }`.trim()}
                >
                  <mark className="bg-transparent text-inherit">{segment}</mark>
                </button>
              );
            })}
          </p>
        )}
      </div>

      {/* Unverified spans — strictly muted ochre, never green */}
      {unverifiedSpans.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <WarningCircle
                size={14}
                weight="bold"
                aria-hidden="true"
                className="text-badge-unverified-fg"
              />
              <span>Unverified Quotes</span>
            </h3>
            <StatusBadge variant="needs_review" size="sm" />
          </div>
          <ul className="space-y-2">
            {unverifiedSpans.map((span) => {
              const isActive =
                activeItemId !== null &&
                (activeItemId === span.id ||
                  span.linkedItemIds.includes(activeItemId));
              const targetId = span.linkedItemIds[0] ?? span.id;
              return (
                <li key={span.id}>
                  <button
                    type="button"
                    data-item-id={span.id}
                    data-active-match={isActive ? 'true' : undefined}
                    onClick={() => onSelectItem(isActive ? null : targetId)}
                    aria-pressed={isActive}
                    className={`w-full rounded-xl border border-badge-unverified-border bg-badge-unverified-bg p-3 text-left transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                      isActive ? 'ring-2 ring-ink' : ''
                    }`.trim()}
                  >
                    <p className="break-words text-xs font-medium text-badge-unverified-fg">
                      &ldquo;{displayText(span.quote)}&rdquo;
                    </p>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Could not be matched to the source text — excluded from
                      Readiness until confirmed.
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Ambiguous terms */}
      {analysis.ambiguousItems.length > 0 && (
        <div className="space-y-2 border-t border-line pt-5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Question
              size={14}
              weight="bold"
              aria-hidden="true"
              className="text-badge-unverified-fg"
            />
            <span>Ambiguous Phrases ({analysis.ambiguousItems.length})</span>
          </h3>
          <ul className="divide-y divide-line">
            {analysis.ambiguousItems.map((item) => {
              const isActive =
                activeItemId !== null &&
                (activeItemId === item.id ||
                  (item.spanId !== null && activeItemId === item.spanId));
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-item-id={item.id}
                    data-active-match={isActive ? 'true' : undefined}
                    onClick={() => onSelectItem(isActive ? null : item.id)}
                    aria-pressed={isActive}
                    className={`w-full rounded-lg px-2 py-3 text-left transition hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                      isActive ? 'bg-surface ring-1 ring-ink/50' : ''
                    }`.trim()}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        &ldquo;{displayText(item.term)}&rdquo;
                      </span>
                      <StatusBadge variant={item.origin} size="sm" />
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                      {displayText(item.reason)}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Missing / TBC tray */}
      <div className="space-y-2 border-t border-line pt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Warning
              size={14}
              weight="bold"
              aria-hidden="true"
              className="text-ink-muted"
            />
            <span>Missing / TBC ({analysis.missingItems.length})</span>
          </h3>
        </div>

        {analysis.missingItems.length === 0 ? (
          <p className="py-2 text-xs text-ink-muted">
            No missing facts flagged.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {analysis.missingItems.map((item) => {
              const sev = SEVERITY_CONFIG[item.severity];
              const isActive = activeItemId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-item-id={item.id}
                    data-active-match={isActive ? 'true' : undefined}
                    onClick={() => onSelectItem(isActive ? null : item.id)}
                    aria-pressed={isActive}
                    className={`w-full rounded-lg px-2 py-3 text-left transition hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                      isActive ? 'bg-surface ring-1 ring-ink/50' : ''
                    }`.trim()}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {displayText(item.label)}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight ${sev.classes}`}
                      >
                        <sev.Icon
                          size={11}
                          weight={sev.weight}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                        <span>{sev.label}</span>
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                      {displayText(item.reason)}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
