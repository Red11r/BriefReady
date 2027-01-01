'use client';

import {
  ArrowCounterClockwise,
  ArrowUpRight,
  Check,
  Export,
  Lightning,
  MinusCircle,
  PencilSimple,
  Plus,
  Prohibit,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useState, type KeyboardEvent } from 'react';
import { FallbackBadge } from '@/components/ui/FallbackBadge';
import { OverlayScrollArea } from '@/components/ui/OverlayScrollArea';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { CORE_FIELD_ORDER } from '@/lib/constants';
import type {
  BriefAnalysis,
  BriefField,
  FieldKey,
  ResponseSource,
  SourceEntry,
} from '@/lib/contracts';
import {
  activeGaps,
  getReadinessTone,
  hasNonEmptyValue,
  isConfirmedOrigin,
  type ReadinessBreakdown,
  type ReadinessTone,
} from '@/lib/readiness';

const TONE_TEXT_CLASSES: Record<ReadinessTone, string> = {
  verified: 'text-badge-verified-fg',
  unverified: 'text-badge-unverified-fg',
  clash: 'text-badge-clash-fg',
};

export interface BriefPaneProps {
  analysis: BriefAnalysis;
  readiness: ReadinessBreakdown;
  source: ResponseSource | null;
  sources?: readonly SourceEntry[];
  dismissedGapIds: readonly string[];
  onUpdateField: (fieldKey: FieldKey, value: string | null) => void;
  onConfirmField: (fieldId: string) => void;
  onToggleChecklistExcluded: (itemId: string) => void;
  onConfirmChecklistItem: (itemId: string) => void;
  onAddChecklistItem: (label: string) => void;
  onDismissGap: (gapId: string) => void;
  onJumpToSpan: (spanId: string, sourceId?: string) => void;
  onJumpToQuestion?: (questionId: string) => void;
  onOpenExport: () => void;
}

