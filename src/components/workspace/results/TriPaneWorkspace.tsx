'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator';
import { BriefExportDrawer } from '@/components/workspace/results/BriefExportDrawer';
import { BriefPane } from '@/components/workspace/results/BriefPane';
import { QuestionsPane } from '@/components/workspace/results/QuestionsPane';
import {
  SourcePane,
  type SpanJumpTarget,
} from '@/components/workspace/results/SourcePane';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { computeReadiness, isBriefEstimateReady, isQuestionResolved } from '@/lib/readiness';

type MobileTabId = 'source' | 'brief' | 'questions';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isMobile;
}

export function TriPaneWorkspace() {
  const {
    state,
    dispatch,
    activeProject,
    isUpdating,
    updateError,
    lastUpdateSummary,
    submitUpdate,
    retryQuestions,
    undoLastUpdate,
    dismissUpdateError,
  } = useWorkspace();

  const analysis = state.analysis!;
  const verificationMeta = state.verificationMeta!;
  const effectiveProjectType =
    state.projectTypeOverride ?? analysis.detectedProjectType;

  const isMobile = useIsMobileViewport();
  const [mobileTab, setMobileTab] = useState<MobileTabId>('brief');
  const [exportOpen, setExportOpen] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<SpanJumpTarget | null>(null);

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const sourceTabRef = useRef<HTMLButtonElement | null>(null);
  const briefTabRef = useRef<HTMLButtonElement | null>(null);
  const questionsTabRef = useRef<HTMLButtonElement | null>(null);

  const activeTabRef =
    mobileTab === 'source'
      ? sourceTabRef
      : mobileTab === 'questions'
        ? questionsTabRef
        : briefTabRef;
  const indicator = useSlidingIndicator(tabBarRef, activeTabRef, mobileTab, 'x');

  const readiness = useMemo(
    () =>
      computeReadiness(analysis, effectiveProjectType, {
        dismissedGapIds: state.dismissedGapIds,
      }),
    [analysis, effectiveProjectType, state.dismissedGapIds],
  );

  const isReady = useMemo(
    () =>
      state.loopStatus === 'ready' ||
      isBriefEstimateReady(analysis, {
        dismissedGapIds: state.dismissedGapIds,
      }),
    [analysis, state.dismissedGapIds, state.loopStatus],
  );

  const openQuestionCount = useMemo(
    () =>
      analysis.questions.filter((q) => !q.dismissed && !isQuestionResolved(q))
        .length,
    [analysis.questions],
  );

  const handleJumpToSpan = useCallback((spanId: string, sourceId?: string) => {
    setMobileTab('source');
    setJumpTarget((prev) => ({
      spanId,
      sourceId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const sourcePane = (
    <SourcePane
      sources={state.sources}
      rawText={state.rawText}
      spans={analysis.spans}
      jumpTarget={jumpTarget}
      onDismissWarning={(sourceId) =>
        dispatch({ type: 'DISMISS_SOURCE_WARNING', payload: { sourceId } })
      }
    />
  );

  const briefPane = (
    <BriefPane
      analysis={analysis}
      readiness={readiness}
      source={state.source}
      dismissedGapIds={state.dismissedGapIds}
      isReady={isReady}
      onUpdateField={(fieldKey, value) =>
        dispatch({
          type: 'UPDATE_FIELD',
          payload: {
            fieldKey,
            value,
            ...(fieldKey === 'budget' && value !== null
              ? { currencyConfirmed: !/\(currency\s+tbc\)/i.test(value) }
              : {}),
          },
        })
      }
      onConfirmField={(fieldId) =>
        dispatch({ type: 'CONFIRM_FIELD', payload: { fieldId } })
      }
      onToggleChecklistExcluded={(itemId) =>
        dispatch({ type: 'TOGGLE_CHECKLIST_EXCLUDED', payload: { itemId } })
      }
      onConfirmChecklistItem={(itemId) =>
        dispatch({ type: 'CONFIRM_CHECKLIST_ITEM', payload: { itemId } })
      }
      onAddChecklistItem={(label) =>
        dispatch({ type: 'ADD_CHECKLIST_ITEM', payload: { label } })
      }
      onDismissGap={(gapId) =>
        dispatch({ type: 'DISMISS_GAP', payload: { gapId } })
      }
      onJumpToSpan={(spanId) => handleJumpToSpan(spanId)}
      onOpenExport={() => setExportOpen(true)}
    />
  );

  const questionsPane = (
    <QuestionsPane
      analysis={analysis}
      readiness={readiness}
      projectTitle={activeProject.title}
      projectType={effectiveProjectType}
      piiEntries={state.piiEntries}
      loopStatus={state.loopStatus}
      phaseBStatus={state.phaseBStatus}
      readyNote={state.readyNote}
      questionsError={state.questionsError}
      composerText={state.composerText}
      stagedSelections={state.stagedSelections}
      isUpdating={isUpdating}
      updateError={updateError}
      lastUpdateSummary={lastUpdateSummary}
      canUndo={state.undo !== null}
      onComposerTextChange={(text) =>
        dispatch({ type: 'SET_COMPOSER_TEXT', payload: { text } })
      }
      onToggleOption={(questionId, optionId) =>
        dispatch({
          type: 'TOGGLE_STAGED_OPTION',
          payload: { questionId, optionId },
        })
      }
      onRemoveStagedOption={(questionId) =>
        dispatch({ type: 'REMOVE_STAGED_OPTION', payload: { questionId } })
      }
      onSubmitUpdate={() => void submitUpdate()}
      onApplyStagedOnly={() => void submitUpdate({ skipText: true })}
      onRetryQuestions={() => void retryQuestions()}
      onDismissUpdateError={dismissUpdateError}
      onDismissQuestion={(questionId) =>
        dispatch({
          type: 'DISMISS_QUESTION',
          payload: { questionId, dismissGaps: true },
        })
      }
      onReopenQuestion={(questionId) =>
        dispatch({ type: 'REOPEN_QUESTION', payload: { questionId } })
      }
      onResolvePendingConflict={(conflictId, decision) =>
        dispatch({
          type: 'RESOLVE_PENDING_CONFLICT',
          payload: { conflictId, decision },
        })
      }
      onCaptureCopiedSnapshot={(snapshot) =>
        dispatch({ type: 'SET_COPIED_SNAPSHOT', payload: { snapshot } })
      }
      onUndo={undoLastUpdate}
      onJumpToSpan={(spanId) => handleJumpToSpan(spanId)}
      onOpenExport={() => setExportOpen(true)}
    />
  );

  return (
    <main className="page-enter flex min-h-0 min-w-0 flex-1 flex-col bg-void lg:h-full lg:overflow-clip">
      {/* Mobile (< lg) 3-tab bar with sliding indicator */}
      <div
        ref={tabBarRef}
        role="tablist"
        aria-label="Workspace panes"
        data-pet-perch="pane-ribbon"
        className="relative flex shrink-0 items-center border-b border-line bg-surface-muted/45 lg:hidden"
      >
        {indicator ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 h-0.5 bg-ink transition-[transform,width] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none"
            style={{
              width: `${indicator.size}px`,
              transform: `translateX(${indicator.offset}px)`,
            }}
          />
        ) : null}

        <button
          ref={sourceTabRef}
          id="pane-tab-source"
          type="button"
          role="tab"
          aria-selected={mobileTab === 'source'}
          aria-controls="pane-panel-source"
          onClick={() => setMobileTab('source')}
          className={`flex h-10 flex-1 items-center justify-center gap-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
            mobileTab === 'source' ? 'text-ink' : 'text-ink-muted'
          }`}
        >
          <span>Source</span>
          <span className="font-mono text-[10.5px] text-ink-subtle tabular-nums">
            {Math.max(1, state.sources.length)}
          </span>
        </button>

        <button
          ref={briefTabRef}
          id="pane-tab-brief"
          type="button"
          role="tab"
          aria-selected={mobileTab === 'brief'}
          aria-controls="pane-panel-brief"
          onClick={() => setMobileTab('brief')}
          className={`flex h-10 flex-1 items-center justify-center gap-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
            mobileTab === 'brief' ? 'text-ink' : 'text-ink-muted'
          }`}
        >
          <span>Brief</span>
          <span className="font-mono text-[10.5px] text-ink-subtle tabular-nums">
            {readiness.score}%
          </span>
        </button>

        <button
          ref={questionsTabRef}
          id="pane-tab-questions"
          type="button"
          role="tab"
          aria-selected={mobileTab === 'questions'}
          aria-controls="pane-panel-questions"
          onClick={() => setMobileTab('questions')}
          className={`flex h-10 flex-1 items-center justify-center gap-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
            mobileTab === 'questions' ? 'text-ink' : 'text-ink-muted'
          }`}
        >
          <span>Questions</span>
          <span
            className={`font-mono text-[10.5px] tabular-nums ${
              openQuestionCount > 0 ? 'text-ink' : 'text-ink-subtle'
            }`}
          >
            {openQuestionCount}
          </span>
        </button>
      </div>

      {/* Desktop 3-pane split (27% / 37% / 36%) inside locked viewport; mobile scoped tabpanels */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:h-full lg:grid-cols-[27fr_37fr_36fr] lg:divide-x lg:divide-line lg:overflow-clip">
        <section
          id="pane-panel-source"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-source' : undefined}
          aria-label={isMobile ? undefined : 'Source evidence pane'}
          hidden={isMobile && mobileTab !== 'source'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden"
        >
          {sourcePane}
        </section>

        <section
          id="pane-panel-brief"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-brief' : undefined}
          aria-label={isMobile ? undefined : 'Brief truth pane'}
          hidden={isMobile && mobileTab !== 'brief'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden"
        >
          {briefPane}
        </section>

        <section
          id="pane-panel-questions"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-questions' : undefined}
          aria-label={isMobile ? undefined : 'Questions and update pane'}
          hidden={isMobile && mobileTab !== 'questions'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden"
        >
          {questionsPane}
        </section>
      </div>

      <BriefExportDrawer
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        analysis={analysis}
        verificationMeta={verificationMeta}
        source={state.source ?? 'live'}
        projectType={effectiveProjectType}
        readiness={readiness}
        sources={state.sources}
        turns={state.turns}
        dismissedGapIds={state.dismissedGapIds}
        projectTitle={activeProject.title}
      />
    </main>
  );
}
