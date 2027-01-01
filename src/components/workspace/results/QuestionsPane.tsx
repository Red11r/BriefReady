'use client';

import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowElbowDownLeft,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  Check,
  Copy,
  EnvelopeSimple,
  FileText,
  PaperPlaneRight,
  WarningCircle,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { OverlayScrollArea } from '@/components/ui/OverlayScrollArea';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { useDialogLightDismiss } from '@/components/ui/useDialogLightDismiss';
import { MAX_BRIEF_CHARS, QUESTION_KIND_TAGS } from '@/lib/constants';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  CopiedQuestionsSnapshot,
  PhaseBStatus,
  ProjectType,
  WorkspaceLoopStatus,
} from '@/lib/contracts';
import {
  buildCopiedQuestionsSnapshot,
  formatBriefSummary,
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import type { PiiEntry } from '@/lib/pii';
import { isQuestionResolved, type ReadinessBreakdown } from '@/lib/readiness';

const KBD_BASE_CLASS =
  'inline-flex h-[19px] shrink-0 items-center justify-center rounded-[5px] border border-line bg-surface-muted font-sans text-[10.5px] font-medium leading-none tracking-[-0.01em] text-ink-muted shadow-[0_1px_0_var(--color-line)]';
const KBD_ICON_CLASS = `${KBD_BASE_CLASS} w-[19px]`;
const KBD_TEXT_CLASS = `${KBD_BASE_CLASS} min-w-[19px] px-1.5`;

function getQuestionTag(question: ClarifyingQuestion): string {
  if (question.tag && question.tag.trim().length > 0) {
    return question.tag.trim();
  }
  if (question.kind) {
    return QUESTION_KIND_TAGS[question.kind];
  }
  return 'Detail';
}

export interface QuestionJumpTarget {
  questionId: string;
  nonce: number;
}

export interface QuestionsPaneProps {
  analysis: BriefAnalysis;
  readiness: ReadinessBreakdown;
  projectTitle: string;
  projectType: ProjectType | null;
  piiEntries: readonly PiiEntry[];
  loopStatus: WorkspaceLoopStatus;
  phaseBStatus: PhaseBStatus | null;
  readyNote: string | null;
  questionsError: string | null;
  composerText: string;
  stagedSelections: Readonly<Record<string, string>>;
  isUpdating: boolean;
  updateError: { message: string; retryable: boolean } | null;
  lastUpdateSummary: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onComposerTextChange: (text: string) => void;
  onToggleOption: (questionId: string, optionId: string) => void;
  onRemoveStagedOption: (questionId: string) => void;
  onSubmitUpdate: () => void;
  onApplyStagedOnly: () => void;
  onRetryQuestions: () => void;
  onDismissUpdateError: () => void;
  onDismissQuestion: (questionId: string) => void;
  onReopenQuestion: (questionId: string) => void;
  onResolvePendingConflict: (
    conflictId: string,
    decision: 'keep_current' | 'use_new',
  ) => void;
  onCaptureCopiedSnapshot: (snapshot: CopiedQuestionsSnapshot) => void;
  onUndo: () => void;
  onRedo: () => void;
  onJumpToSpan: (spanId: string) => void;
  questionJumpTarget?: QuestionJumpTarget | null;
}

export function QuestionsPane({
  analysis,
  readiness,
  projectTitle,
  projectType,
  piiEntries,
  loopStatus,
  phaseBStatus,
  readyNote,
  questionsError,
  composerText,
  stagedSelections,
  isUpdating,
  updateError,
  lastUpdateSummary,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  onComposerTextChange,
  onToggleOption,
  onRemoveStagedOption,
  onSubmitUpdate,
  onApplyStagedOnly,
  onRetryQuestions,
  onDismissUpdateError,
  onDismissQuestion,
  onReopenQuestion,
  onResolvePendingConflict,
  onCaptureCopiedSnapshot,
  onUndo,
  onRedo,
  onJumpToSpan,
  questionJumpTarget = null,
}: QuestionsPaneProps) {
  const [answeredOpen, setAnsweredOpen] = useState(false);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const [editingAnsweredId, setEditingAnsweredId] = useState<string | null>(null);
  const [highlightedQId, setHighlightedQId] = useState<string | null>(null);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const copyMenuRef = useRef<HTMLDivElement | null>(null);
  const copyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const copyOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const expandedDialogRef = useRef<HTMLDialogElement | null>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expandedTitleId = useId();
  const safeCopyId = expandedTitleId.replace(/:/g, '');
  const copyPopoverId = `copy-menu-${safeCopyId}`;
  const copyAnchorName = `--copy-anchor-${safeCopyId}`;

  const closeExpandedComposer = useCallback(() => {
    setComposerExpanded(false);
  }, []);

  useDialogLightDismiss(
    expandedDialogRef,
    composerExpanded,
    closeExpandedComposer,
  );

  const copyFeedback = useCopyFeedback();

  const hideCopyMenu = useCallback(() => {
    const el = copyMenuRef.current;
    if (el && el.matches(':popover-open')) {
      el.hidePopover();
    }
  }, []);

  useEffect(() => {
    const el = copyMenuRef.current;
    if (!el) return;

    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === 'open';
      setCopyMenuOpen(nextOpen);
      if (nextOpen) {
        window.requestAnimationFrame(() => {
          const firstEnabled = copyOptionRefs.current.find(
            (btn) => btn && !btn.disabled,
          );
          firstEnabled?.focus();
        });
      }
    };

    el.addEventListener('toggle', handleToggle);
    return () => {
      el.removeEventListener('toggle', handleToggle);
    };
  }, []);

  // Fallback fixed placement for browsers without CSS anchor positioning.
  useEffect(() => {
    if (!copyMenuOpen) return;
    if (CSS.supports('position-area', 'block-end')) return;
    const trigger = copyTriggerRef.current;
    const popover = copyMenuRef.current;
    if (!trigger || !popover) return;
    const rect = trigger.getBoundingClientRect();
    popover.style.left = 'auto';
    popover.style.right = `${window.innerWidth - rect.right}px`;
    popover.style.bottom = 'auto';
    popover.style.top = `${rect.bottom + 8}px`;
  }, [copyMenuOpen]);

  const pendingConflicts = analysis.pendingConflicts ?? [];

  const openQuestions = useMemo(
    () =>
      analysis.questions
        .filter((q) => !q.dismissed && !isQuestionResolved(q))
        .sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  const answeredQuestions = useMemo(
    () =>
      analysis.questions
        .filter((q) => !q.dismissed && isQuestionResolved(q))
        .sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  const skippedQuestions = useMemo(
    () =>
      analysis.questions
        .filter((q) => Boolean(q.dismissed))
        .sort((a, b) => a.rank - b.rank),
    [analysis.questions],
  );

  // Sequential visible numbering (Q1, Q2, …) so skipping Q1 never leaves Q2+ orphans.
  const displayNumberById = useMemo(() => {
    const map = new Map<string, number>();
    openQuestions.forEach((q, idx) => {
      map.set(q.id, idx + 1);
    });
    return map;
  }, [openQuestions]);

  const stagedChips = useMemo(() => {
    const chips: Array<{
      questionId: string;
      rank: number;
      optionId: string;
      label: string;
      optionText: string;
      isReplacement: boolean;
    }> = [];
    for (const [questionId, optionId] of Object.entries(stagedSelections)) {
      const q = analysis.questions.find(
        (item) => !item.dismissed && item.id === questionId,
      );
      if (!q) continue;
      const opt = q.options.find((o) => o.id === optionId);
      if (!opt) continue;
      const isReplacement = isQuestionResolved(q);
      chips.push({
        questionId,
        rank: displayNumberById.get(q.id) ?? q.rank,
        optionId,
        label: opt.label,
        optionText: opt.text,
        isReplacement,
      });
    }
    return chips.sort((a, b) => a.rank - b.rank);
  }, [analysis.questions, displayNumberById, stagedSelections]);

  const stagedCount = stagedChips.length;
  const hasComposerText = composerText.trim().length > 0;
  const isOverCap = composerText.length > MAX_BRIEF_CHARS;
  const canSubmit = (hasComposerText || stagedCount > 0) && !isUpdating && !isOverCap;

  useEffect(() => {
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } })
        .userAgentData?.platform ??
      navigator.platform ??
      '';
    setIsMac(/mac|iphone|ipad|ipod/i.test(platform));
  }, []);

  useEffect(() => {
    const dialog = expandedDialogRef.current;
    if (!dialog) return;
    if (composerExpanded) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        const textarea = expandedTextareaRef.current;
        if (!textarea) return;
        textarea.focus();
        const len = textarea.value.length;
        textarea.setSelectionRange(len, len);
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [composerExpanded]);

  useEffect(
    () => () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    },
    [],
  );

  const scrollToQuestionCard = useCallback(
    (questionId: string, options?: { expandEdit?: boolean }) => {
      const isAnswered = answeredQuestions.some((q) => q.id === questionId);
      const isSkipped = skippedQuestions.some((q) => q.id === questionId);
      let openingAccordion = false;
      if (isAnswered) {
        if (!answeredOpen) {
          setAnsweredOpen(true);
          openingAccordion = true;
        }
        if (options?.expandEdit) {
          setEditingAnsweredId(questionId);
        }
      } else if (isSkipped && !skippedOpen) {
        setSkippedOpen(true);
        openingAccordion = true;
      }

      setHighlightedQId(questionId);

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const doScroll = () => {
        const root = scrollAreaRef.current;
        if (!root) return;
        const el = root.querySelector<HTMLElement>(
          `[data-question-id="${CSS.escape(questionId)}"]`,
        );
        if (!el) return;
        el.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'center',
        });
      };

      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      if (openingAccordion && !prefersReduced) {
        scrollTimerRef.current = setTimeout(doScroll, 220);
      } else {
        requestAnimationFrame(doScroll);
      }

      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => {
        setHighlightedQId((curr) => (curr === questionId ? null : curr));
      }, 2200);
    },
    [answeredOpen, answeredQuestions, skippedOpen, skippedQuestions],
  );

  useEffect(() => {
    if (!questionJumpTarget) return;
    scrollToQuestionCard(questionJumpTarget.questionId);
    // Intentionally trigger only when a new jump target arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionJumpTarget]);

  const prevLoopStatusRef = useRef<WorkspaceLoopStatus>(loopStatus);
  useEffect(() => {
    const prev = prevLoopStatusRef.current;
    prevLoopStatusRef.current = loopStatus;
    if (loopStatus === 'generating_questions' && prev !== 'generating_questions') {
      const root = scrollAreaRef.current;
      if (!root || root.scrollTop <= 0) return;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      root.scrollTo({
        top: 0,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  }, [loopStatus]);

  async function handleCopyWa() {
    hideCopyMenu();
    copyTriggerRef.current?.focus();
    const snapshot = buildCopiedQuestionsSnapshot(analysis.questions);
    const text = formatWhatsAppFollowUp(analysis.questions, {
      projectTitle,
      projectType,
      piiEntries,
    });
    const ok = await copyFeedback.copy(text, true);
    if (ok) {
      onCaptureCopiedSnapshot(snapshot);
    }
  }

  async function handleCopyEmail() {
    hideCopyMenu();
    copyTriggerRef.current?.focus();
    const snapshot = buildCopiedQuestionsSnapshot(analysis.questions);
    const text = formatEmailFollowUp(analysis.questions, {
      projectTitle,
      projectType,
      piiEntries,
    });
    const ok = await copyFeedback.copy(text, true);
    if (ok) {
      onCaptureCopiedSnapshot(snapshot);
    }
  }

  function handleCopyMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      hideCopyMenu();
      copyTriggerRef.current?.focus();
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) return;
    if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const activeIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const nextIndex =
      event.key === 'ArrowDown'
        ? (activeIndex + 1) % items.length
        : (activeIndex - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  }

  async function handleCopySummary() {
    hideCopyMenu();
    copyTriggerRef.current?.focus();
    const text = formatBriefSummary(analysis, readiness, {
      projectTitle,
      projectType,
      piiEntries,
    });
    await copyFeedback.copy(text, true);
  }

  function handleComposerKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>,
    fromExpanded = false,
  ) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (canSubmit) {
        event.preventDefault();
        if (fromExpanded) {
          setComposerExpanded(false);
        }
        onSubmitUpdate();
      }
    }
  }

  function handleSubmitFromExpanded() {
    if (!canSubmit) return;
    setComposerExpanded(false);
    onSubmitUpdate();
  }

  const modKeyLabel = isMac ? '⌘' : 'Ctrl';
  const composerPlaceholder =
    stagedCount > 0
      ? 'Optional client note or follow-up…'
      : 'Paste client reply (e.g. "1B, 2A" or WhatsApp text)…';

  const composerHint = isOverCap ? (
    <span className="flex h-[19px] min-w-0 items-center text-[11px] font-medium leading-none text-badge-clash-fg tabular-nums">
      {composerText.length.toLocaleString('en-US')} /{' '}
      {MAX_BRIEF_CHARS.toLocaleString('en-US')}
    </span>
  ) : (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-none text-ink-subtle"
      title={`Enter for newline, ${modKeyLabel}+Enter to update`}
    >
      <span className="inline-flex items-center gap-1.5">
        <kbd className={KBD_ICON_CLASS}>
          <ArrowElbowDownLeft
            size={11}
            weight="bold"
            aria-hidden="true"
            className="shrink-0"
          />
          <span className="sr-only">Enter</span>
        </kbd>
        <span>newline</span>
      </span>
      <span aria-hidden="true" className="select-none text-ink-subtle/60">
        ·
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1">
          <kbd className={KBD_TEXT_CLASS}>{modKeyLabel}</kbd>
          <kbd className={KBD_ICON_CLASS}>
            <ArrowElbowDownLeft
              size={11}
              weight="bold"
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="sr-only">Enter</span>
          </kbd>
        </span>
        <span>update</span>
      </span>
    </div>
  );

  const activeChecklistCount = analysis.checklist.filter((c) => !c.excluded).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-void lg:overflow-hidden">
      {/* Top mini-bar */}
      <div
        data-pet-perch="pane-ribbon"
        className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line bg-void/95 pl-3 pr-2"
      >
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="truncate font-display text-[17px] font-medium leading-none tracking-[-0.015em] text-ink">
            <span className="text-trim">Questions</span>
          </h2>
          <span className="font-mono text-[12px] font-medium leading-none text-ink-subtle tabular-nums">
            {openQuestions.length}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            ref={copyTriggerRef}
            type="button"
            popoverTarget={copyPopoverId}
            aria-haspopup="menu"
            aria-expanded={copyMenuOpen}
            aria-controls={copyPopoverId}
            title="Copy options"
            style={{ anchorName: copyAnchorName } as React.CSSProperties}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium leading-none text-ink transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              copyMenuOpen
                ? 'border-ink bg-surface-elevated'
                : 'border-line-strong bg-surface hover:border-ink'
            }`}
          >
            {copyFeedback.copied ? (
              <Check size={12} weight="bold" className="shrink-0 text-badge-verified-fg" aria-hidden="true" />
            ) : (
              <Copy size={12} weight="bold" className="shrink-0" aria-hidden="true" />
            )}
            <span className="text-trim">{copyFeedback.copied ? 'Copied' : 'Copy'}</span>
            <CaretDown
              size={10}
              weight="bold"
              aria-hidden="true"
              className={`shrink-0 text-ink-subtle transition-[rotate,color] duration-200 ease-[var(--ease-out)] ${
                copyMenuOpen ? 'rotate-180 text-ink-muted' : ''
              }`}
            />
          </button>

          <div
            ref={copyMenuRef}
            id={copyPopoverId}
            popover="auto"
            role="menu"
            aria-label="Copy options"
            onKeyDown={handleCopyMenuKeyDown}
            style={{ positionAnchor: copyAnchorName } as React.CSSProperties}
            className="type-menu-popover type-menu-popover-end min-w-[9.5rem] rounded-xl border border-line bg-surface-elevated p-1 text-ink shadow-xl"
          >
            <button
              ref={(node) => {
                copyOptionRefs.current[0] = node;
              }}
              type="button"
              role="menuitem"
              disabled={openQuestions.length === 0}
              onClick={() => void handleCopyWa()}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-normal text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted"
            >
              <WhatsappLogo size={14} aria-hidden="true" className="shrink-0 text-ink-subtle" />
              <span className="whitespace-nowrap">WhatsApp</span>
            </button>
            <button
              ref={(node) => {
                copyOptionRefs.current[1] = node;
              }}
              type="button"
              role="menuitem"
              disabled={openQuestions.length === 0}
              onClick={() => void handleCopyEmail()}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-normal text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted"
            >
              <EnvelopeSimple size={14} aria-hidden="true" className="shrink-0 text-ink-subtle" />
              <span className="whitespace-nowrap">Email</span>
            </button>
            <div className="my-1 border-t border-line" role="separator" />
            <button
              ref={(node) => {
                copyOptionRefs.current[2] = node;
              }}
              type="button"
              role="menuitem"
              onClick={() => void handleCopySummary()}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-normal text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              <FileText size={14} aria-hidden="true" className="shrink-0 text-ink-subtle" />
              <span className="whitespace-nowrap">Summary</span>
            </button>
          </div>

          <div
            className="flex shrink-0 items-center gap-1"
            role="group"
            aria-label="Undo and redo"
          >
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label={canUndo && undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
              title={canUndo && undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted/60 disabled:text-ink-subtle disabled:opacity-45 disabled:hover:border-line"
            >
              <ArrowCounterClockwise size={13} weight="bold" className="shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label={canRedo && redoLabel ? `Redo: ${redoLabel}` : 'Redo'}
              title={canRedo && redoLabel ? `Redo: ${redoLabel}` : 'Redo'}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted/60 disabled:text-ink-subtle disabled:opacity-45 disabled:hover:border-line"
            >
              <ArrowClockwise size={13} weight="bold" className="shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable middle section */}
      <OverlayScrollArea
        scrollRef={scrollAreaRef}
        className="bg-surface-muted/35"
        scrollClassName="p-2.5"
        contentClassName="space-y-3"
      >
        {/* Inline next-step loader at top so it's always visible while open questions exist */}
        {loopStatus === 'generating_questions' ? (
          <div
            role="status"
            aria-live="polite"
            className="min-h-[6.5rem] rounded-xl border border-line bg-surface-muted/45 p-3.5"
          >
            <p className="text-[12px] font-medium text-ink-muted">
              Checking updated brief for follow-up questions…
            </p>
            <div className="mt-3 space-y-2">
              <div className="loader-shimmer h-3.5 w-3/4 rounded-full bg-surface-elevated" />
              <div className="loader-shimmer h-8 w-full rounded-lg bg-surface-elevated" />
            </div>
          </div>
        ) : null}

        {/* Pending conflicts (user_override / staged chip protection) */}
        {pendingConflicts.length > 0 ? (
          <section aria-label="Pending conflicts" className="space-y-2.5">
            {pendingConflicts.map((pc) => (
              <div
                key={pc.id}
                className="rounded-xl border border-badge-unverified-border bg-badge-unverified-bg p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold leading-none text-badge-unverified-fg">
                    <WarningCircle size={14} weight="bold" aria-hidden="true" className="shrink-0" />
                    <span className="text-trim">Conflict · {pc.label}</span>
                  </div>
                  {pc.incomingSpanId ? (
                    <button
                      type="button"
                      onClick={() => onJumpToSpan(pc.incomingSpanId!)}
                      className="inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium leading-none text-badge-unverified-fg underline decoration-badge-unverified-border underline-offset-2 hover:bg-void/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      <span className="text-trim">View quote</span>
                    </button>
                  ) : null}
                </div>

                {pc.reason ? (
                  <p className="mt-2 text-[12px] leading-snug text-ink-muted">
                    {pc.reason}
                  </p>
                ) : null}

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-void/55 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-ink-subtle">
                      Current
                    </p>
                    <p className="mt-1 text-[12.5px] leading-snug text-ink">{pc.currentValue}</p>
                  </div>
                  <div className="rounded-lg border border-badge-unverified-border/70 bg-void/55 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-badge-unverified-fg">
                      Incoming
                    </p>
                    <p className="mt-1 text-[12.5px] leading-snug text-ink">{pc.incomingValue}</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onResolvePendingConflict(pc.id, 'keep_current')}
                    className="box-border inline-flex h-8 items-center justify-center rounded-full border border-line-strong bg-surface px-4 text-[13px] font-medium leading-none text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    <span className="text-trim">Keep current</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolvePendingConflict(pc.id, 'use_new')}
                    className="box-border inline-flex h-8 items-center justify-center rounded-full border border-transparent bg-accent px-4 text-[13px] font-medium leading-none text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    <span className="text-trim">Use new</span>
                  </button>
                </div>
              </div>
            ))}
          </section>
        ) : null}

        {/* Open questions — strictly NO whyItMatters and NO option.impact subtitles */}
        {openQuestions.length > 0 ? (
          <section aria-label="Open questions" className="space-y-3">
            {openQuestions.map((question, openIdx) => {
              const displayNum = openIdx + 1;
              const selectedOptId = stagedSelections[question.id] ?? null;
              const tag = getQuestionTag(question);
              const isFlashed = highlightedQId === question.id;

              return (
                <article
                  key={question.id}
                  data-question-id={question.id}
                  className={`rounded-xl border bg-surface/80 p-3.5 transition-[border-color,background-color,box-shadow] duration-200 ${
                    isFlashed
                      ? 'border-line-strong bg-surface ring-1 ring-ink/15'
                      : selectedOptId
                        ? 'border-line-strong'
                        : 'border-line'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex h-5 items-center font-mono text-[11px] font-semibold leading-none text-ink-muted tabular-nums">
                        <span className="text-trim">Q{displayNum}</span>
                      </span>
                      <span
                        className={`inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[10.5px] font-medium leading-none ${
                          question.kind === 'clash'
                            ? 'border-badge-clash-border bg-badge-clash-bg text-badge-clash-fg'
                            : question.kind === 'currency' ||
                                question.kind === 'ambiguous'
                              ? 'border-badge-unverified-border bg-badge-unverified-bg text-badge-unverified-fg'
                              : 'border-line bg-surface-muted text-ink-muted'
                        }`}
                      >
                        <span className="text-trim">{tag}</span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDismissQuestion(question.id)}
                      aria-label={`Skip question ${displayNum}`}
                      title="Skip this question (moves to Skipped below)"
                      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] leading-none text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      <span className="text-trim">Skip</span>
                      <X size={11} weight="bold" aria-hidden="true" className="shrink-0" />
                    </button>
                  </div>

                  <p className="mt-2.5 text-[13px] font-medium leading-snug text-ink">
                    {question.prompt}
                  </p>

                  {question.prismNote ? (
                    <p className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-badge-unverified-border/60 bg-badge-unverified-bg/60 px-2.5 py-2 text-[11px] leading-snug text-badge-unverified-fg">
                      <WarningCircle
                        size={12}
                        weight="bold"
                        aria-hidden="true"
                        className="mt-0.5 shrink-0"
                      />
                      <span>{question.prismNote}</span>
                    </p>
                  ) : null}

                  <div className="mt-3 space-y-1.5">
                    {question.options.map((opt) => {
                      const isSelected = selectedOptId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onToggleOption(question.id, opt.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                            isSelected
                              ? 'border-line-strong bg-ink/[0.045] text-ink'
                              : 'border-line bg-void/50 text-ink/90 hover:border-line-strong hover:bg-surface'
                          }`}
                        >
                          <span
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold leading-none ${
                              isSelected
                                ? 'border-accent/85 bg-accent/85 text-accent-fg'
                                : 'border-line-strong bg-surface-muted text-ink-muted'
                            }`}
                          >
                            {isSelected ? (
                              <Check size={12} weight="bold" aria-hidden="true" />
                            ) : (
                              <span className="text-trim">{opt.label}</span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1 text-[12.5px] leading-snug">
                            {opt.text}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}

        {/* Phase B error + retry (also catches initial /api/analyze Phase B failure!) */}
        {loopStatus === 'error' ||
        questionsError ||
        (phaseBStatus === 'failed' &&
          openQuestions.length === 0 &&
          loopStatus !== 'generating_questions') ? (
          <div
            role="alert"
            className="rounded-xl border border-badge-unverified-border bg-badge-unverified-bg px-3.5 py-3 text-badge-unverified-fg"
          >
            <div className="flex items-start gap-2">
              <WarningCircle
                size={15}
                weight="bold"
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-ink">
                  {questionsError ??
                    (phaseBStatus === 'failed'
                      ? 'Initial question generation failed. Your extracted brief is saved — retry to generate follow-up questions.'
                      : 'Follow-up question check failed. Your brief updates are saved.')}
                </p>
                <button
                  type="button"
                  onClick={onRetryQuestions}
                  className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11px] font-medium text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <ArrowCounterClockwise
                    size={12}
                    weight="bold"
                    aria-hidden="true"
                  />
                  <span>Retry questions</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Quiet empty state when no open questions remain (no loud green card — Readiness % already lives in Brief) */}
        {openQuestions.length === 0 &&
        pendingConflicts.length === 0 &&
        phaseBStatus !== 'failed' &&
        !questionsError &&
        loopStatus !== 'generating_questions' &&
        loopStatus !== 'error' ? (
          <div className="rounded-xl border border-line bg-surface-muted/40 px-4 py-4 text-center">
            <p className="text-[12.5px] font-medium text-ink-muted">
              No open clarifying questions
            </p>
            <p className="mt-1 text-[11.5px] text-ink-subtle">
              {readyNote
                ? readyNote
                : loopStatus === 'ready'
                  ? 'Paste a client follow-up below anytime to update scope.'
                  : 'Paste a client follow-up below or re-check if you edited the brief.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onRetryQuestions}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11px] font-medium leading-none text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="text-trim">Check for follow-up questions</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Separate collapsed-by-default Answered questions (N) accordion */}
        {answeredQuestions.length > 0 ? (
          <section
            aria-label="Answered questions"
            className="overflow-hidden rounded-xl border border-line bg-surface-muted/35"
          >
            <button
              type="button"
              aria-expanded={answeredOpen}
              onClick={() => setAnsweredOpen((prev) => !prev)}
              className="flex h-9 w-full items-center justify-between gap-2 px-3 text-left text-[12px] font-medium leading-none text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              <span className="tabular-nums">
                Answered questions ({answeredQuestions.length})
              </span>
              <CaretDown
                size={14}
                weight="bold"
                aria-hidden="true"
                className={`shrink-0 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                  answeredOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                answeredOpen
                  ? 'grid-rows-[1fr] opacity-100'
                  : 'grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="overflow-hidden">
                <ul className="divide-y divide-line border-t border-line">
                  {answeredQuestions.map((q) => {
                    const committedAnswer =
                      q.resolvedValue ?? q.clientResponse ?? 'Answered';
                    const originVariant =
                      q.answerOrigin === 'quote' ? 'quote' : 'user_override';
                    const latestSpanId =
                      q.answerSpanIds && q.answerSpanIds.length > 0
                        ? q.answerSpanIds[q.answerSpanIds.length - 1]
                        : null;
                    const isEditing = editingAnsweredId === q.id;
                    const isDimmed =
                      editingAnsweredId !== null && !isEditing;
                    const stagedOptId = stagedSelections[q.id] ?? null;
                    const isFlashed = highlightedQId === q.id;

                    return (
                      <li
                        key={q.id}
                        data-question-id={q.id}
                        className={`px-3 py-3 transition-[background-color,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                          isEditing
                            ? 'bg-surface'
                            : isDimmed
                              ? 'opacity-60 hover:opacity-85'
                              : ''
                        } ${isFlashed ? 'bg-surface-elevated' : ''}`}
                      >
                        <p className="text-[12px] text-ink-muted">{q.prompt}</p>
                        <p className="mt-1 text-[12.5px] font-medium text-ink">
                          {committedAnswer}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge variant={originVariant} />
                            {latestSpanId ? (
                              <button
                                type="button"
                                onClick={() => onJumpToSpan(latestSpanId)}
                                className="inline-flex h-6 items-center rounded-full px-2 text-[10.5px] leading-none text-ink-subtle hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                              >
                                <span className="text-trim">View source</span>
                              </button>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                if (stagedOptId) {
                                  onRemoveStagedOption(q.id);
                                }
                                setEditingAnsweredId(null);
                              } else {
                                setEditingAnsweredId(q.id);
                              }
                            }}
                            className="inline-flex h-6 items-center rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium leading-none text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                          >
                            <span className="text-trim">
                              {isEditing ? 'Cancel' : 'Change'}
                            </span>
                          </button>
                        </div>

                        <div
                          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                            isEditing
                              ? 'grid-rows-[1fr] opacity-100'
                              : 'grid-rows-[0fr] opacity-0'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                              {!q.options.some(
                                (o) => (o.effects?.length ?? 0) > 0,
                              ) ? (
                                <p className="rounded-lg border border-line bg-surface-muted/50 px-2.5 py-2 text-[11px] leading-snug text-ink-muted">
                                  These options don&apos;t set a specific value — edit the field directly in Brief or paste a figure below.
                                </p>
                              ) : null}
                              {q.options.map((opt) => {
                                const isCurrent = q.selectedOptionId === opt.id;
                                const isStagedReplacement = stagedOptId === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    tabIndex={isEditing ? 0 : -1}
                                    aria-pressed={isStagedReplacement || (isCurrent && !stagedOptId)}
                                    onClick={() => {
                                      if (isCurrent) {
                                        if (stagedOptId) onRemoveStagedOption(q.id);
                                      } else {
                                        onToggleOption(q.id, opt.id);
                                      }
                                    }}
                                    className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                                      isStagedReplacement
                                        ? 'border-line-strong bg-ink/[0.045] text-ink'
                                        : isCurrent
                                          ? 'border-line-strong bg-surface-muted/55 text-ink'
                                          : 'border-line bg-surface-muted/25 text-ink/90 hover:border-line-strong hover:bg-surface-muted/60'
                                    }`}
                                  >
                                    <span
                                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold leading-none ${
                                        isStagedReplacement
                                          ? 'border-accent/85 bg-accent/85 text-accent-fg'
                                          : 'border-line-strong bg-surface text-ink-muted'
                                      }`}
                                    >
                                      {isStagedReplacement ? (
                                        <Check size={12} weight="bold" aria-hidden="true" />
                                      ) : (
                                        <span className="text-trim">{opt.label}</span>
                                      )}
                                    </span>
                                    <span className="min-w-0 flex-1 text-[12px] leading-snug">
                                      {opt.text}
                                    </span>
                                    {isCurrent ? (
                                      <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-line bg-surface px-2 text-[10px] font-medium leading-none text-ink-muted">
                                        <span className="text-trim">Current</span>
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <span className="text-[10.5px] text-ink-subtle">
                                  {stagedOptId
                                    ? 'Replacement staged — click Update brief to apply.'
                                    : 'Pick another option or cancel to keep current.'}
                                </span>
                                <button
                                  type="button"
                                  tabIndex={isEditing ? 0 : -1}
                                  onClick={() => {
                                    if (stagedOptId) onRemoveStagedOption(q.id);
                                    setEditingAnsweredId(null);
                                    onReopenQuestion(q.id);
                                  }}
                                  className="shrink-0 text-[10.5px] font-medium text-ink-subtle underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                >
                                  Clear answer
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </section>
        ) : null}

        {/* Separate collapsed-by-default Skipped questions (N) accordion */}
        {skippedQuestions.length > 0 ? (
          <section
            aria-label="Skipped questions"
            className="overflow-hidden rounded-xl border border-line bg-surface-muted/25"
          >
            <button
              type="button"
              aria-expanded={skippedOpen}
              onClick={() => setSkippedOpen((prev) => !prev)}
              className="flex h-9 w-full items-center justify-between gap-2 px-3 text-left text-[12px] font-medium leading-none text-ink-subtle transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              <span className="tabular-nums">
                Skipped questions ({skippedQuestions.length})
              </span>
              <CaretDown
                size={14}
                weight="bold"
                aria-hidden="true"
                className={`shrink-0 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                  skippedOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                skippedOpen
                  ? 'grid-rows-[1fr] opacity-100'
                  : 'grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="overflow-hidden">
                <ul className="divide-y divide-line border-t border-line">
                  {skippedQuestions.map((q) => (
                    <li
                      key={q.id}
                      className="flex items-start justify-between gap-3 px-3 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex h-5 items-center rounded-full border border-line bg-surface px-2 text-[10px] font-medium leading-none text-ink-subtle">
                          <span className="text-trim">{getQuestionTag(q)}</span>
                        </span>
                        <p className="mt-1.5 text-[12px] leading-snug text-ink-muted">
                          {q.prompt}
                        </p>
                      </div>
                      <button
                        type="button"
                        tabIndex={skippedOpen ? 0 : -1}
                        onClick={() => onReopenQuestion(q.id)}
                        className="inline-flex h-6 shrink-0 items-center rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium leading-none text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      >
                        <span className="text-trim">Restore</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        ) : null}
      </OverlayScrollArea>

      {/* Unified sticky composer (always rendered even at 0 questions) */}
      <div className="shrink-0 border-t border-line bg-surface-muted/50 p-2.5">
        {updateError ? (
          <div
            role="alert"
            className="mb-2.5 rounded-xl border border-badge-clash-border bg-badge-clash-bg p-2.5 text-badge-clash-fg"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11.5px] leading-snug text-ink">
                {updateError.message}
              </p>
              <button
                type="button"
                onClick={onDismissUpdateError}
                aria-label="Dismiss update error"
                className="shrink-0 rounded-full p-0.5 hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <X size={12} weight="bold" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {updateError.retryable ? (
                <button
                  type="button"
                  onClick={onSubmitUpdate}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-accent px-3 text-[11px] font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <ArrowCounterClockwise size={11} weight="bold" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              ) : null}
              {stagedCount > 0 ? (
                <button
                  type="button"
                  onClick={onApplyStagedOnly}
                  className="inline-flex h-7 items-center rounded-full border border-line-strong bg-surface px-3 text-[11px] font-medium text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  Apply {stagedCount} selected{' '}
                  {stagedCount === 1 ? 'answer' : 'answers'} now
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mb-2 flex items-center justify-between gap-2">
          <p
            className={`min-w-0 truncate text-[11px] leading-normal ${
              lastUpdateSummary ? 'text-ink-muted' : 'text-ink-subtle'
            }`}
          >
            {lastUpdateSummary ?? 'No updates yet'}
          </p>
          <button
            type="button"
            onClick={() => setComposerExpanded(true)}
            disabled={isUpdating}
            title="Expand reply box"
            aria-label="Expand client reply box"
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-transparent px-2 text-[11px] font-medium leading-none text-ink-subtle transition-colors hover:border-line hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-40"
          >
            <ArrowsOutSimple
              size={12}
              weight="bold"
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="text-trim">Expand</span>
          </button>
        </div>

        <div
          data-pet-perch="rim-bottom"
          className="rounded-xl border border-line-strong bg-surface focus-within:border-ink"
        >
          {/* Atomic removable chips (concentric rounded-lg, no @ prefix) */}
          {stagedCount > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-b border-line p-2.5">
              {stagedChips.map((chip) => (
                <span
                  key={chip.questionId}
                  title={chip.optionText}
                  className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-lg border border-line-strong bg-surface-elevated px-2 text-[11.5px] font-medium leading-none text-ink tabular-nums"
                >
                  <button
                    type="button"
                    onClick={() =>
                      scrollToQuestionCard(chip.questionId, { expandEdit: true })
                    }
                    className="text-trim truncate hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    {`Q${chip.rank} · ${chip.label}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveStagedOption(chip.questionId)}
                    aria-label={`Remove answer Q${chip.rank} option ${chip.label}`}
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
                  >
                    <X size={11} weight="bold" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <label htmlFor="follow-up-composer" className="sr-only">
            Paste client follow-up message or extra context
          </label>
          <textarea
            id="follow-up-composer"
            rows={2}
            value={composerText}
            onChange={(e) => onComposerTextChange(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            disabled={isUpdating}
            placeholder={composerPlaceholder}
            className="block w-full resize-none border-0 bg-transparent px-2.5 pb-1.5 pt-2.5 text-[12.5px] leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none disabled:opacity-60"
          />

          <div className="flex items-end justify-between gap-2 px-2.5 pb-2.5 pt-1.5">
            {composerHint}

            <button
              type="button"
              data-pet-perch="cta"
              onClick={onSubmitUpdate}
              disabled={!canSubmit}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-3.5 text-[11.5px] font-semibold leading-none text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:bg-surface-elevated disabled:text-ink-subtle"
            >
              {isUpdating ? (
                <span
                  aria-hidden="true"
                  className="loader-ring inline-block h-3 w-3 shrink-0 rounded-full border-[1.5px] border-ink-subtle border-t-ink"
                />
              ) : (
                <PaperPlaneRight size={12} weight="fill" aria-hidden="true" className="shrink-0" />
              )}
              <span className="text-trim">
                {isUpdating
                  ? 'Updating…'
                  : stagedCount > 0
                    ? `Update brief (${stagedCount})`
                    : 'Update brief'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Expanded client reply composer dialog */}
      <dialog
        ref={expandedDialogRef}
        aria-labelledby={expandedTitleId}
        onClose={closeExpandedComposer}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="project-modal m-auto w-[min(42rem,calc(100vw-2rem))] rounded-2xl border border-line-strong bg-surface-elevated p-0 text-ink shadow-2xl"
      >
        <div className="flex max-h-[85dvh] flex-col overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <h2
                id={expandedTitleId}
                className="font-display text-[16px] font-medium leading-tight tracking-[-0.015em] text-ink"
              >
                Client reply
              </h2>
              <p
                className={`mt-0.5 truncate text-[11px] leading-normal ${
                  lastUpdateSummary ? 'text-ink-muted' : 'text-ink-subtle'
                }`}
              >
                {lastUpdateSummary ?? 'No updates yet'}
              </p>
            </div>
            <button
              type="button"
              onClick={closeExpandedComposer}
              aria-label="Collapse expanded reply box"
              title="Collapse (Esc)"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <ArrowsInSimple size={15} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {stagedCount > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-b border-line bg-surface-muted/40 px-4 py-3">
              {stagedChips.map((chip) => (
                <span
                  key={chip.questionId}
                  title={chip.optionText}
                  className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2 text-[11.5px] font-medium leading-none text-ink tabular-nums"
                >
                  <button
                    type="button"
                    onClick={() => {
                      closeExpandedComposer();
                      scrollToQuestionCard(chip.questionId, { expandEdit: true });
                    }}
                    className="text-trim truncate hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    {`Q${chip.rank} · ${chip.label}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveStagedOption(chip.questionId)}
                    aria-label={`Remove answer Q${chip.rank} option ${chip.label}`}
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
                  >
                    <X size={11} weight="bold" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col bg-surface">
            <label htmlFor="follow-up-composer-expanded" className="sr-only">
              Paste client follow-up message or extra context
            </label>
            <textarea
              ref={expandedTextareaRef}
              id="follow-up-composer-expanded"
              rows={10}
              value={composerText}
              onChange={(e) => onComposerTextChange(e.target.value)}
              onKeyDown={(e) => handleComposerKeyDown(e, true)}
              disabled={isUpdating}
              placeholder={composerPlaceholder}
              className="composer-expanded-textarea block w-full resize-none border-0 bg-transparent p-4 text-[13.5px] leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-elevated px-4 py-3">
            {composerHint}

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={closeExpandedComposer}
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface px-3.5 text-[11.5px] font-medium leading-none text-ink-muted transition-colors hover:border-ink hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="text-trim">Done</span>
              </button>
              <button
                type="button"
                onClick={handleSubmitFromExpanded}
                disabled={!canSubmit}
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[11.5px] font-semibold leading-none text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-subtle"
              >
                {isUpdating ? (
                  <span
                    aria-hidden="true"
                    className="loader-ring inline-block h-3 w-3 shrink-0 rounded-full border-[1.5px] border-ink-subtle border-t-ink"
                  />
                ) : (
                  <PaperPlaneRight size={12} weight="fill" aria-hidden="true" className="shrink-0" />
                )}
                <span className="text-trim">
                  {isUpdating
                    ? 'Updating…'
                    : stagedCount > 0
                      ? `Update brief (${stagedCount})`
                      : 'Update brief'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </div>
  );
}
