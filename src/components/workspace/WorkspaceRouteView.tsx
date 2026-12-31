'use client';

import {
  ArrowRight,
  Export,
  ShieldCheck,
  SidebarSimple,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { FallbackBadge } from '@/components/ui/FallbackBadge';
import { ProjectTypeSelect } from '@/components/ui/ProjectTypeSelect';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { NonProjectState } from '@/components/workspace/NonProjectState';
import { ProjectsSidebar } from '@/components/workspace/ProjectsSidebar';
import { StagedLoader } from '@/components/workspace/StagedLoader';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { BriefComposer } from './BriefComposer';
import { sourceText } from '@/lib/brief-draft';
import { activeGaps } from '@/lib/readiness';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import { maskPii } from '@/lib/pii';
import { SAMPLES } from '@/lib/samples';

export function WorkspaceRouteView() {
  const {
    state,
    updates,
    dispatch,
    projects,
    activeProject,
    activeProjectId,
    sidebarOpen,
    setSidebarOpen,
    createNewProject,
    selectProject,
    renameProject,
    togglePinProject,
    archiveProject,
    unarchiveProject,
    deleteProject,
    hasAnySavedContent,
    draftText,
    setDraftText,
    hasHydrated,
    inWorkspace,
    isAnalyzing,
    analyzingStageById,
    loaderState,
    activeMaskedCount,
    analyzeError,
    errorBannerNode,
    isRetryingQuestions,
    retryError,
    runLiveAnalyze,
    handleCancelAnalyze,
    handleSelectSample,
    handleClearSession,
    handleRetryQuestions,
    openExport,
  } = useWorkspace();

  const visibleAnalysis = useMemo(() => state.analysis && activeGaps(state.analysis), [state.analysis]);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(activeProject.title);
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isEditingTitle) {
      setTitleDraft(activeProject.title);
    }
  }, [activeProject.title, activeProject.id, isEditingTitle]);

  useEffect(() => {
    if (hasHydrated && !inWorkspace && !isAnalyzing) {
      textareaRef.current?.focus();
    }
  }, [hasHydrated, inWorkspace, isAnalyzing, activeProjectId]);

  const charCount = draftText.length;
  const trimmedLen = draftText.trim().length;
  const isOverCap = charCount > MAX_BRIEF_CHARS;
  const isNearCap =
    !isOverCap && charCount >= Math.floor(MAX_BRIEF_CHARS * 0.85);
  const canSubmit = trimmedLen > 0 && !isOverCap;
  const maxCharsLabel = MAX_BRIEF_CHARS.toLocaleString('en-US');

  const isResultView =
    !isAnalyzing && inWorkspace && Boolean(state.analysis?.isProjectRequest);
  const hasConflicts =
    isResultView && (visibleAnalysis?.conflicts.length ?? 0) > 0;
  const isManualFallback = isResultView && state.source === 'fallback';

  const deferredDraftText = useDeferredValue(draftText);

  const piiPreviewCount = useMemo(() => {
    if (!state.piiEnabled || deferredDraftText.length === 0) return 0;
    return maskPii(deferredDraftText, {
      maskEmails: true,
      maskPhones: true,
      maskUrls: state.maskUrls,
      maskNames: state.maskNames,
    }).counts.total;
  }, [
    deferredDraftText,
    state.piiEnabled,
    state.maskUrls,
    state.maskNames,
  ]);

  function handleTitleCommit() {
    setIsEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed !== activeProject.title) {
      renameProject(activeProjectId, trimmed);
    }
  }

  function handleTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      setTitleDraft(activeProject.title);
      setIsEditingTitle(false);
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.currentTarget.blur();
    }
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      if (canSubmit) {
        event.preventDefault();
        void runLiveAnalyze(draftText);
      }
    }
  }

  const counterColorClass = isOverCap
    ? 'text-badge-clash-fg font-semibold'
    : isNearCap
      ? 'text-badge-unverified-fg font-medium'
      : 'text-ink-subtle';

  const sidebarElement = (
    <ProjectsSidebar
      projects={projects}
      activeProjectId={activeProjectId}
      analyzingStageById={analyzingStageById}
      desktopOpen={sidebarOpen}
      mobileOpen={mobileSidebarOpen}
      piiEnabled={state.piiEnabled}
      maskUrls={state.maskUrls}
      onTogglePii={(enabled) =>
        dispatch({ type: 'SET_PII_ENABLED', payload: { enabled } })
      }
      onToggleMaskUrls={(enabled) =>
        dispatch({ type: 'SET_MASK_URLS', payload: { enabled } })
      }
      onClearSession={hasAnySavedContent ? handleClearSession : undefined}
      onOpenDesktop={() => setSidebarOpen(true)}
      onCloseDesktop={() => setSidebarOpen(false)}
      onCloseMobile={() => setMobileSidebarOpen(false)}
      onCreateProject={createNewProject}
      onSelectProject={selectProject}
      onRenameProject={renameProject}
      onTogglePinProject={togglePinProject}
      onArchiveProject={archiveProject}
      onUnarchiveProject={unarchiveProject}
      onDeleteProject={deleteProject}
    />
  );

  if (!hasHydrated) {
    return (
      <div className="flex min-h-dvh w-full flex-1 items-center justify-center px-6 text-sm text-ink-muted">
        Loading workspace…
      </div>
    );
  }

  let mainBody: React.ReactNode;

  if (isAnalyzing) {
    mainBody = (
      <main className="page-enter flex min-h-0 min-w-0 flex-1 items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-xl">
          <StagedLoader
            loaderState={loaderState}
            onCancel={() => handleCancelAnalyze(activeProjectId)}
            maskedCount={activeMaskedCount}
          />
        </div>
      </main>
    );
  } else if (!inWorkspace) {
    mainBody = (
      <main className="page-enter flex min-h-0 min-w-0 flex-1 flex-col bg-void">
        {/* Full-canvas writing surface — zero nested horizontal dividers */}
        <div className="flex min-h-0 flex-1 flex-col">
          <label htmlFor="brief-paste-input" className="sr-only">
            Client brief text
          </label>
          <textarea
            ref={textareaRef}
            id="brief-paste-input"
            data-pet-perch="rim-bottom"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            aria-invalid={isOverCap}
            aria-describedby={isOverCap ? 'brief-cap-warning' : undefined}
            placeholder="Paste a client WhatsApp thread, Hinglish voice-note transcript, email chain, or one-line project request…"
            className="min-h-[48dvh] w-full flex-1 resize-none border-0 bg-transparent px-5 py-6 text-[15px] leading-[1.7] text-ink placeholder:text-ink-subtle focus:outline-none sm:px-6 sm:py-7 sm:text-base lg:min-h-0 lg:px-10 lg:py-8"
          />

          {/* Error banner docked cleanly inside canvas */}
          {errorBannerNode ? (
            <div className="shrink-0 border-t border-line px-5 py-3 sm:px-6 lg:px-10">
              {errorBannerNode}
            </div>
          ) : null}

          {/* Unified h-14 bottom bar mirroring the top ribbon & sidebar Settings row */}
          <div
            data-pet-perch="bar"
            className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-muted/45 px-4 py-2 sm:px-6 lg:h-14 lg:flex-nowrap lg:py-0"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
              {charCount === 0 ? (
                <>
                  <span className="text-xs text-ink-subtle">Try a sample</span>
                  {SAMPLES.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        handleSelectSample(sample.id, false);
                        textareaRef.current?.focus();
                      }}
                      className="text-[13px] text-ink-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
                    >
                      {sample.title}
                    </button>
                  ))}
                </>
              ) : isOverCap ? (
                <p
                  id="brief-cap-warning"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-badge-clash-fg"
                >
                  <WarningCircle
                    size={14}
                    weight="bold"
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span>
                    Over the {maxCharsLabel}-character limit by{' '}
                    <span className="tabular-nums">
                      {(charCount - MAX_BRIEF_CHARS).toLocaleString('en-US')}
                    </span>{' '}
                    — trim older replies.
                  </span>
                </p>
              ) : isNearCap ? (
                <p className="flex items-center gap-1.5 text-xs font-medium text-badge-unverified-fg">
                  <WarningCircle
                    size={14}
                    weight="bold"
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span>
                    Approaching {maxCharsLabel} limit &middot; &ge;&nbsp;8,000
                    chars use Adaption overflow.
                  </span>
                </p>
              ) : null}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2.5">
              <div className="sm:hidden">
                <ProjectTypeSelect
                  id="compose-project-type-mobile"
                  placement="up"
                  value={state.projectTypeOverride}
                  onChange={(projectType) =>
                    dispatch({
                      type: 'SET_PROJECT_TYPE',
                      payload: { projectType },
                    })
                  }
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  void runLiveAnalyze(draftText);
                }}
                disabled={!canSubmit}
                title="Analyze brief (Ctrl/Cmd + Enter)"
                className="group inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-fg transition-transform duration-150 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:bg-surface-elevated disabled:text-ink-subtle disabled:hover:scale-100 sm:px-5"
              >
                <span>Analyze brief</span>
                <ArrowRight
                  size={14}
                  weight="bold"
                  aria-hidden="true"
                  className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:group-enabled:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                />
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  } else if (!state.analysis!.isProjectRequest) {
    mainBody = (
      <NonProjectState
        onBackToEditor={() => {
          dispatch({ type: 'RESET_TO_PASTE' });
        }}
      />
    );
  } else {
    mainBody = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {analyzeError && (
          <div className="w-full shrink-0 border-b border-line px-4 py-3 sm:px-6">
            {errorBannerNode}
          </div>
        )}
        <WorkspaceShell
          key={activeProjectId}
          rawText={sourceText(state.sources)}
          sources={state.sources}
          analysis={visibleAnalysis!}
          verificationMeta={state.verificationMeta!}
          phaseBStatus={state.phaseBStatus}
          piiEntries={state.piiEntries}
          showMasked={state.showMasked}
          onToggleShowMasked={(showMasked) =>
            dispatch({ type: 'SET_SHOW_MASKED', payload: { showMasked } })
          }
          projectTypeOverride={state.projectTypeOverride}
          activeItemId={state.activeItemId}
          onSelectItem={(itemId) =>
            dispatch({ type: 'SET_ACTIVE_ITEM', payload: { itemId } })
          }
          activePane={state.activePane}
          onChangePane={(pane) =>
            dispatch({ type: 'SET_ACTIVE_PANE', payload: { pane } })
          }
          onEditField={(fieldId, value) =>
            dispatch({ type: 'EDIT_FIELD', payload: { fieldId, value } })
          }
          onConfirmItem={(target, id) =>
            dispatch({ type: 'OVERRIDE_STATUS', payload: { target, id } })
          }
          onStageOption={(questionId, optionId) => {
            updates.clearError();
            dispatch({ type: 'STAGE_OPTION', questionId, optionId });
          }}
          onEditQuestion={(payload) =>
            dispatch({ type: 'EDIT_QUESTION', payload })
          }
          onAddQuestion={(payload) =>
            dispatch({ type: 'ADD_QUESTION', payload })
          }
          onToggleDismissQuestion={(questionId, dismissed) =>
            dispatch({
              type: 'TOGGLE_DISMISS_QUESTION',
              payload: { questionId, dismissed },
            })
          }
          choices={state.updateDraft.choices}
          onResolveConflict={updates.resolveConflict}
          disabled={Boolean(updates.pending)}
          onRetryQuestions={() => {
            void handleRetryQuestions();
          }}
          isRetryingQuestions={isRetryingQuestions}
          retryError={retryError}
        />
        <BriefComposer key={`composer-${activeProjectId}`} />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh w-full flex-1 lg:h-dvh lg:min-h-0 lg:overflow-clip">
      {sidebarElement}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-void">
        {/* Permanent stationary h-14 top ribbon — border-b stays locked at exact y=56px across every project state */}
        <header
          data-pet-perch="ribbon"
          className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-muted/45 px-4 sm:px-6"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation drawer"
              aria-expanded={mobileSidebarOpen}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink lg:hidden"
            >
              <SidebarSimple size={17} aria-hidden="true" />
            </button>

            <input
              type="text"
              value={titleDraft}
              onFocus={() => setIsEditingTitle(true)}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={handleTitleCommit}
              onKeyDown={handleTitleKeyDown}
              maxLength={56}
              placeholder="Untitled brief"
              aria-label="Current project name"
              className="h-8 min-w-0 max-w-md flex-1 truncate rounded-lg border border-transparent bg-transparent px-2.5 py-0 font-display text-[15px] font-medium leading-none tracking-[-0.015em] text-ink placeholder:text-ink-subtle transition-colors hover:bg-ink/[0.04] focus:border-line-strong focus:bg-surface focus:outline-none"
            />

            {!isAnalyzing && (!inWorkspace || isResultView) && (
              <>
                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px shrink-0 bg-line sm:block"
                />
                <div className="hidden shrink-0 sm:block">
                  <ProjectTypeSelect
                    id="workspace-project-type"
                    placement="down"
                    variant="ghost"
                    value={state.projectTypeOverride}
                    detectedProjectType={
                      isResultView ? state.analysis!.detectedProjectType : null
                    }
                    onChange={(projectType) =>
                      dispatch({
                        type: 'SET_PROJECT_TYPE',
                        payload: { projectType },
                      })
                    }
                  />
                </div>
              </>
            )}

            {isResultView && (
              <>
                {isManualFallback && (
                  <FallbackBadge
                    label="Manual / Fallback"
                    size="md"
                    className="hidden md:inline-flex"
                  />
                )}

                {hasConflicts && (
                  <span className="hidden shrink-0 md:inline-flex">
                    <StatusBadge variant="scope_clash" size="sm" />
                  </span>
                )}
              </>
            )}
          </div>

          {!isAnalyzing && !inWorkspace ? (
            <div className="flex shrink-0 items-center gap-3 text-xs sm:gap-4">
              <span
                role={
                  state.piiEnabled && piiPreviewCount > 0 ? 'status' : undefined
                }
                aria-live={
                  state.piiEnabled && piiPreviewCount > 0 ? 'polite' : undefined
                }
                className={`hidden items-center gap-1.5 sm:inline-flex ${
                  !state.piiEnabled
                    ? 'text-badge-unverified-fg'
                    : piiPreviewCount > 0
                      ? 'text-badge-override-fg'
                      : 'text-ink-subtle'
                }`}
              >
                {!state.piiEnabled ? (
                  <>
                    <WarningCircle
                      size={13}
                      weight="bold"
                      aria-hidden="true"
                    />
                    <span>PII masking off</span>
                  </>
                ) : piiPreviewCount > 0 ? (
                  <>
                    <ShieldCheck size={13} weight="fill" aria-hidden="true" />
                    <span className="tabular-nums">
                      {piiPreviewCount}{' '}
                      {piiPreviewCount === 1 ? 'item' : 'items'} masked on send
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck
                      size={13}
                      weight="regular"
                      aria-hidden="true"
                      className="text-badge-verified-fg"
                    />
                    <span>PII masking on</span>
                  </>
                )}
              </span>

              <span
                aria-hidden="true"
                className="hidden h-3.5 w-px bg-line sm:block"
              />

              <span
                className={`min-w-[5.75rem] text-right font-mono text-[11.5px] tabular-nums ${counterColorClass}`}
                aria-live="polite"
              >
                {charCount.toLocaleString('en-US')} / {maxCharsLabel}
              </span>
            </div>
          ) : isResultView ? (
            <button
              type="button"
              onClick={openExport}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:px-4"
            >
              <Export size={13} weight="bold" aria-hidden="true" />
              <span className="hidden sm:inline">Export brief.json</span>
              <span className="sm:hidden">Export</span>
            </button>
          ) : null}
        </header>

        {mainBody}
      </div>
    </div>
  );
}
