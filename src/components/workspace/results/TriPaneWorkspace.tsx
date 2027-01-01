'use client';

import {
  ArrowsOutSimple,
  CaretLeft,
  CaretRight,
} from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator';
import { BriefExportDrawer } from '@/components/workspace/results/BriefExportDrawer';
import { BriefPane } from '@/components/workspace/results/BriefPane';
import {
  QuestionsPane,
  type QuestionJumpTarget,
} from '@/components/workspace/results/QuestionsPane';
import {
  SourcePane,
  type SpanJumpTarget,
} from '@/components/workspace/results/SourcePane';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { computeReadiness, isQuestionResolved } from '@/lib/readiness';

type MobileTabId = 'source' | 'brief' | 'questions';
type PaneFractions = [number, number, number];
type PaneCollapsed = [boolean, boolean, boolean];

const DEFAULT_PANE_FRACTIONS: PaneFractions = [0.27, 0.37, 0.36];
const COLLAPSED_PANE_PX = 44;
const COLLAPSE_THRESHOLD_PX = 60;
const REEXPAND_HYSTERESIS_PX = 25;
const DRAG_OPEN_THRESHOLD_PX = 28;
const DRAG_OPEN_RECLOSE_THRESHOLD_PX = 10;
const MIN_SOURCE_PX = 180;
const MIN_BRIEF_PX = 220;
const MIN_BRIEF_FALLBACK_PX = 296;
const MIN_QUESTIONS_PX = 296;

function computeEffectiveMins(
  mins: [number, number, number],
  collapsed: PaneCollapsed,
  containerWidth: number,
): [number, number, number] {
  const expanded = [0, 1, 2].filter((i) => !collapsed[i]);
  const collapsedPx = (3 - expanded.length) * COLLAPSED_PANE_PX;
  const avail = Math.max(0, containerWidth - collapsedPx);
  const minSum = expanded.reduce((acc, i) => acc + mins[i], 0);
  if (minSum <= 0 || minSum <= avail) return mins;
  const scale = avail / minSum;
  return [mins[0] * scale, mins[1] * scale, mins[2] * scale];
}

function getExpandedWidths(
  fractions: PaneFractions,
  collapsed: PaneCollapsed,
  containerWidth: number,
): [number, number, number] {
  const expanded = [0, 1, 2].filter((i) => !collapsed[i]);
  const collapsedPx = (3 - expanded.length) * COLLAPSED_PANE_PX;
  const avail = Math.max(0, containerWidth - collapsedPx);
  const sum = expanded.reduce((acc, i) => acc + fractions[i], 0) || 1;
  return [
    collapsed[0] ? COLLAPSED_PANE_PX : (fractions[0] / sum) * avail,
    collapsed[1] ? COLLAPSED_PANE_PX : (fractions[1] / sum) * avail,
    collapsed[2] ? COLLAPSED_PANE_PX : (fractions[2] / sum) * avail,
  ];
}

function clampPaneFractions(
  fractions: PaneFractions,
  collapsed: PaneCollapsed,
  containerWidth: number,
  mins: [number, number, number],
): PaneFractions {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return fractions;
  }
  const expanded = [0, 1, 2].filter((i) => !collapsed[i]);
  if (expanded.length <= 1) return fractions;

  const effectiveMins = computeEffectiveMins(mins, collapsed, containerWidth);
  const px = getExpandedWidths(fractions, collapsed, containerWidth);

  let deficit = 0;
  for (const i of expanded) {
    if (px[i] < effectiveMins[i]) {
      deficit += effectiveMins[i] - px[i];
      px[i] = effectiveMins[i];
    }
  }
  if (deficit > 0) {
    for (const i of expanded) {
      if (deficit <= 0) break;
      const spare = Math.max(0, px[i] - effectiveMins[i]);
      const take = Math.min(spare, deficit);
      px[i] -= take;
      deficit -= take;
    }
  }

  const expandedSum = expanded.reduce((acc, i) => acc + px[i], 0);
  if (expandedSum <= 0) return DEFAULT_PANE_FRACTIONS;
  // Preserve stored shares of collapsed panes so reopening feels familiar.
  const keptShare = expanded.reduce((acc, i) => acc + fractions[i], 0) || 1;
  const next: PaneFractions = [...fractions];
  for (const i of expanded) {
    next[i] = (px[i] / expandedSum) * keptShare;
  }
  return next;
}

