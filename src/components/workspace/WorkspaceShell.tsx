'use client';

import {
  ArrowClockwise,
  ChatCircleText,
  Export,
  FileText,
  ListChecks,
  NotePencil,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BriefPane } from '@/components/brief-pane/BriefPane';
import { QuestionsPane } from '@/components/questions-pane/QuestionsPane';
import { SourcePane } from '@/components/source-pane/SourcePane';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from '@/lib/constants';
import type {
  BriefAnalysis,
  PhaseBStatus,
  ProjectType,
  ResponseSource,
  VerificationMeta,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import type { OverrideTarget, WorkspacePaneId } from '@/lib/state';

export interface WorkspaceShellProps {
  rawText: string;
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  source: ResponseSource | null;
  phaseBStatus: PhaseBStatus | null;
  piiEntries: readonly PiiEntry[];
  showMasked: boolean;
  onToggleShowMasked: (showMasked: boolean) => void;
  projectTypeOverride: ProjectType | null;
  onProjectTypeChange: (projectType: ProjectType | null) => void;
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  activePane: WorkspacePaneId;
  onChangePane: (pane: WorkspacePaneId) => void;
  onEditField: (fieldId: string, value: string | null) => void;
  onConfirmItem: (target: OverrideTarget, id: string) => void;
  onResolveQuestion: (questionId: string, optionId: string | null) => void;
  onRetryQuestions: () => void;
  isRetryingQuestions?: boolean;
  retryError?: string | null;
  onRerunLive: () => void;
  onOpenExport: () => void;
}

export function WorkspaceShell({
  rawText,
  analysis,
  verificationMeta,
  source,
  phaseBStatus,
  piiEntries,
  showMasked,
  onToggleShowMasked,
  projectTypeOverride,
  onProjectTypeChange,
  activeItemId,
  onSelectItem,
  activePane,
  onChangePane,
  onEditField,
  onConfirmItem,
  onResolveQuestion,
  onRetryQuestions,
  isRetryingQuestions = false,
  retryError = null,
  onRerunLive,
  onOpenExport,
}: WorkspaceShellProps) {
  const effectiveProjectType =
    projectTypeOverride ?? analysis.detectedProjectType;
  const hasConflicts = analysis.conflicts.length > 0;
  const isSampleFallback = source === 'sample-cache';
  const isManualFallback = source === 'fallback';
  const tabRefs = useRef<Partial<Record<WorkspacePaneId, HTMLButtonElement | null>>>({});
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const tabs: ReadonlyArray<{
    id: WorkspacePaneId;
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
      count: analysis.questions.length,
      Icon: ChatCircleText,
    },
  ];

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    onChangePane(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Compact workspace sub-bar */}
      <div className="shrink-0 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="workspace-project-type"
              className="text-[11px] font-medium text-ink-muted"
            >
              Project type
            </label>
            <select
              id="workspace-project-type"
              value={projectTypeOverride ?? ''}
              onChange={(e) => {
                const value = e.target.value;
                onProjectTypeChange(
                  value === '' ? null : (value as ProjectType),
                );
              }}
              className="rounded-md border border-line bg-surface-muted px-2 py-1 text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <option value="">
                Auto-detect
                {analysis.detectedProjectType
                  ? ` (${PROJECT_TYPE_LABELS[analysis.detectedProjectType]})`
                  : ''}
              </option>
              {PROJECT_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {PROJECT_TYPE_LABELS[pt]}
                </option>
              ))}
            </select>

            {isSampleFallback && (
              <button
                type="button"
                onClick={onRerunLive}
                title="Re-run this cached Demo fallback sample live through the API"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <ArrowClockwise size={12} weight="bold" aria-hidden="true" />
                <span>Re-run live</span>
              </button>
            )}

            {isManualFallback && (
              <span
                title="Manual brief or fallback workspace — not live LLM output"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-badge-fallback-border bg-badge-fallback-bg px-2 py-0.5 text-[11px] font-medium leading-tight text-badge-fallback-fg"
              >
                <NotePencil size={12} weight="bold" aria-hidden="true" className="shrink-0" />
                <span>Manual / Fallback</span>
              </span>
            )}

            {hasConflicts && <StatusBadge variant="scope_clash" size="sm" />}
          </div>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Export size={14} weight="bold" aria-hidden="true" />
            <span>Export brief.json</span>
          </button>
        </div>

        {/* Responsive tab switcher (< lg) */}
        <div
          role="tablist"
          aria-label="Workspace panes"
          className="grid grid-cols-3 border-t border-line bg-surface lg:hidden"
        >
          {tabs.map(({ id, label, count, Icon }, idx) => {
            const isSelected = activePane === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                role="tab"
                type="button"
                id={`tab-${id}`}
                aria-selected={isSelected}
                aria-controls={`pane-${id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => onChangePane(id)}
                onKeyDown={(event) => handleTabKeyDown(event, idx)}
                className={`inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-1.5 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent sm:px-2 ${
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
      </div>

      {/* 3-pane desktop workspace (independent pane scroll on lg+) */}
      <main className="mx-auto grid min-h-0 w-full max-w-[1440px] flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-3 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden lg:py-4">
        <section
          id="pane-source"
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? 'heading-source' : 'tab-source'}
          className={`min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:p-1 ${
            activePane === 'source' ? 'block' : 'hidden lg:block'
          }`}
        >
          <SourcePane
            rawText={rawText}
            analysis={analysis}
            verificationMeta={verificationMeta}
            piiEntries={piiEntries}
            showMasked={showMasked}
            onToggleShowMasked={onToggleShowMasked}
            activeItemId={activeItemId}
            onSelectItem={onSelectItem}
          />
        </section>

        <section
          id="pane-brief"
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? 'heading-brief' : 'tab-brief'}
          className={`min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:p-1 ${
            activePane === 'brief' ? 'block' : 'hidden lg:block'
          }`}
        >
          <BriefPane
            analysis={analysis}
            projectType={effectiveProjectType}
            activeItemId={activeItemId}
            onSelectItem={onSelectItem}
            onEditField={onEditField}
            onConfirmItem={onConfirmItem}
          />
        </section>

        <section
          id="pane-questions"
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? 'heading-questions' : 'tab-questions'}
          className={`min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:p-1 ${
            activePane === 'questions' ? 'block' : 'hidden lg:block'
          }`}
        >
          <QuestionsPane
            analysis={analysis}
            projectType={effectiveProjectType}
            phaseBStatus={phaseBStatus}
            piiEntries={piiEntries}
            activeItemId={activeItemId}
            onSelectItem={onSelectItem}
            onResolveQuestion={onResolveQuestion}
            onRetryQuestions={onRetryQuestions}
            isRetryingQuestions={isRetryingQuestions}
            retryError={retryError}
          />
        </section>
      </main>
    </div>
  );
}
