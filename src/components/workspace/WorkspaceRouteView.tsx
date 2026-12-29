'use client';

import {
  ArrowRight,
  ShieldCheck,
  SidebarSimple,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { NonProjectState } from '@/components/workspace/NonProjectState';
import { ProjectsSidebar } from '@/components/workspace/ProjectsSidebar';
import { StagedLoader } from '@/components/workspace/StagedLoader';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import {
  MAX_BRIEF_CHARS,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
} from '@/lib/constants';
import type { ProjectType } from '@/lib/contracts';
import { maskPii } from '@/lib/pii';
import { SAMPLES } from '@/lib/samples';

export function WorkspaceRouteView() {
  const {
    state,
    dispatch,
    projects,
    activeProject,
    activeProjectId,
    sidebarOpen,
    setSidebarOpen,
    createNewProject,
    selectProject,
    renameProject,
    deleteProject,
    hasAnySavedContent,
    draftText,
    setDraftText,
    hasHydrated,
    inWorkspace,
    isAnalyzing,
    loaderStage,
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

  const piiPreviewCount = useMemo(() => {
    if (!state.piiEnabled || charCount === 0) return 0;
    return maskPii(draftText, {
      maskEmails: true,
      maskPhones: true,
      maskUrls: state.maskUrls,
      maskNames: state.maskNames,
    }).counts.total;
  }, [draftText, charCount, state.piiEnabled, state.maskUrls, state.maskNames]);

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

  const mobileMenuButton = (
    <button
      type="button"
      onClick={() => setMobileSidebarOpen(true)}
      aria-label="Open navigation drawer"
      aria-expanded={mobileSidebarOpen}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink lg:hidden"
    >
      <SidebarSimple size={17} aria-hidden="true" />
    </button>
  );

  const projectTitleInput = (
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
      className="min-w-0 max-w-md flex-1 truncate rounded-md bg-transparent px-2 py-1 font-display text-[15px] font-medium tracking-[-0.015em] text-ink placeholder:text-ink-subtle transition-colors hover:bg-surface/60 focus:bg-surface focus:outline-none focus:ring-1 focus:ring-line-strong"
    />
  );

  const sidebarElement = (
    <ProjectsSidebar
      projects={projects}
      activeProjectId={activeProjectId}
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

  let mainContent: React.ReactNode;

  if (isAnalyzing) {
    mainContent = (
      <main className="flex min-h-0 min-w-0 flex-1 items-center justify-center px-6 py-12 sm:px-10">
        <div className="page-enter w-full max-w-xl">
          <StagedLoader
            stage={loaderStage}
            onCancel={handleCancelAnalyze}
            maskedCount={activeMaskedCount}
          />
        </div>
      </main>
    );
  } else if (!inWorkspace) {
    mainContent = (
      <main className="page-enter flex min-h-0 min-w-0 flex-1 flex-col bg-void">
        {/* Top ribbon: exact h-14 aligned with sidebar brand header */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line bg-surface-muted/45 px-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {mobileMenuButton}
            {projectTitleInput}
          </div>

          <div className="flex shrink-0 items-center gap-3 text-xs sm:gap-4">
            <span
              role={state.piiEnabled && piiPreviewCount > 0 ? 'status' : undefined}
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
                  <WarningCircle size={13} weight="bold" aria-hidden="true" />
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
        </div>

        {/* Full-canvas writing surface — zero nested horizontal dividers */}
        <div className="flex min-h-0 flex-1 flex-col">
          <label htmlFor="brief-paste-input" className="sr-only">
            Client brief text
          </label>
          <textarea
            ref={textareaRef}
            id="brief-paste-input"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            aria-invalid={isOverCap}
            aria-describedby={isOverCap ? 'brief-cap-warning' : undefined}
            placeholder="Paste a client WhatsApp thread, Hinglish voice-note transcript, email chain, or one-line project request…"
            className="min-h-[48dvh] w-full flex-1 resize-none border-0 bg-transparent px-5 py-6 text-[15px] leading-[1.7] text-ink placeholder:text-ink-subtle focus:outline-none sm:px-6 sm:py-7 sm:text-base lg:min-h-0 lg:px-10 lg:py-8"
          />

          {/* Quiet sample links tucked inside the empty canvas (no extra dividing ribbon) */}
          {charCount === 0 && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 sm:px-6 lg:px-10">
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
            </div>
          )}

          {/* Inline cap warning strip (only rendered when near/over limit) */}
          {isOverCap ? (
            <div
              id="brief-cap-warning"
              role="alert"
              className="flex shrink-0 items-center gap-2 border-t border-badge-clash-border bg-badge-clash-bg px-5 py-2.5 text-xs font-medium text-badge-clash-fg sm:px-6 lg:px-10"
            >
              <WarningCircle
                size={15}
                weight="bold"
                aria-hidden="true"
                className="shrink-0"
              />
              <span>
                Exceeds the {maxCharsLabel}-character cap by{' '}
                <span className="tabular-nums">
                  {(charCount - MAX_BRIEF_CHARS).toLocaleString('en-US')}
                </span>{' '}
                characters. Trim older replies before analyzing.
              </span>
            </div>
          ) : isNearCap ? (
            <div className="flex shrink-0 items-center gap-2 border-t border-badge-unverified-border bg-badge-unverified-bg px-5 py-2.5 text-xs font-medium text-badge-unverified-fg sm:px-6 lg:px-10">
              <WarningCircle
                size={15}
                weight="bold"
                aria-hidden="true"
                className="shrink-0"
              />
              <span>
                Approaching the {maxCharsLabel}-character limit. Long briefs
                (&ge;&nbsp;8,000 chars) route via Adaption overflow first.
              </span>
            </div>
          ) : null}

          {/* Error banner docked cleanly above bottom ribbon */}
          {errorBannerNode ? (
            <div className="shrink-0 border-t border-line px-5 py-3 sm:px-6 lg:px-10">
              {errorBannerNode}
            </div>
          ) : null}
        </div>

        {/* Bottom ribbon: exact h-14 matching sidebar Settings bar & top ribbon */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-t border-line bg-surface-muted/45 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <label
              htmlFor="compose-project-type"
              className="sr-only sm:not-sr-only sm:shrink-0 sm:text-xs sm:font-medium sm:text-ink-subtle"
            >
              Type
            </label>
            <select
              id="compose-project-type"
              value={state.projectTypeOverride ?? ''}
              onChange={(e) => {
                const value = e.target.value;
                dispatch({
                  type: 'SET_PROJECT_TYPE',
                  payload: {
                    projectType: value === '' ? null : (value as ProjectType),
                  },
                });
              }}
              className="h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <option value="">Auto-detect</option>
              {PROJECT_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {PROJECT_TYPE_LABELS[pt]}
                </option>
              ))}
            </select>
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
              className="transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </button>
        </div>
      </main>
    );
  } else if (!state.analysis!.isProjectRequest) {
    mainContent = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface-muted/45 px-4 sm:px-6">
          {mobileMenuButton}
          {projectTitleInput}
        </div>
        <NonProjectState
          onBackToPaste={() => {
            dispatch({ type: 'RESET_TO_PASTE' });
          }}
          onSelectSample={(sampleId) => handleSelectSample(sampleId)}
        />
      </div>
    );
  } else {
    mainContent = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {analyzeError && (
          <div className="w-full px-4 pt-3 sm:px-6">{errorBannerNode}</div>
        )}
        <WorkspaceShell
          rawText={state.rawText}
          analysis={state.analysis!}
          verificationMeta={state.verificationMeta!}
          source={state.source}
          phaseBStatus={state.phaseBStatus}
          piiEntries={state.piiEntries}
          showMasked={state.showMasked}
          onToggleShowMasked={(showMasked) =>
            dispatch({ type: 'SET_SHOW_MASKED', payload: { showMasked } })
          }
          projectTypeOverride={state.projectTypeOverride}
          onProjectTypeChange={(projectType) =>
            dispatch({ type: 'SET_PROJECT_TYPE', payload: { projectType } })
          }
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
          onResolveQuestion={(questionId, optionId) =>
            dispatch({
              type: 'RESOLVE_QUESTION',
              payload: { questionId, optionId },
            })
          }
          onRetryQuestions={() => {
            void handleRetryQuestions();
          }}
          isRetryingQuestions={isRetryingQuestions}
          retryError={retryError}
          onOpenExport={openExport}
          leadingSlot={
            <div className="flex min-w-0 items-center gap-2">
              {mobileMenuButton}
              {projectTitleInput}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh w-full flex-1 lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      {sidebarElement}
      {mainContent}
    </div>
  );
}