interface CollapsedRibbonProps {
  label: string;
  stat: string;
  warningDot?: boolean;
  icon: 'left' | 'right' | 'center';
  onExpand: () => void;
}

function CollapsedPaneRibbon({
  label,
  stat,
  warningDot = false,
  icon,
  onExpand,
}: CollapsedRibbonProps) {
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label={`Expand ${label} pane`}
      title={`Expand ${label}`}
      className="hidden h-full w-full flex-col items-center bg-surface-muted/45 text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink lg:flex"
    >
      <span className="flex h-11 w-full shrink-0 items-center justify-center border-b border-line">
        {icon === 'right' ? (
          <CaretRight size={13} weight="bold" aria-hidden="true" />
        ) : icon === 'left' ? (
          <CaretLeft size={13} weight="bold" aria-hidden="true" />
        ) : (
          <ArrowsOutSimple size={13} weight="bold" aria-hidden="true" />
        )}
      </span>
      <span className="flex flex-1 flex-col items-center gap-2 pt-3.5">
        <span className="flex items-center gap-1.5 [writing-mode:vertical-rl] rotate-180">
          <span className="font-display text-[15px] font-medium leading-none tracking-[-0.01em]">
            {label}
          </span>
          <span className="font-mono text-[11px] font-medium leading-none text-ink-subtle tabular-nums">
            {stat}
          </span>
          {warningDot ? (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-badge-unverified-fg"
            />
          ) : null}
        </span>
      </span>
    </button>
  );
}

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
    redoLastUpdate,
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
  const [questionJumpTarget, setQuestionJumpTarget] =
    useState<QuestionJumpTarget | null>(null);
  const [paneFractions, setPaneFractions] = useState<PaneFractions>(
    DEFAULT_PANE_FRACTIONS,
  );
  const [collapsed, setCollapsed] = useState<PaneCollapsed>([false, false, false]);
  const [draggingDivider, setDraggingDivider] = useState<0 | 1 | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    divider: 0 | 1;
    startX: number;
    startWidths: [number, number, number];
    startCollapsed: PaneCollapsed;
    liveCollapsed: PaneCollapsed;
    startFractions: PaneFractions;
    /** Tracks whether a pane opened from collapsed has been dragged past its full minimum yet. */
    clearedMin: [boolean, boolean, boolean];
    containerWidth: number;
    pointerId: number;
    target: HTMLDivElement;
  } | null>(null);

  const paneMins = useMemo<[number, number, number]>(
    () => [
      MIN_SOURCE_PX,
      state.source === 'fallback' ? MIN_BRIEF_FALLBACK_PX : MIN_BRIEF_PX,
      MIN_QUESTIONS_PX,
    ],
    [state.source],
  );

  const expandPane = useCallback((index: 0 | 1 | 2) => {
    setCollapsed((prev) => {
      if (!prev[index]) return prev;
      const next: PaneCollapsed = [...prev];
      next[index] = false;
      return next;
    });
  }, []);

  // Keep expanded panes above header-safe minimums on resize / fallback badge / expand.
  useEffect(() => {
    const el = gridRef.current;
    if (!el || isMobile) return;
    const enforce = () => {
      if (dragStateRef.current) return;
      const width = el.getBoundingClientRect().width;
      if (width <= 0) return;
      setPaneFractions((prev) => {
        const next = clampPaneFractions(prev, collapsed, width, paneMins);
        const unchanged =
          Math.abs(next[0] - prev[0]) < 0.0005 &&
          Math.abs(next[1] - prev[1]) < 0.0005 &&
          Math.abs(next[2] - prev[2]) < 0.0005;
        return unchanged ? prev : next;
      });
    };
    enforce();
    const ro = new ResizeObserver(enforce);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsed, isMobile, paneMins]);

  const handleDividerPointerDown = useCallback(
    (divider: 0 | 1, event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const el = gridRef.current;
      if (!el) return;
      const width = el.getBoundingClientRect().width;
      if (width <= 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        divider,
        startX: event.clientX,
        startWidths: getExpandedWidths(paneFractions, collapsed, width),
        startCollapsed: [...collapsed],
        liveCollapsed: [...collapsed],
        startFractions: [...paneFractions],
        clearedMin: [!collapsed[0], !collapsed[1], !collapsed[2]],
        containerWidth: width,
        pointerId: event.pointerId,
        target: event.currentTarget,
      };
      setDraggingDivider(divider);
    },
    [collapsed, paneFractions],
  );

  const releaseActiveDrag = useCallback(() => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (drag.target.hasPointerCapture(drag.pointerId)) {
      drag.target.releasePointerCapture(drag.pointerId);
    }
    dragStateRef.current = null;
    setDraggingDivider(null);
  }, []);

  const handleDividerPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const { divider, startWidths, startCollapsed, startFractions, containerWidth } = drag;
      const leftIdx = divider as 0 | 1;
      const rightIdx = (divider + 1) as 1 | 2;
      const otherIdx = (divider === 0 ? 2 : 0) as 0 | 2;

      const pair = startWidths[leftIdx] + startWidths[rightIdx];
      const pairCollapsed: PaneCollapsed = [false, false, false];
      pairCollapsed[otherIdx] = startCollapsed[otherIdx];
      const effMins = computeEffectiveMins(paneMins, pairCollapsed, containerWidth);

      const proposedLeft = startWidths[leftIdx] + dx;
      const proposedRight = pair - proposedLeft;

      // Remember if a pane opened from collapsed has been dragged past its full min.
      if (startCollapsed[leftIdx] && proposedLeft >= effMins[leftIdx]) {
        drag.clearedMin[leftIdx] = true;
      }
      if (startCollapsed[rightIdx] && proposedRight >= effMins[rightIdx]) {
        drag.clearedMin[rightIdx] = true;
      }

      const draggingLeftOpen = startCollapsed[leftIdx];
      const draggingRightOpen = startCollapsed[rightIdx];

      let leftCollapsed = drag.liveCollapsed[leftIdx];
      let rightCollapsed = drag.liveCollapsed[rightIdx];

      // Strict hysteresis invariants: openThreshold is ALWAYS > collapseThreshold
      // so the divider can never oscillate between collapsed and expanded.
      const leftCollapseThreshold = drag.clearedMin[leftIdx]
        ? effMins[leftIdx] - COLLAPSE_THRESHOLD_PX
        : COLLAPSED_PANE_PX + DRAG_OPEN_RECLOSE_THRESHOLD_PX;
      const leftOpenThreshold = drag.clearedMin[leftIdx]
        ? effMins[leftIdx] - REEXPAND_HYSTERESIS_PX
        : COLLAPSED_PANE_PX + DRAG_OPEN_THRESHOLD_PX;

      const rightCollapseThreshold = drag.clearedMin[rightIdx]
        ? effMins[rightIdx] - COLLAPSE_THRESHOLD_PX
        : COLLAPSED_PANE_PX + DRAG_OPEN_RECLOSE_THRESHOLD_PX;
      const rightOpenThreshold = drag.clearedMin[rightIdx]
        ? effMins[rightIdx] - REEXPAND_HYSTERESIS_PX
        : COLLAPSED_PANE_PX + DRAG_OPEN_THRESHOLD_PX;

      if (leftCollapsed) {
        if (proposedLeft >= leftOpenThreshold) {
          leftCollapsed = false;
        }
      } else if (
        !rightCollapsed &&
        !draggingRightOpen &&
        proposedLeft <= leftCollapseThreshold
      ) {
        leftCollapsed = true;
      }

      if (rightCollapsed) {
        if (proposedRight >= rightOpenThreshold) {
          rightCollapsed = false;
        }
      } else if (
        !leftCollapsed &&
        !draggingLeftOpen &&
        proposedRight <= rightCollapseThreshold
      ) {
        rightCollapsed = true;
      }

      // Keep pointer capture active across collapse/re-expand so dragging stays continuous.
      const nextCollapsed: PaneCollapsed = [...startCollapsed];
      nextCollapsed[leftIdx] = leftCollapsed;
      nextCollapsed[rightIdx] = rightCollapsed;
      const collapsedChanged =
        nextCollapsed[0] !== drag.liveCollapsed[0] ||
        nextCollapsed[1] !== drag.liveCollapsed[1] ||
        nextCollapsed[2] !== drag.liveCollapsed[2];
      if (collapsedChanged) {
        drag.liveCollapsed = nextCollapsed;
        setCollapsed(nextCollapsed);
      }

      if (leftCollapsed || rightCollapsed) {
        return;
      }

      const nextWidths: [number, number, number] = [...startWidths];
      if (draggingLeftOpen || draggingRightOpen) {
        // Opening a collapsed pane borrows from the adjacent neighbor first, then
        // from the third expanded pane (never collapsing the neighbor unexpectedly).
        const openingIdx = draggingLeftOpen ? leftIdx : rightIdx;
        const neighborIdx = draggingLeftOpen ? rightIdx : leftIdx;
        const openingProposed = draggingLeftOpen ? proposedLeft : proposedRight;
        const otherCollapsed = startCollapsed[otherIdx];
        const neighborSpare = Math.max(0, startWidths[neighborIdx] - effMins[neighborIdx]);
        const otherSpare = otherCollapsed
          ? 0
          : Math.max(0, startWidths[otherIdx] - effMins[otherIdx]);
        const openingMax =
          startWidths[openingIdx] + neighborSpare + otherSpare;
        const targetOpening = Math.min(
          Math.max(openingProposed, effMins[openingIdx]),
          openingMax,
        );
        const delta = Math.max(0, targetOpening - startWidths[openingIdx]);
        const takeNeighbor = Math.min(neighborSpare, delta);
        const takeOther = Math.min(otherSpare, delta - takeNeighbor);
        nextWidths[openingIdx] = startWidths[openingIdx] + takeNeighbor + takeOther;
        nextWidths[neighborIdx] = startWidths[neighborIdx] - takeNeighbor;
        if (!otherCollapsed) {
          nextWidths[otherIdx] = startWidths[otherIdx] - takeOther;
        }
      } else {
        const clampedLeft = Math.min(
          Math.max(proposedLeft, effMins[leftIdx]),
          pair - effMins[rightIdx],
        );
        nextWidths[leftIdx] = clampedLeft;
        nextWidths[rightIdx] = pair - clampedLeft;
      }

      const expanded = [0, 1, 2].filter((i) => !nextCollapsed[i]);
      const expandedPxSum = expanded.reduce((acc, i) => acc + nextWidths[i], 0) || 1;
      const keptShare =
        expanded.reduce((acc, i) => acc + startFractions[i], 0) || 1;
      const updated: PaneFractions = [...startFractions];
      for (const i of expanded) {
        updated[i] = (nextWidths[i] / expandedPxSum) * keptShare;
      }
      setPaneFractions(updated);
    },
    [paneMins],
  );

  const endDividerDrag = useCallback(() => {
    releaseActiveDrag();
  }, [releaseActiveDrag]);

  const handleDividerKeyDown = useCallback(
    (divider: 0 | 1, event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Home') {
        event.preventDefault();
        setCollapsed([false, false, false]);
        setPaneFractions(DEFAULT_PANE_FRACTIONS);
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const el = gridRef.current;
      if (!el) return;
      const width = el.getBoundingClientRect().width;
      if (width <= 0) return;
      event.preventDefault();
      const step = (event.key === 'ArrowRight' ? 1 : -1) * Math.max(16, width * 0.02);
      setPaneFractions((prev) => {
        const start = getExpandedWidths(prev, collapsed, width);
        const effMins = computeEffectiveMins(paneMins, collapsed, width);
        const next: [number, number, number] = [...start] as [
          number,
          number,
          number,
        ];
        if (divider === 0) {
          const pair = start[0] + start[1];
          const left = Math.min(Math.max(start[0] + step, effMins[0]), pair - effMins[1]);
          next[0] = left;
          next[1] = pair - left;
        } else {
          const pair = start[1] + start[2];
          const middle = Math.min(Math.max(start[1] + step, effMins[1]), pair - effMins[2]);
          next[1] = middle;
          next[2] = pair - middle;
        }
        const expanded = [0, 1, 2].filter((i) => !collapsed[i]);
        const expandedPxSum = expanded.reduce((acc, i) => acc + next[i], 0) || 1;
        const keptShare = expanded.reduce((acc, i) => acc + prev[i], 0) || 1;
        const updated: PaneFractions = [...prev];
        for (const i of expanded) {
          updated[i] = (next[i] / expandedPxSum) * keptShare;
        }
        return updated;
      });
    },
    [collapsed, paneMins],
  );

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

  const openQuestionCount = useMemo(
    () =>
      analysis.questions.filter((q) => !q.dismissed && !isQuestionResolved(q))
        .length,
    [analysis.questions],
  );

  const unverifiedSpanCount = useMemo(
    () => analysis.spans.filter((s) => s.verificationStatus === 'unverified').length,
    [analysis.spans],
  );

  const handleJumpToSpan = useCallback((spanId: string, sourceId?: string) => {
    setMobileTab('source');
    setCollapsed((prev) => (prev[0] ? [false, prev[1], prev[2]] : prev));
    setJumpTarget((prev) => ({
      spanId,
      sourceId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleJumpToQuestion = useCallback((questionId: string) => {
    setMobileTab('questions');
    setCollapsed((prev) => (prev[2] ? [prev[0], prev[1], false] : prev));
    setQuestionJumpTarget((prev) => ({
      questionId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const expandedIndices = [0, 1, 2].filter((i) => !collapsed[i]);
  const collapsedCount = 3 - expandedIndices.length;
  const expandedShareSum =
    expandedIndices.reduce((acc, i) => acc + paneFractions[i], 0) || 1;
  const availCss =
    collapsedCount > 0 ? `(100% - ${collapsedCount * COLLAPSED_PANE_PX}px)` : '100%';
  const colCss = (index: 0 | 1 | 2): string =>
    collapsed[index]
      ? `${COLLAPSED_PANE_PX}px`
      : `calc(${availCss} * ${(paneFractions[index] / expandedShareSum).toFixed(6)})`;
  const pane0Css = colCss(0);
  const pane1Css = colCss(1);
  const pane2Css = colCss(2);
  const showDivider0 = !collapsed[0] || !collapsed[1];
  const showDivider1 = !collapsed[1] || !collapsed[2];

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
      sources={state.sources}
      dismissedGapIds={state.dismissedGapIds}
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
      onJumpToSpan={(spanId, sourceId) => handleJumpToSpan(spanId, sourceId)}
      onJumpToQuestion={(questionId) => handleJumpToQuestion(questionId)}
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
      canUndo={state.undoStack.length > 0}
      canRedo={state.redoStack.length > 0}
      undoLabel={state.undoStack[state.undoStack.length - 1]?.label ?? null}
      redoLabel={state.redoStack[state.redoStack.length - 1]?.label ?? null}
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
      onRedo={redoLastUpdate}
      onJumpToSpan={(spanId) => handleJumpToSpan(spanId)}
      questionJumpTarget={questionJumpTarget}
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

      {/* Desktop 3-pane split (default 27% / 37% / 36%, resizable & collapsible to slim vertical ribbons) */}
      <div
        ref={gridRef}
        style={
          {
            '--pane-source': pane0Css,
            '--pane-brief': pane1Css,
            '--pane-questions': pane2Css,
          } as CSSProperties
        }
        className={`relative flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:h-full lg:grid-cols-[var(--pane-source)_var(--pane-brief)_var(--pane-questions)] lg:overflow-clip ${
          draggingDivider !== null ? 'select-none' : ''
        }`}
      >
        <section
          id="pane-panel-source"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-source' : undefined}
          aria-label={isMobile ? undefined : 'Source evidence pane'}
          hidden={isMobile && mobileTab !== 'source'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden"
        >
          {!isMobile && collapsed[0] ? (
            <CollapsedPaneRibbon
              label="Source"
              stat={String(Math.max(1, state.sources.length))}
              warningDot={unverifiedSpanCount > 0}
              icon="right"
              onExpand={() => expandPane(0)}
            />
          ) : (
            sourcePane
          )}
        </section>

        <section
          id="pane-panel-brief"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-brief' : undefined}
          aria-label={isMobile ? undefined : 'Brief truth pane'}
          hidden={isMobile && mobileTab !== 'brief'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden lg:border-l lg:border-line"
        >
          {!isMobile && collapsed[1] ? (
            <CollapsedPaneRibbon
              label="Brief"
              stat={`${readiness.score}%`}
              icon="center"
              onExpand={() => expandPane(1)}
            />
          ) : (
            briefPane
          )}
        </section>

        <section
          id="pane-panel-questions"
          role={isMobile ? 'tabpanel' : undefined}
          aria-labelledby={isMobile ? 'pane-tab-questions' : undefined}
          aria-label={isMobile ? undefined : 'Questions and update pane'}
          hidden={isMobile && mobileTab !== 'questions'}
          className="mobile-pane-enter flex min-h-0 min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden lg:border-l lg:border-line"
        >
          {!isMobile && collapsed[2] ? (
            <CollapsedPaneRibbon
              label="Questions"
              stat={String(openQuestionCount)}
              icon="left"
              onExpand={() => expandPane(2)}
            />
          ) : (
            questionsPane
          )}
        </section>

        {/* Invisible drag handles directly over the 1px dividers (appearance unchanged at rest) */}
        {showDivider0 ? (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize Source and Brief panes"
            title="Drag to resize · Push past edge to collapse · Double-click to reset"
            style={{ left: pane0Css }}
            onPointerDown={(e) => handleDividerPointerDown(0, e)}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={endDividerDrag}
            onPointerCancel={endDividerDrag}
            onDoubleClick={() => {
              setCollapsed([false, false, false]);
              setPaneFractions(DEFAULT_PANE_FRACTIONS);
            }}
            onKeyDown={(e) => handleDividerKeyDown(0, e)}
            className="group absolute inset-y-0 z-20 hidden w-[9px] -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline-none lg:block"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 transition-colors duration-150 ${
                draggingDivider === 0
                  ? 'bg-ink/35'
                  : 'bg-transparent group-hover:bg-line-strong/80 group-focus-visible:bg-ink/50'
              }`}
            />
          </div>
        ) : null}

        {showDivider1 ? (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize Brief and Questions panes"
            title="Drag to resize · Push past edge to collapse · Double-click to reset"
            style={{ left: `calc(${pane0Css} + ${pane1Css})` }}
            onPointerDown={(e) => handleDividerPointerDown(1, e)}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={endDividerDrag}
            onPointerCancel={endDividerDrag}
            onDoubleClick={() => {
              setCollapsed([false, false, false]);
              setPaneFractions(DEFAULT_PANE_FRACTIONS);
            }}
            onKeyDown={(e) => handleDividerKeyDown(1, e)}
            className="group absolute inset-y-0 z-20 hidden w-[9px] -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline-none lg:block"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 transition-colors duration-150 ${
                draggingDivider === 1
                  ? 'bg-ink/35'
                  : 'bg-transparent group-hover:bg-line-strong/80 group-focus-visible:bg-ink/50'
              }`}
            />
          </div>
        ) : null}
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