export function BriefPane({
  analysis,
  readiness,
  source,
  sources = [],
  dismissedGapIds,
  onUpdateField,
  onConfirmField,
  onToggleChecklistExcluded,
  onConfirmChecklistItem,
  onAddChecklistItem,
  onDismissGap,
  onJumpToSpan,
  onJumpToQuestion,
  onOpenExport,
}: BriefPaneProps) {
  const [editingKey, setEditingKey] = useState<FieldKey | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const [newItemLabel, setNewItemLabel] = useState('');

  const tone = getReadinessTone(readiness.score);
  const active = activeGaps(analysis, { dismissedGapIds });

  const spansById = new Map(analysis.spans.map((s) => [s.id, s]));
  const questionsById = new Map(analysis.questions.map((q) => [q.id, q]));
  const sourceLabelsById = new Map(sources.map((entry) => [entry.id, entry.label]));

  function resolveSpanTooltip(spanId: string): string {
    const span = spansById.get(spanId);
    const label = span?.sourceId ? sourceLabelsById.get(span.sourceId) : undefined;
    if (label) return `Jump to ${label}`;
    return 'Jump to source quote';
  }

  function resolveSourceTarget(item: {
    spanIds: readonly string[];
    sourceQuestionId?: string;
  }): { title: string; onClick: () => void } | null {
    if (item.sourceQuestionId && onJumpToQuestion) {
      const q = questionsById.get(item.sourceQuestionId);
      if (q) {
        return {
          title: q.tag
            ? `Jump to answered question (${q.tag})`
            : 'Jump to answered question',
          onClick: () => onJumpToQuestion(q.id),
        };
      }
    }

    for (let i = item.spanIds.length - 1; i >= 0; i -= 1) {
      const span = spansById.get(item.spanIds[i]);
      if (!span) continue;
      return {
        title: resolveSpanTooltip(span.id),
        onClick: () => onJumpToSpan(span.id, span.sourceId),
      };
    }

    return null;
  }

  const fieldsByKey = new Map<FieldKey, BriefField>();
  for (const field of analysis.fields) {
    // Prefer confirmed entries over unconfirmed duplicates for the same key.
    const existing = fieldsByKey.get(field.key);
    if (
      !existing ||
      (!isConfirmedOrigin(existing.origin) && isConfirmedOrigin(field.origin))
    ) {
      fieldsByKey.set(field.key, field);
    }
  }

  function startEdit(key: FieldKey, currentValue: string | null) {
    setEditingKey(key);
    setEditDraft(currentValue ?? '');
  }

  function commitEdit(key: FieldKey) {
    const trimmed = editDraft.trim();
    onUpdateField(key, trimmed.length > 0 ? trimmed : null);
    setEditingKey(null);
    setEditDraft('');
  }

  function handleEditKeyDown(
    event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    key: FieldKey,
  ) {
    if (event.key === 'Escape') {
      event.preventDefault();
      setEditingKey(null);
      setEditDraft('');
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      commitEdit(key);
    }
  }

  function handleAddChecklistSubmit() {
    const trimmed = newItemLabel.trim();
    if (!trimmed) return;
    onAddChecklistItem(trimmed);
    setNewItemLabel('');
    setAddingItem(false);
  }

  const activeChecklistCount = analysis.checklist.filter(
    (c) => !c.excluded,
  ).length;
  const excludedChecklistCount = analysis.checklist.length - activeChecklistCount;

  const missingStripCount =
    active.missingItems.length + active.ambiguousItems.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-void">
      {/* Pane header */}
      <div
        data-pet-perch="pane-ribbon"
        className="sticky top-0 z-10 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line bg-void/95 pl-3 pr-2 backdrop-blur-sm"
      >
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="font-display text-[17px] font-medium leading-none tracking-[-0.015em] text-ink">
            <span className="text-trim">Brief</span>
          </h2>
          <span
            title={`Readiness: ${readiness.confirmedFields}/${readiness.totalFields} core fields · ${readiness.confirmedChecklist}/${readiness.totalChecklist} scope items`}
            aria-label={`Readiness ${readiness.score}%`}
            className={`font-mono text-[12px] font-medium leading-none tabular-nums ${TONE_TEXT_CLASSES[tone]}`}
          >
            {readiness.score}%
          </span>
          {source === 'fallback' ? <FallbackBadge label="Manual brief" /> : null}
        </div>

        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-[11px] font-medium leading-none text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <Export size={12} weight="bold" aria-hidden="true" className="shrink-0" />
          <span className="text-trim">Export</span>
        </button>
      </div>

      {/* Scrollable body */}
      <OverlayScrollArea
        className="bg-surface-muted/35"
        scrollClassName="p-2.5"
        contentClassName="space-y-3"
      >
        {/* Scope-Clash alerts */}
        {active.conflicts.length > 0 ? (
          <section aria-label="Scope-Clash alerts" className="space-y-2.5">
            {active.conflicts.map((conflict) => (
              <div
                key={conflict.id}
                className="rounded-xl border border-badge-clash-border bg-badge-clash-bg p-3"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold leading-none text-badge-clash-fg">
                  <Lightning
                    size={13}
                    weight="fill"
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span className="text-trim">Scope-Clash</span>
                </div>
                <p className="mt-1.5 text-[13px] font-semibold leading-snug text-ink">
                  {conflict.title}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink/90">
                  {conflict.summary}
                </p>
                {conflict.rawClaims.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-badge-clash-border/50 pt-2">
                    {conflict.rawClaims.map((claim, idx) => {
                      const matchedSpan = claim.spanId
                        ? spansById.get(claim.spanId) ?? null
                        : null;
                      const displayQuote =
                        matchedSpan?.verificationStatus !== 'unverified' &&
                        matchedSpan?.quote
                          ? matchedSpan.quote
                          : claim.claim;
                      return claim.spanId ? (
                        <button
                          key={`${conflict.id}-claim-${idx}`}
                          type="button"
                          onClick={() => onJumpToSpan(claim.spanId!)}
                          className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-tight text-badge-clash-fg transition-colors hover:bg-void/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-clash-fg"
                          title="Jump to this quote in Source"
                        >
                          <span className="truncate">&ldquo;{displayQuote}&rdquo;</span>
                          <ArrowUpRight
                            size={11}
                            weight="bold"
                            aria-hidden="true"
                            className="shrink-0 opacity-85"
                          />
                        </button>
                      ) : (
                        <span
                          key={`${conflict.id}-claim-${idx}`}
                          className="inline-flex max-w-full items-center truncate px-1 py-0.5 text-[11px] text-ink-muted"
                        >
                          &ldquo;{displayQuote}&rdquo;
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))}
          </section>
        ) : null}

        {/* 8 Core Fields (inline editable -> user_override) */}
        <section
          aria-label="Core brief fields"
          className="overflow-hidden rounded-xl border border-line bg-surface/80"
        >
          <div className="flex h-9 items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3">
            <div className="flex items-center gap-2">
              <h3 className="text-[12px] font-semibold leading-none text-ink-muted">
                Core fields
              </h3>
              <span className="font-mono text-[10.5px] leading-none text-ink-subtle tabular-nums">
                {readiness.confirmedFields}/{readiness.totalFields}
              </span>
            </div>
            <span className="text-[11px] leading-none text-ink-subtle">
              Click value to edit
            </span>
          </div>

          <ul className="divide-y divide-line">
            {CORE_FIELD_ORDER.map(({ key, label }) => {
              const field = fieldsByKey.get(key) ?? null;
              const isEditing = editingKey === key;
              const hasValue = hasNonEmptyValue(field?.value);
              const sourceTarget =
                field && hasValue ? resolveSourceTarget(field) : null;
              const isCurrencyTbc =
                key === 'budget' &&
                hasValue &&
                (field?.currencyConfirmed === false ||
                  /\(currency\s+tbc\)/i.test(field?.value ?? ''));

              return (
                <li key={key} className="group px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-ink-muted">
                          {field?.label ?? label}
                        </span>
                        {field && hasValue ? (
                          <StatusBadge variant={field.origin} appearance="inline" />
                        ) : field?.origin === 'needs_review' ? (
                          <StatusBadge variant="needs_review" appearance="inline" />
                        ) : (
                          <span className="text-[10.5px] leading-none text-ink-subtle">
                            Missing
                          </span>
                        )}
                        {isCurrencyTbc ? (
                          <span
                            title="Currency not specified — confirm INR, USD, or another currency"
                            className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium leading-none text-badge-unverified-fg"
                          >
                            <WarningCircle
                              size={11}
                              weight="bold"
                              aria-hidden="true"
                              className="shrink-0"
                            />
                            <span className="text-trim">Currency TBC</span>
                          </span>
                        ) : null}
                      </div>

                      {isEditing ? (
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            onKeyDown={(e) => handleEditKeyDown(e, key)}
                            autoFocus
                            aria-label={`Edit ${label}`}
                            placeholder={`Enter ${label.toLowerCase()}…`}
                            className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-ink-subtle focus:border-ink focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitEdit(key)}
                            aria-label={`Save ${label}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <Check size={14} weight="bold" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingKey(null);
                              setEditDraft('');
                            }}
                            aria-label="Cancel edit"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-muted text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <X size={13} weight="bold" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(key, field?.value ?? null)}
                          className={`mt-1 block w-full rounded px-0.5 py-0.5 text-left text-[13px] leading-snug transition-colors hover:bg-surface-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                            hasValue ? 'text-ink' : 'italic text-ink-subtle'
                          }`}
                        >
                          {hasValue ? field!.value : 'Not specified — click to add'}
                        </button>
                      )}
                    </div>

                    {!isEditing ? (
                      <div className="flex shrink-0 items-center gap-1">
                        {field &&
                        hasValue &&
                        (field.origin === 'ai_suggestion' ||
                          field.origin === 'needs_review') ? (
                          <button
                            type="button"
                            onClick={() => onConfirmField(field.id)}
                            title="Confirm as user override"
                            className="inline-flex h-6 items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2 text-[10.5px] font-medium leading-none text-badge-override-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <Check size={11} weight="bold" aria-hidden="true" className="shrink-0" />
                            <span className="text-trim">Confirm</span>
                          </button>
                        ) : null}

                        {sourceTarget ? (
                          <button
                            type="button"
                            onClick={sourceTarget.onClick}
                            title={sourceTarget.title}
                            className="inline-flex h-6 items-center rounded-full px-1.5 text-[10.5px] leading-none text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <span className="text-trim">Src</span>
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => startEdit(key, field?.value ?? null)}
                          aria-label={`Edit ${label}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-subtle opacity-70 transition-all hover:bg-surface-muted hover:text-ink hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        >
                          <PencilSimple size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Scope checklist (excluded items struck-through, never deleted) */}
        <section
          aria-label="Scope checklist"
          className="overflow-hidden rounded-xl border border-line bg-surface/80"
        >
          <div className="flex h-9 items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3">
            <div className="flex items-center gap-2">
              <h3 className="text-[12px] font-semibold leading-none text-ink-muted">
                Scope checklist
              </h3>
              <span className="font-mono text-[10.5px] leading-none text-ink-subtle tabular-nums">
                {activeChecklistCount}
                {excludedChecklistCount > 0
                  ? ` (${excludedChecklistCount} excluded)`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAddingItem((prev) => !prev)}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <Plus size={11} weight="bold" aria-hidden="true" className="shrink-0" />
              <span className="text-trim">Add item</span>
            </button>
          </div>

          {addingItem ? (
            <div className="flex items-center gap-1.5 border-t border-line bg-surface-muted/35 px-3 py-2.5">
              <input
                type="text"
                value={newItemLabel}
                onChange={(e) => setNewItemLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingItem(false);
                    setNewItemLabel('');
                  } else if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    e.keyCode !== 229
                  ) {
                    e.preventDefault();
                    handleAddChecklistSubmit();
                  }
                }}
                autoFocus
                placeholder="Add deliverable or requirement…"
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-ink-subtle focus:border-ink focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddChecklistSubmit}
                disabled={!newItemLabel.trim()}
                className="inline-flex h-8 shrink-0 items-center rounded-lg bg-accent px-3 text-[11.5px] font-semibold text-accent-fg disabled:bg-surface-elevated disabled:text-ink-subtle"
              >
                Add
              </button>
            </div>
          ) : null}

          {analysis.checklist.length === 0 ? (
            <p className="px-3 py-3.5 text-xs text-ink-subtle">
              No scope items captured yet.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {analysis.checklist.map((item) => {
                const isExcluded = Boolean(item.excluded);
                const sourceTarget = resolveSourceTarget(item);

                return (
                  <li
                    key={item.id}
                    className={`flex items-start justify-between gap-2 px-3 py-2.5 transition-opacity ${
                      isExcluded ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[13px] leading-snug ${
                          isExcluded
                            ? 'text-ink-subtle line-through decoration-line-strong'
                            : 'text-ink'
                        }`}
                      >
                        {item.label}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {isExcluded ? (
                          <span
                            title="Excluded from active scope"
                            className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium leading-none text-ink-muted"
                          >
                            <MinusCircle
                              size={11}
                              weight="bold"
                              aria-hidden="true"
                              className="shrink-0"
                            />
                            <span className="text-trim">Excluded</span>
                          </span>
                        ) : (
                          <StatusBadge variant={item.origin} appearance="inline" />
                        )}
                        <span className="text-[10.5px] text-ink-subtle">
                          {item.category}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 pt-0.5">
                      {!isExcluded &&
                      (item.origin === 'ai_suggestion' ||
                        item.origin === 'needs_review') ? (
                        <button
                          type="button"
                          onClick={() => onConfirmChecklistItem(item.id)}
                          title="Confirm scope item"
                          className="inline-flex h-6 items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2 text-[10.5px] font-medium text-badge-override-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        >
                          <Check size={11} weight="bold" aria-hidden="true" />
                        </button>
                      ) : null}

                      {sourceTarget ? (
                        <button
                          type="button"
                          onClick={sourceTarget.onClick}
                          title={sourceTarget.title}
                          className="inline-flex h-6 items-center rounded-full px-1.5 text-[10.5px] text-ink-subtle hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        >
                          Src
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onToggleChecklistExcluded(item.id)}
                        title={
                          isExcluded
                            ? 'Restore item to scope'
                            : 'Exclude from scope (kept struck-through)'
                        }
                        aria-label={
                          isExcluded
                            ? `Restore ${item.label}`
                            : `Exclude ${item.label}`
                        }
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      >
                        {isExcluded ? (
                          <ArrowCounterClockwise
                            size={12}
                            weight="bold"
                            aria-hidden="true"
                          />
                        ) : (
                          <Prohibit
                            size={12}
                            weight="regular"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Compact Missing / Unverified strip */}
        {missingStripCount > 0 ? (
          <section
            aria-label="Missing and unverified items"
            className="overflow-hidden rounded-xl border border-line bg-surface/80"
          >
            <div className="flex h-9 items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3">
              <h3 className="text-[12px] font-semibold leading-none text-ink-muted">
                Missing &amp; ambiguous
              </h3>
              <span className="font-mono text-[10.5px] leading-none text-ink-subtle tabular-nums">
                {missingStripCount}
              </span>
            </div>
            <ul className="divide-y divide-line">
              {active.missingItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2 px-3 py-2.5 text-[12px]"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-ink">{item.label}</span>
                    <span className="ml-1.5 text-[10.5px] text-ink-subtle">
                      ({item.severity})
                    </span>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      {item.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissGap(item.id)}
                    aria-label={`Skip ${item.label}`}
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    Skip
                  </button>
                </li>
              ))}
              {active.ambiguousItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2 bg-badge-unverified-bg/35 px-3 py-2.5 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-ink">
                        &ldquo;{item.term}&rdquo;
                      </span>
                      <StatusBadge variant="needs_review" appearance="inline" />
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                      {item.reason}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.spanId ? (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToSpan(
                            item.spanId!,
                            spansById.get(item.spanId!)?.sourceId,
                          )
                        }
                        title={resolveSpanTooltip(item.spanId)}
                        className="rounded-full px-1.5 py-0.5 text-[10.5px] text-badge-unverified-fg hover:bg-void/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      >
                        Src
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onDismissGap(item.id)}
                      aria-label={`Skip ambiguous term ${item.term}`}
                      className="rounded-full px-1.5 py-0.5 text-[10.5px] text-ink-subtle hover:bg-void/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      Skip
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </OverlayScrollArea>
    </div>
  );
}
