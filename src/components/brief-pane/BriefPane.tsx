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
import type { BriefAnalysis, ChecklistStatus, ProjectType } from '@/lib/contracts';
import { computeReadiness } from '@/lib/readiness';

export interface BriefPaneProps {
  analysis: BriefAnalysis;
  projectType: ProjectType | null;
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  onEditField: (fieldId: string, value: string | null) => void;
  onConfirmItem: (
    target: 'field' | 'checklist' | 'ambiguous',
    id: string,
  ) => void;
}

const CHECKLIST_STATUS_META: Record<
  ChecklistStatus,
  { label: string; classes: string; Icon: typeof CheckCircle; weight: 'fill' | 'bold' | 'regular' }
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

  const meterColorClass =
    readiness.score >= 75
      ? 'bg-badge-verified-fg'
      : readiness.score >= 40
        ? 'bg-badge-unverified-fg'
        : 'bg-badge-clash-fg';

  useEffect(() => {
    if (!activeItemId || !paneRef.current) return;
    const target = paneRef.current.querySelector<HTMLElement>(
      '[data-active-match="true"]',
    );
    if (!target) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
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
    <div
      ref={paneRef}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs"
    >
      {/* Header & Readiness Meter */}
      <div className="space-y-3 border-b border-line pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardText
              size={18}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink"
            />
            <h2 id="heading-brief" className="text-sm font-semibold text-ink">
              Verified Brief
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-ink">
            <Gauge size={16} weight="bold" aria-hidden="true" className="text-ink-muted" />
            <span className="min-w-[4ch] text-right text-lg font-bold leading-none tabular-nums">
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
          className="h-2 w-full overflow-hidden rounded-full bg-surface-muted ring-1 ring-line"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${meterColorClass}`}
            style={{ width: `${readiness.score}%` }}
          />
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
          <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 text-ink-muted">
            {readiness.confirmedFields}/{readiness.totalFields} fields
          </span>
          <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 text-ink-muted">
            {readiness.confirmedChecklist}/{readiness.totalChecklist} checklist
          </span>
          <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 text-ink-muted">
            {readiness.openBlockers} blockers
          </span>
          {readiness.conflictCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-badge-clash-border bg-badge-clash-bg px-2 py-0.5 font-medium text-badge-clash-fg">
              <Lightning size={11} weight="fill" aria-hidden="true" className="shrink-0" />
              <span>
                {readiness.conflictCount}{' '}
                {readiness.conflictCount === 1 ? 'clash' : 'clashes'}
              </span>
            </span>
          )}
          {readiness.unverifiedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-badge-unverified-border bg-badge-unverified-bg px-2 py-0.5 font-medium text-badge-unverified-fg">
              <WarningCircle size={11} weight="bold" aria-hidden="true" className="shrink-0" />
              <span>{readiness.unverifiedCount} unverified excluded</span>
            </span>
          )}
        </div>
      </div>

      {/* Scope-Clash cards */}
      {analysis.conflicts.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-badge-clash-fg">
              <Lightning size={14} weight="fill" aria-hidden="true" />
              <span>Detected Conflicts ({analysis.conflicts.length})</span>
            </h3>
            <StatusBadge variant="scope_clash" size="sm" />
          </div>
          <ul className="space-y-2">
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
                  className={`rounded-lg border border-badge-clash-border bg-badge-clash-bg p-3 transition ${
                    isActive ? 'ring-2 ring-accent' : ''
                  }`.trim()}
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      onSelectItem(isActive ? null : conflict.id)
                    }
                    className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <p className="text-xs font-semibold text-badge-clash-fg">
                      {conflict.title}
                    </p>
                    <p className="mt-1 break-words text-xs leading-snug text-ink">
                      {conflict.summary}
                    </p>
                  </button>

                  {conflict.rawClaims.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {conflict.rawClaims.map((rc, idx) => (
                        <button
                          key={`${conflict.id}-claim-${idx}`}
                          type="button"
                          onClick={() =>
                            onSelectItem(rc.spanId ?? conflict.id)
                          }
                          className="max-w-full break-words rounded-md border border-badge-clash-border bg-surface px-2 py-1 text-left text-[11px] font-medium text-badge-clash-fg transition hover:bg-badge-clash-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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

      {/* Editable structured fields */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-ink">
          Structured Fields ({analysis.fields.length})
        </h3>

        {analysis.fields.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface-muted px-3 py-2 text-xs text-ink-muted">
            No structured fields extracted yet.
          </p>
        ) : (
          <ul className="space-y-2">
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
                  className={`rounded-lg border border-line bg-surface-muted p-3 transition ${
                    isActive ? 'ring-2 ring-accent' : ''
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
                      className="text-left text-xs font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {field.label}
                    </button>
                    <StatusBadge variant={field.origin} size="sm" />
                  </div>

                  {isEditing ? (
                    <div className="mt-2 space-y-2">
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
                        className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveEditing(field.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-accent-fg transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Check size={12} weight="bold" aria-hidden="true" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-badge-fallback-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
                          field.value
                            ? 'text-ink'
                            : 'italic text-ink-muted'
                        }`}
                      >
                        {field.value ?? 'Not specified in brief'}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <button
                          ref={(el) => {
                            editButtonRefs.current[field.id] = el;
                          }}
                          type="button"
                          onClick={() => startEditing(field.id, field.value)}
                          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink transition hover:bg-badge-fallback-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
                            className="inline-flex items-center gap-1 rounded-md border border-badge-override-border bg-badge-override-bg px-2 py-1 text-[11px] font-medium text-badge-override-fg transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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

      {/* Checklist */}
      <div className="space-y-2 border-t border-line pt-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <ListChecks size={14} weight="bold" aria-hidden="true" />
          <span>Checklist ({analysis.checklist.length})</span>
        </h3>

        {analysis.checklist.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface-muted px-3 py-2 text-xs text-ink-muted">
            No checklist items yet.
          </p>
        ) : (
          <ul className="space-y-1.5">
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
                  className={`rounded-lg border border-line bg-surface-muted p-2.5 transition ${
                    isActive ? 'ring-2 ring-accent' : ''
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
                      className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <p className="text-xs font-medium text-ink">
                        {item.label}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-muted">
                        <span>{item.category}</span>
                        <span className={`inline-flex items-center gap-1 ${statusMeta.classes}`}>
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
                          className="inline-flex items-center gap-1 rounded-md border border-badge-override-border bg-badge-override-bg px-2 py-0.5 text-[11px] font-medium text-badge-override-fg transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
