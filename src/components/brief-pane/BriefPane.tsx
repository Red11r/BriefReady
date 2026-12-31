'use client';

import {
  Check,
  CheckCircle,
  CircleDashed,
  ClipboardText,
  Gauge,
  Lightning,
  ListChecks,
  PencilSimple,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { scrollWithinPane } from '@/components/workspace/scroll-within-pane';
import type { BriefAnalysis, ChecklistStatus, ProjectType } from '@/lib/contracts';
import { computeReadiness, getReadinessTone, isQuestionResolved, type ReadinessTone } from '@/lib/readiness';

export interface BriefPaneProps {
  analysis: BriefAnalysis;
  projectType: ProjectType | null;
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  onEditField: (fieldId: string, value: string | null) => void;
  onConfirmItem: (target: 'field' | 'checklist', id: string) => void;
  onResolveConflict?: (conflictId: string, choice: 'keep' | 'use_incoming') => void;
}

const METER_TONE_CLASSES: Record<ReadinessTone, string> = {
  verified: 'bg-badge-verified-fg',
  unverified: 'bg-badge-unverified-fg',
  clash: 'bg-badge-clash-fg',
};

const CHECKLIST_STATUS_META: Record<
  ChecklistStatus,
  {
    label: string;
    classes: string;
    Icon: typeof CheckCircle;
    weight: 'fill' | 'bold' | 'regular';
  }
> = {
  confirmed: {
    label: 'Confirmed',
    classes: 'text-badge-verified-fg',
    Icon: CheckCircle,
    weight: 'fill',
  },
  tbc: {
    label: 'TBC',
    classes: 'text-ink-muted',
    Icon: CircleDashed,
    weight: 'regular',
  },
  needs_review: {
    label: 'Needs review',
    classes: 'text-badge-unverified-fg font-medium',
    Icon: WarningCircle,
    weight: 'bold',
  },
};

export function BriefPane({
  analysis,
  projectType,
  activeItemId,
  onSelectItem,
  onEditField,
  onConfirmItem,
  onResolveConflict,
}: BriefPaneProps) {
  const paneRef = useRef<HTMLDivElement>(null);
  const editButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const readiness = useMemo(
    () => computeReadiness(analysis, projectType),
    [analysis, projectType],
  );

  const uncertain = analysis.ambiguousItems.filter(item =>
    item.origin === 'needs_review' && analysis.spans.some(s => s.id === item.spanId && s.sourceId));
  const fieldIds = new Set(analysis.fields.filter(f => f.value !== null && f.value.trim().length > 0).map(f => f.id));
  const decisions = analysis.questions.filter(q => {
    if (!isQuestionResolved(q) || !q.resolvedValue) return false;
    const settled = q.settledGapIds ?? q.linkedGapIds;
    // Hide only when every gap this answer settled is already represented by a displayed field value.
    return !(settled.length > 0 && settled.every(id => fieldIds.has(id)));
  });
  const pendingConflicts = analysis.pendingConflicts ?? [];
  const meterColorClass = METER_TONE_CLASSES[getReadinessTone(readiness.score)];

  useEffect(() => {
    if (!activeItemId || !paneRef.current) return;
    const target = paneRef.current.querySelector<HTMLElement>(
      '[data-active-match="true"]',
    );
    if (!target) return;
    scrollWithinPane(paneRef.current, target);
  }, [activeItemId]);

  useEffect(() => {
    if (editingFieldId) {
      editTextareaRef.current?.focus();
    }
  }, [editingFieldId]);

  function startEditing(fieldId: string, currentValue: string | null) {
    setEditingFieldId(fieldId);
    setDraftValue(currentValue ?? '');
  }

  function cancelEditing() {
    const prevId = editingFieldId;
    setEditingFieldId(null);
    setDraftValue('');
    if (prevId) {
      requestAnimationFrame(() => editButtonRefs.current[prevId]?.focus());
    }
  }

  function saveEditing(fieldId: string) {
    const trimmed = draftValue.trim();
    onEditField(fieldId, trimmed.length > 0 ? trimmed : null);
    setEditingFieldId(null);
    setDraftValue('');
    requestAnimationFrame(() => editButtonRefs.current[fieldId]?.focus());
  }

  return (
    <div ref={paneRef} className="flex min-w-0 flex-col gap-6">
      {/* Header & Readiness Meter */}
      <div className="space-y-4 border-b border-line pb-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardText
              size={18}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <h2
              id="heading-brief"
              className="font-display text-lg font-medium tracking-[-0.02em] text-ink"
            >
              Project brief
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-ink">
            <Gauge
              size={16}
              weight="bold"
              aria-hidden="true"
              className="text-ink-subtle"
            />
            <span className="min-w-[4ch] text-right font-display text-2xl font-medium leading-none tabular-nums">
              {readiness.score}%
            </span>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Brief readiness score"
          aria-valuenow={readiness.score}
          aria-valuetext={`${readiness.score}% ready`}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${meterColorClass}`}
            style={{ width: `${readiness.score}%` }}
          />
        </div>

        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-ink-muted tabular-nums">
          <span>
            {readiness.confirmedFields}/{readiness.totalFields} fields
          </span>
          <span>·</span>
          <span>
            {readiness.confirmedChecklist}/{readiness.totalChecklist} checklist
          </span>
          <span>·</span>
          <span>{readiness.openBlockers} {readiness.openBlockers === 1 ? 'blocker' : 'blockers'}</span>
          {readiness.conflictCount > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-badge-clash-fg">
              <Lightning
                size={11}
                weight="fill"
                aria-hidden="true"
                className="shrink-0"
              />
              <span>
                {readiness.conflictCount}{' '}
                {readiness.conflictCount === 1 ? 'clash' : 'clashes'}
              </span>
            </span>
          )}
          {readiness.unverifiedCount > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-badge-unverified-fg">
              <WarningCircle
                size={11}
                weight="bold"
                aria-hidden="true"
                className="shrink-0"
              />
              <span>{readiness.unverifiedCount} unverified excluded</span>
            </span>
          )}
        </div>
      </div>

      {/* Scope-Clash alerts */}
      {analysis.conflicts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-badge-clash-fg">
              <Lightning size={14} weight="fill" aria-hidden="true" />
              <span>Detected Conflicts ({analysis.conflicts.length})</span>
            </h3>
            <StatusBadge variant="scope_clash" size="sm" />
          </div>
          <ul className="space-y-2.5">
            {analysis.conflicts.map((conflict) => {
              const isActive =
                activeItemId !== null &&
                (activeItemId === conflict.id ||
                  conflict.rawClaims.some((rc) => rc.spanId === activeItemId));
              return (
                <li
                  key={conflict.id}
                  data-item-id={conflict.id}
                  data-active-match={isActive ? 'true' : undefined}
                  className={`rounded-2xl border border-badge-clash-border bg-badge-clash-bg p-3.5 transition ${
                    isActive ? 'ring-2 ring-ink' : ''
                  }`.trim()}
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectItem(isActive ? null : conflict.id)}
                    className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    <p className="text-xs font-semibold text-badge-clash-fg">
                      {conflict.title}
                    </p>
                    <p className="mt-1 break-words text-xs leading-relaxed text-ink">
                      {conflict.summary}
                    </p>
                  </button>

                  {conflict.rawClaims.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {conflict.rawClaims.map((rc, idx) => (
                        <button
                          key={`${conflict.id}-claim-${idx}`}
                          type="button"
                          onClick={() =>
                            onSelectItem(rc.spanId ?? conflict.id)
                          }
                          className="max-w-full break-words rounded-full border border-badge-clash-border bg-void/60 px-2.5 py-1 text-left text-[11px] font-medium text-badge-clash-fg transition hover:bg-void focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                        >
                          &ldquo;{rc.claim}&rdquo;
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {pendingConflicts.length > 0 && onResolveConflict && (
        <div className="space-y-2.5 border-y border-badge-clash-border bg-badge-clash-bg/40 px-3 py-3 rounded-xl">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-badge-clash-fg">
            <Lightning size={14} weight="fill" aria-hidden="true" />
            <span>Conflicting update ({pendingConflicts.length})</span>
          </h3>
          <ul className="space-y-2.5">
            {pendingConflicts.map((conflict) => (
              <li
                key={conflict.id}
                data-item-id={conflict.targetId}
                className="space-y-2 rounded-lg border border-badge-clash-border bg-void/70 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{conflict.label}</span>
                  {conflict.incomingSpanId && (
                    <button
                      type="button"
                      onClick={() => onSelectItem(conflict.incomingSpanId)}
                      className="text-[11px] font-medium text-ink-muted underline hover:text-ink"
                    >
                      View quote
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-ink-muted">
                  Current: <strong className="text-ink">{conflict.currentValue}</strong> · New:{' '}
                  <strong className="text-ink">
                    {conflict.incomingAction === 'exclude'
                      ? `Exclude ${conflict.incomingValue}`
                      : conflict.incomingAction === 'include'
                        ? `Include ${conflict.incomingValue}`
                        : conflict.incomingValue}
                  </strong>
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onResolveConflict(conflict.id, 'keep')}
                    className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    Keep current
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveConflict(conflict.id, 'use_incoming')}
                    className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-fg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    Use new
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {uncertain.length > 0 && (
        <div className="space-y-2 text-xs">
          <h3 className="inline-flex items-center gap-1 font-semibold text-badge-unverified-fg">
            <WarningCircle size={15} /> Needs clarification
          </h3>
          {uncertain.map(item => (
            <button type="button" key={item.id} onClick={() => onSelectItem(item.spanId)}
              className="block break-words text-left hover:underline">{item.term}</button>
          ))}
          <p className="text-ink-muted">Add a clear answer below to update the brief.</p>
        </div>
      )}

      {/* Editable structured fields — hairline separated, zero card soup */}
      <div className="space-y-1">
        <h3 className="mb-2 text-xs font-semibold text-ink">
          Structured Fields ({analysis.fields.length})
        </h3>

        {analysis.fields.length === 0 ? (
          <p className="py-2 text-xs text-ink-muted">
            No structured fields extracted yet.
          </p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {analysis.fields.map((field) => {
              const isActive =
                activeItemId !== null &&
                (activeItemId === field.id ||
                  field.spanIds.includes(activeItemId));
              const isEditing = editingFieldId === field.id;
              const canConfirm =
                field.value !== null &&
                field.value.trim().length > 0 &&
                field.origin !== 'user_override' &&
                field.origin !== 'quote';

              return (
                <li
                  key={field.id}
                  data-item-id={field.id}
                  data-active-match={isActive ? 'true' : undefined}
                  className={`rounded-lg px-2 py-3.5 transition ${
                    isActive ? 'bg-surface ring-1 ring-ink/50' : ''
                  }`.trim()}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        onSelectItem(
                          isActive ? null : (field.spanIds[0] ?? field.id),
                        )
                      }
                      className="text-left text-xs font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                    >
                      {field.label}
                    </button>
                    <StatusBadge variant={field.origin} size="sm" />
                  </div>

                  {isEditing ? (
                    <div className="mt-2.5 space-y-2.5">
                      <textarea
                        ref={editTextareaRef}
                        rows={3}
                        value={draftValue}
                        onChange={(e) => setDraftValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEditing();
                          }
                        }}
                        aria-label={`Edit ${field.label}`}
                        className="w-full resize-y rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEditing(field.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-fg transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                        >
                          <Check size={12} weight="bold" aria-hidden="true" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-muted transition hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                        >
                          <X size={12} weight="bold" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p
                        className={`mt-1.5 break-words text-xs leading-relaxed ${
                          field.value ? 'text-ink/90' : 'italic text-ink-subtle'
                        }`}
                      >
                        {field.value ?? 'Not specified in brief'}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <button
                          ref={(el) => {
                            editButtonRefs.current[field.id] = el;
                          }}
                          type="button"
                          onClick={() => startEditing(field.id, field.value)}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-transparent px-2.5 py-1 text-[11px] font-medium text-ink-muted transition hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                        >
                          <PencilSimple
                            size={12}
                            weight="bold"
                            aria-hidden="true"
                          />
                          <span>Edit</span>
                        </button>

                        {canConfirm && (
                          <button
                            type="button"
                            onClick={() => onConfirmItem('field', field.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2.5 py-1 text-[11px] font-medium text-badge-override-fg transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                          >
                            <Check size={12} weight="bold" aria-hidden="true" />
                            <span>Confirm</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {analysis.missingItems.length > 0 && (
        <div className="space-y-2 border-t border-line pt-4">
          <h3 className="text-xs font-semibold">Still needed</h3>
          <div className="flex flex-wrap gap-1.5">
            {analysis.missingItems.map(item => (
              <button key={item.id} type="button" onClick={() => onSelectItem(item.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1.5 text-left text-xs hover:bg-surface">
                {item.severity === 'blocker' && <WarningCircle size={14} className="shrink-0 text-badge-clash-fg" aria-label="Blocker" />}
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {decisions.length > 0 && (
        <div className="space-y-3 border-t border-line pt-4">
          <h3 className="text-xs font-semibold">Decisions</h3>
          {decisions.map(q => (
            <button type="button" key={q.id} className="block w-full space-y-1 text-left text-xs hover:underline"
              onClick={() => onSelectItem(q.answerSpanIds?.[0] ?? q.id)}>
              <span className="block text-ink-muted">{q.prompt}</span>
              <span className="block break-words font-medium">{q.resolvedValue}</span>
              <StatusBadge variant={q.answerOrigin ?? 'user_override'} size="sm" />
            </button>
          ))}
        </div>
      )}

      {/* Checklist */}
      <div className="space-y-2 border-t border-line pt-5">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <ListChecks size={14} weight="bold" aria-hidden="true" />
          <span>Checklist ({analysis.checklist.length})</span>
        </h3>

        {analysis.checklist.length === 0 ? (
          <p className="py-2 text-xs text-ink-muted">No checklist items yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {analysis.checklist.map((item) => {
              const isActive =
                activeItemId !== null &&
                (activeItemId === item.id ||
                  item.spanIds.includes(activeItemId));
              const statusMeta = CHECKLIST_STATUS_META[item.status];
              const canConfirm =
                item.origin !== 'user_override' &&
                (item.status !== 'confirmed' || item.origin === 'needs_review');

              return (
                <li
                  key={item.id}
                  data-item-id={item.id}
                  data-active-match={isActive ? 'true' : undefined}
                  className={`rounded-lg px-2 py-3 transition ${
                    isActive ? 'bg-surface ring-1 ring-ink/50' : ''
                  }`.trim()}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        onSelectItem(
                          isActive ? null : (item.spanIds[0] ?? item.id),
                        )
                      }
                      className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                    >
                      <p className="text-xs font-medium text-ink">
                        {item.excluded ? 'Out of scope · ' : ''}{item.label}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted">
                        <span>{item.category}</span>
                        <span
                          className={`inline-flex items-center gap-1 ${statusMeta.classes}`}
                        >
                          <span aria-hidden="true">·</span>
                          <statusMeta.Icon
                            size={11}
                            weight={statusMeta.weight}
                            aria-hidden="true"
                            className="shrink-0"
                          />
                          <span>{statusMeta.label}</span>
                        </span>
                      </p>
                    </button>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <StatusBadge variant={item.origin} size="sm" />
                      {canConfirm && (
                        <button
                          type="button"
                          onClick={() => onConfirmItem('checklist', item.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2 py-0.5 text-[11px] font-medium text-badge-override-fg transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                        >
                          <Check size={11} weight="bold" aria-hidden="true" />
                          <span>Confirm</span>
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
