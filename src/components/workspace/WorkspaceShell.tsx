'use client';

import {
  ChatCircleText,
  FileText,
  ListChecks,
} from '@phosphor-icons/react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { isQuestionResolved } from '@/lib/readiness';
import type { Sources } from '@/lib/brief-draft';
import { BriefPane } from '@/components/brief-pane/BriefPane';
import { QuestionsPane } from '@/components/questions-pane/QuestionsPane';
import { SourcePane } from '@/components/source-pane/SourcePane';
import type {
  BriefAnalysis,
  PhaseBStatus,
  ProjectType,
  QuestionOption,
  VerificationMeta,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import type { OverrideTarget, WorkspacePaneId } from '@/lib/state';

export interface WorkspaceShellProps {
  rawText: string;
  sources: Sources;
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  phaseBStatus: PhaseBStatus | null;
  piiEntries: readonly PiiEntry[];
  showMasked: boolean;
  onToggleShowMasked: (showMasked: boolean) => void;
  projectTypeOverride: ProjectType | null;
  activeItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  activePane: WorkspacePaneId;
  onChangePane: (pane: WorkspacePaneId) => void;
  onEditField: (fieldId: string, value: string | null) => void;
  onConfirmItem: (target: OverrideTarget, id: string) => void;
  onStageOption: (questionId: string, optionId: string | null) => void;
  onEditQuestion?: (payload: {
    questionId: string;
    prompt: string;
    whyItMatters: string;
    options?: QuestionOption[];
  }) => void;
  onAddQuestion?: (payload: {
    id: string;
    prompt: string;
    whyItMatters: string;
    linkedGapIds?: string[];
  }) => void;
  onToggleDismissQuestion?: (questionId: string, dismissed?: boolean) => void;
  choices: Record<string, string>;
  disabled: boolean;
  onResolveConflict: (conflictId: string, choice: 'keep' | 'use_incoming') => void;
  onRetryQuestions: () => void;
  isRetryingQuestions?: boolean;
  retryError?: string | null;
}

export function WorkspaceShell({
  rawText,
  sources,
  analysis,
  verificationMeta,
  phaseBStatus,
  piiEntries,
  showMasked,
  onToggleShowMasked,
  projectTypeOverride,
  activeItemId,
  onSelectItem,
  activePane,
  onChangePane,
  onEditField,
  onConfirmItem,
  onStageOption,
  onEditQuestion,
  onAddQuestion,
  onToggleDismissQuestion,
  choices,
  disabled,
  onResolveConflict,
  onRetryQuestions,
  isRetryingQuestions = false,
  retryError = null,
}: WorkspaceShellProps) {
  const effectiveProjectType =
    projectTypeOverride ?? analysis.detectedProjectType;
  const tabRefs = useRef<
    Partial<Record<WorkspacePaneId, HTMLButtonElement | null>>
  >({});
  const [isDesktop, setIsDesktop] = useState(false);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const paneOrder: readonly WorkspacePaneId[] = ['source', 'brief', 'questions'];
  const activeTabIndex = Math.max(0, paneOrder.indexOf(activePane));

  function selectPane(nextPane: WorkspacePaneId) {
    if (nextPane === activePane) return;
    const nextIdx = paneOrder.indexOf(nextPane);
    setSlideDir(nextIdx > activeTabIndex ? 1 : -1);
    onChangePane(nextPane);
  }

  function followEvidence(id: string | null) {
    onSelectItem(id);
    if (isDesktop || !id) return;
    if (analysis.spans.some(s => s.id === id)) selectPane('source');
    else if (analysis.questions.some(q => q.id === id || q.linkedGapIds.includes(id))) selectPane('questions');
  }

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
      count: analysis.questions.filter((q) => !q.dismissed && !isQuestionResolved(q)).length,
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
    selectPane(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div className="page-enter flex min-h-0 flex-1 flex-col bg-void">
      {/* Responsive tab switcher (< lg) sits cleanly beneath the permanent top ribbon */}
      <div
        role="tablist"
        aria-label="Workspace panes"
        className="relative grid shrink-0 grid-cols-3 border-b border-line bg-surface-muted/45 lg:hidden"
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
              onClick={() => selectPane(id)}
              onKeyDown={(event) => handleTabKeyDown(event, idx)}
              className={`inline-flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap px-1.5 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink sm:px-2 ${
                isSelected
                  ? 'text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon
                size={14}
                weight={isSelected ? 'fill' : 'regular'}
                aria-hidden="true"
              />
              <span>{label}</span>
              <span className="tabular-nums rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-ink-muted">
                {count}
              </span>
            </button>
          );
        })}

        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-1/3 bg-ink transition-[translate] duration-250 ease-[var(--ease-out)] motion-reduce:transition-none"
          style={{
            translate: `${activeTabIndex * 100}% 0`,
          }}
        />
      </div>

      {/* Full-width unboxed 3-pane atmospheric canvas divided by fine hairlines */}
      <main
        className="grid min-h-0 w-full flex-1 overflow-x-clip lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1fr)_minmax(0,1.12fr)] lg:grid-rows-[minmax(0,1fr)] lg:divide-x lg:divide-line lg:overflow-clip"
        style={
          {
            '--pane-slide-x': `${slideDir * 14}px`,
          } as CSSProperties
        }
      >
        <section
          id="pane-source"
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? 'heading-source' : 'tab-source'}
          className={`min-w-0 p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain ${
            activePane === 'source'
              ? 'mobile-pane-enter block'
              : 'hidden lg:block'
          }`}
        >
          <SourcePane
            rawText={rawText}
            sources={sources}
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
          className={`min-w-0 p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain ${
            activePane === 'brief'
              ? 'mobile-pane-enter block'
              : 'hidden lg:block'
          }`}
        >
          <BriefPane
            analysis={analysis}
            projectType={effectiveProjectType}
            activeItemId={activeItemId}
            onSelectItem={followEvidence}
            onEditField={onEditField}
            onConfirmItem={onConfirmItem}
            onResolveConflict={onResolveConflict}
          />
        </section>

        <section
          id="pane-questions"
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? 'heading-questions' : 'tab-questions'}
          className={`min-w-0 p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain ${
            activePane === 'questions'
              ? 'mobile-pane-enter block'
              : 'hidden lg:block'
          }`}
        >
          <QuestionsPane
            analysis={analysis}
            projectType={effectiveProjectType}
            phaseBStatus={phaseBStatus}
            piiEntries={piiEntries}
            activeItemId={activeItemId}
            onSelectItem={followEvidence}
            onStageOption={onStageOption}
            onEditQuestion={onEditQuestion}
            onAddQuestion={onAddQuestion}
            onToggleDismissQuestion={onToggleDismissQuestion}
            choices={choices}
            disabled={disabled}
            onResolveConflict={onResolveConflict}
            onRetryQuestions={onRetryQuestions}
            isRetryingQuestions={isRetryingQuestions}
            retryError={retryError}
          />
        </section>
      </main>
    </div>
  );
}
