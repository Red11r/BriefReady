'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppHeader } from '@/components/header/AppHeader';
import {
  PetOverlay,
  PetProvider,
  usePet,
  type PetExternalSignals,
} from '@/components/pets';
import { ErrorBanner } from '@/components/workspace/ErrorBanner';
import {
  INITIAL_LOADER_STATE,
  type AnalysisStage,
  type LoaderState,
} from '@/components/workspace/StagedLoader';
import {
  mergeBriefTurn,
  parseShorthandReplies,
} from '@/lib/brief-merge';
import {
  CLIENT_ABORT_MS,
  MAX_BRIEF_CHARS,
} from '@/lib/constants';
import {
  AnalyzeResponseSchema,
  ApiErrorSchema,
  QuestionsResponseSchema,
  UpdateResponseSchema,
  type AnalyzePhaseEvent,
  type AnalyzeResponse,
  type ApiError,
  type FieldKey,
  type QuestionsRequest,
  type SourceEntry,
  type UpdateRequest,
  type UpdateResponse,
  type VerificationMeta,
} from '@/lib/contracts';
import {
  maskPii,
  remapAnalysisToOriginal,
  restorePlaceholders,
  type PiiEntry,
} from '@/lib/pii';
import { activeGaps, isQuestionResolved } from '@/lib/readiness';
import { getSampleById, SAMPLES } from '@/lib/samples';
import { CLASH_RULE_COUNT } from '@/lib/scope-clash';
import {
  clearProjectsState,
  createInitialProjectsState,
  getActiveProject,
  hasProjectContent,
  loadProjectsState,
  projectsReducer,
  saveProjectsState,
  type ClientProject,
  type WorkspaceAction,
  type WorkspaceState,
} from '@/lib/state';

const INITIAL_PROJECTS_STATE = createInitialProjectsState();

export interface AnalyzeErrorState {
  message: string;
  retryable: boolean;
}

export interface UpdateErrorState {
  message: string;
  retryable: boolean;
}

interface ProjectRunState {
  isAnalyzing: boolean;
  isUpdating: boolean;
  loaderState: LoaderState;
  activeMaskedCount: number;
  analyzeError: AnalyzeErrorState | null;
  updateError: UpdateErrorState | null;
  lastUpdateSummary: string | null;
  lastSubmittedText: string;
}

const DEFAULT_PROJECT_RUN_STATE: ProjectRunState = {
  isAnalyzing: false,
  isUpdating: false,
  loaderState: INITIAL_LOADER_STATE,
  activeMaskedCount: 0,
  analyzeError: null,
  updateError: null,
  lastUpdateSummary: null,
  lastSubmittedText: '',
};

interface ProjectRunHandles {
  analyzeRunId: number;
  updateRunId: number;
  questionsRunId: number;
  abortController: AbortController | null;
  updateAbortController: AbortController | null;
  questionsAbortController: AbortController | null;
  stageTimers: Map<ReturnType<typeof setTimeout>, () => void>;
  abortTimer: ReturnType<typeof setTimeout> | null;
  updateAbortTimer: ReturnType<typeof setTimeout> | null;
  questionsAbortTimer: ReturnType<typeof setTimeout> | null;
}

function getOrCreateRunHandles(
  map: Map<string, ProjectRunHandles>,
  projectId: string,
): ProjectRunHandles {
  let handles = map.get(projectId);
  if (!handles) {
    handles = {
      analyzeRunId: 0,
      updateRunId: 0,
      questionsRunId: 0,
      abortController: null,
      updateAbortController: null,
      questionsAbortController: null,
      stageTimers: new Map(),
      abortTimer: null,
      updateAbortTimer: null,
      questionsAbortTimer: null,
    };
    map.set(projectId, handles);
  }
  return handles;
}

function getMaskOptions(ws: Pick<WorkspaceState, 'piiEnabled' | 'maskUrls' | 'maskNames'>) {
  return {
    maskEmails: ws.piiEnabled,
    maskPhones: ws.piiEnabled,
    maskUrls: ws.piiEnabled && ws.maskUrls,
    maskNames: ws.piiEnabled && ws.maskNames,
  };
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Re-mask outgoing dynamic strings before `/api/update` or `/api/questions`
 * calls: first replaces known PII originals with their stable placeholders,
 * then runs collision-free `maskPii` on any newly introduced PII.
 */
function maskDynamicText(
  text: string,
  ws: Pick<WorkspaceState, 'piiEnabled' | 'maskUrls' | 'maskNames' | 'piiEntries'>,
): string {
  if (!ws.piiEnabled || !text) return text;
  let masked = text;
  if (ws.piiEntries.length > 0) {
    const sorted = [...ws.piiEntries]
      .filter((e) => e.original.trim().length > 0)
      .sort((a, b) => b.original.length - a.original.length);
    for (const entry of sorted) {
      if (!masked.includes(entry.original)) continue;
      if (entry.kind === 'name') {
        const re = new RegExp(`\\b${escapeRegExp(entry.original)}\\b`, 'g');
        masked = masked.replace(re, entry.placeholder);
      } else {
        masked = masked.split(entry.original).join(entry.placeholder);
      }
    }
  }
  const result = maskPii(masked, {
    ...getMaskOptions(ws),
    existingEntries: ws.piiEntries,
  });
  return result.maskedText;
}

function mapMaskedPos(
  pos: number,
  edge: 'start' | 'end',
  sortedEntries: readonly PiiEntry[],
): number {
  let delta = 0;
  for (const entry of sortedEntries) {
    if (pos < entry.maskedStart) break;
    if (pos >= entry.maskedEnd) {
      delta +=
        entry.origEnd - entry.origStart - (entry.maskedEnd - entry.maskedStart);
      continue;
    }
    if (pos === entry.maskedStart) return entry.origStart;
    return edge === 'start' ? entry.origStart : entry.origEnd;
  }
  return Math.max(0, pos + delta);
}

/**
 * Remap an `/api/update` delta back to original text:
 * - `spans` offsets map strictly via THIS message's `msgPiiEntries`.
 * - Placeholder strings restore against `allPiiEntries` (prior + current).
 */
function remapUpdateResponseToOriginal(
  delta: UpdateResponse,
  msgPiiEntries: readonly PiiEntry[],
  allPiiEntries: readonly PiiEntry[],
): UpdateResponse {
  if (msgPiiEntries.length === 0 && allPiiEntries.length === 0) {
    return delta;
  }
  const sortedMsg = [...msgPiiEntries].sort(
    (a, b) => a.maskedStart - b.maskedStart,
  );
  const restore = (text: string) => restorePlaceholders(text, allPiiEntries);

  return {
    ...delta,
    spans: delta.spans.map((span) => {
      const isUnverified =
        span.verificationStatus === 'unverified' ||
        span.start === null ||
        span.end === null;
      const origStart = isUnverified
        ? null
        : mapMaskedPos(span.start!, 'start', sortedMsg);
      const origEnd = isUnverified
        ? null
        : Math.max(origStart!, mapMaskedPos(span.end!, 'end', sortedMsg));
      const offsetHint =
        span.offsetHint === null
          ? null
          : mapMaskedPos(span.offsetHint, 'start', sortedMsg);
      return {
        ...span,
        quote: restore(span.quote),
        start: origStart,
        end: origEnd,
        offsetHint,
      };
    }),
    fields: delta.fields.map((f) => ({
      ...f,
      label: restore(f.label),
      value: f.value === null ? null : restore(f.value),
    })),
    checklist: delta.checklist.map((c) => ({
      ...c,
      label: restore(c.label),
    })),
    exclusions: delta.exclusions.map((ex) => ({
      ...ex,
      targetLabel: restore(ex.targetLabel),
      reason: restore(ex.reason),
    })),
    ambiguousItems: delta.ambiguousItems.map((a) => ({
      ...a,
      term: restore(a.term),
      reason: restore(a.reason),
    })),
    conflicts: delta.conflicts.map((cf) => ({
      ...cf,
      title: restore(cf.title),
      summary: restore(cf.summary),
      rawClaims: cf.rawClaims.map((rc) => ({ ...rc, claim: restore(rc.claim) })),
    })),
    answerVerdicts: delta.answerVerdicts.map((v) => ({
      ...v,
      value: restore(v.value),
      note: v.note === null ? null : restore(v.note),
    })),
    sourceWarning: delta.sourceWarning
      ? {
          ...delta.sourceWarning,
          message: restore(delta.sourceWarning.message),
        }
      : null,
  };
}

function boundText(value: string, maxLen: number, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function buildQuestionsRequestPayload(ws: WorkspaceState): QuestionsRequest {
  const analysis = ws.analysis!;
  const active = activeGaps(analysis, { dismissedGapIds: ws.dismissedGapIds });
  const m = (text: string) => maskDynamicText(text, ws);
  const settledGapIds = Array.from(
    new Set(
      analysis.questions
        .filter(isQuestionResolved)
        .flatMap((q) => q.settledGapIds ?? q.linkedGapIds),
    ),
  )
    .filter((id) => id.length > 0 && id.length <= 200)
    .slice(0, 100);

  // Strictly NO raw chat text, NO spans, NO verbatim quotes, NO rawClaims.
  return {
    projectType: ws.projectTypeOverride ?? analysis.detectedProjectType,
    fields: analysis.fields.slice(0, 16).map((f) => ({
      key: f.key,
      label: boundText(m(f.label), 80, f.key),
      value: f.value === null ? null : m(f.value).slice(0, 1_000),
      origin: f.origin,
      ...(f.currencyConfirmed !== undefined
        ? { currencyConfirmed: f.currencyConfirmed }
        : {}),
    })),
    checklist: analysis.checklist.slice(0, 60).map((c) => ({
      id: boundText(c.id, 200, 'chk'),
      label: boundText(m(c.label), 200, 'Scope item'),
      category: boundText(m(c.category), 80, 'Scope'),
      status: c.status,
      origin: c.origin,
      ...(c.excluded !== undefined ? { excluded: c.excluded } : {}),
    })),
    missingItems: active.missingItems.slice(0, 40).map((item) => ({
      id: boundText(item.id, 200, 'missing'),
      field: boundText(item.field, 80, 'scope'),
      label: boundText(m(item.label), 200, 'Missing detail'),
      reason: boundText(m(item.reason), 2_000, 'Not specified yet.'),
      severity: item.severity,
    })),
    ambiguousItems: active.ambiguousItems.slice(0, 40).map((item) => ({
      id: boundText(item.id, 200, 'ambiguous'),
      term: boundText(m(item.term), 200, 'Ambiguous detail'),
      reason: boundText(m(item.reason), 2_000, 'Needs clarification.'),
    })),
    conflicts: active.conflicts.slice(0, 20).map((cf) => ({
      id: boundText(cf.id, 200, 'conflict'),
      type: cf.type,
      title: boundText(m(cf.title), 200, 'Scope conflict'),
      summary: boundText(m(cf.summary), 2_000, 'Conflicting claims found.'),
      severity: cf.severity,
    })),
    dismissedGapIds: ws.dismissedGapIds
      .filter((id) => id.length > 0 && id.length <= 200)
      .slice(0, 100),
    askedGapIds: ws.askedGapIds
      .filter((id) => id.length > 0 && id.length <= 200)
      .slice(0, 100),
    settledGapIds,
    pendingConflictCount: Math.min(50, analysis.pendingConflicts?.length ?? 0),
    maxQuestions: 4,
  };
}

function mergeVerificationMeta(
  prev: VerificationMeta | null,
  next: VerificationMeta,
): VerificationMeta {
  if (!prev) return next;
  return {
    totalSpans: prev.totalSpans + next.totalSpans,
    exactCount: prev.exactCount + next.exactCount,
    normalizedCount: prev.normalizedCount + next.normalizedCount,
    unverifiedCount: prev.unverifiedCount + next.unverifiedCount,
    downgradedItemIds: Array.from(
      new Set([...prev.downgradedItemIds, ...next.downgradedItemIds]),
    ),
    durationMs: prev.durationMs + next.durationMs,
    clashRuleCount: Math.max(prev.clashRuleCount, next.clashRuleCount),
  };
}

const MUTATION_ACTIONS_CANCELLING_INFLIGHT = new Set<WorkspaceAction['type']>([
  'UPDATE_FIELD',
  'CONFIRM_FIELD',
  'TOGGLE_CHECKLIST_EXCLUDED',
  'CONFIRM_CHECKLIST_ITEM',
  'ADD_CHECKLIST_ITEM',
  'RESOLVE_PENDING_CONFLICT',
  'DISMISS_QUESTION',
  'DISMISS_GAP',
  'REOPEN_QUESTION',
  'UNDO_LAST_UPDATE',
  'REDO_LAST_UPDATE',
  'RESET_TO_PASTE',
  'CLEAR_SESSION',
]);

export interface WorkspaceContextValue {
  state: WorkspaceState;
  dispatch: (action: WorkspaceAction) => void;
  projects: ClientProject[];
  activeProject: ClientProject;
  activeProjectId: string;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  createNewProject: () => void;
  selectProject: (projectId: string) => void;
  renameProject: (projectId: string, title: string) => void;
  togglePinProject: (projectId: string) => void;
  archiveProject: (projectId: string) => void;
  unarchiveProject: (projectId: string, select?: boolean) => void;
  deleteProject: (projectId: string) => void;
  hasAnySavedContent: boolean;
  draftText: string;
  setDraftText: (text: string) => void;
  hasHydrated: boolean;
  inWorkspace: boolean;
  isAnalyzing: boolean;
  isUpdating: boolean;
  analyzingStageById: Record<string, AnalysisStage>;
  loaderState: LoaderState;
  activeMaskedCount: number;
  analyzeError: AnalyzeErrorState | null;
  updateError: UpdateErrorState | null;
  lastUpdateSummary: string | null;
  errorBannerNode: ReactNode;
  runLiveAnalyze: (textToAnalyze: string) => Promise<void>;
  submitUpdate: (options?: { skipText?: boolean }) => Promise<void>;
  retryQuestions: () => Promise<void>;
  undoLastUpdate: () => void;
  redoLastUpdate: () => void;
  dismissUpdateError: () => void;
  handleCancelAnalyze: (projectId?: string) => void;
  handleSelectSample: (sampleId: string, navigate?: boolean) => void;
  handleClearSession: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}

function PetHopBridge({ hopNonce }: { hopNonce: number }) {
  const { triggerHop } = usePet();
  const prevNonceRef = useRef(0);

  useEffect(() => {
    if (hopNonce > prevNonceRef.current) {
      prevNonceRef.current = hopNonce;
      triggerHop();
    }
  }, [hopNonce, triggerHop]);

  return null;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [projectsState, dispatchProjects] = useReducer(
    projectsReducer,
    INITIAL_PROJECTS_STATE,
  );
  const projectsStateRef = useRef(projectsState);
  useEffect(() => {
    projectsStateRef.current = projectsState;
  }, [projectsState]);
  const [hasHydrated, setHasHydrated] = useState(false);

  const activeProject = useMemo(
    () => getActiveProject(projectsState),
    [projectsState],
  );
  const state = activeProject.workspace;
  const draftText = activeProject.draftText;

  const [petHopNonce, setPetHopNonce] = useState(0);
  const triggerPetHop = useCallback(() => {
    setPetHopNonce((n) => n + 1);
  }, []);

  const [runsByProjectId, setRunsByProjectId] = useState<
    Record<string, ProjectRunState>
  >({});
  const runHandlesMapRef = useRef<Map<string, ProjectRunHandles>>(new Map());
  const activeProjectIdRef = useRef(activeProject.id);
  useEffect(() => {
    activeProjectIdRef.current = activeProject.id;
  }, [activeProject.id]);

  const updateProjectRun = useCallback(
    (
      projectId: string,
      updater: (prev: ProjectRunState) => ProjectRunState,
    ) => {
      setRunsByProjectId((prev) => {
        const current = prev[projectId] ?? DEFAULT_PROJECT_RUN_STATE;
        const next = updater(current);
        if (next === current) return prev;
        return { ...prev, [projectId]: next };
      });
    },
    [],
  );

  const cancelProjectMultiTurn = useCallback(
    (projectId: string) => {
      const handles = runHandlesMapRef.current.get(projectId);
      if (handles) {
        handles.updateRunId += 1;
        handles.questionsRunId += 1;
        if (handles.updateAbortTimer) {
          clearTimeout(handles.updateAbortTimer);
          handles.updateAbortTimer = null;
        }
        if (handles.questionsAbortTimer) {
          clearTimeout(handles.questionsAbortTimer);
          handles.questionsAbortTimer = null;
        }
        handles.updateAbortController?.abort();
        handles.updateAbortController = null;
        handles.questionsAbortController?.abort();
        handles.questionsAbortController = null;
      }
      updateProjectRun(projectId, (prev) =>
        prev.isUpdating || prev.updateError !== null
          ? { ...prev, isUpdating: false, updateError: null }
          : prev,
      );
    },
    [updateProjectRun],
  );

  const dispatch = useCallback(
    (action: WorkspaceAction) => {
      const targetId = activeProject.id;
      if (MUTATION_ACTIONS_CANCELLING_INFLIGHT.has(action.type)) {
        cancelProjectMultiTurn(targetId);
      }
      dispatchProjects({
        type: 'WORKSPACE_ACTION',
        payload: { projectId: targetId, action },
      });
    },
    [activeProject.id, cancelProjectMultiTurn],
  );

  const setDraftText = useCallback(
    (text: string) => {
      dispatchProjects({
        type: 'SET_DRAFT_TEXT',
        payload: { projectId: activeProject.id, draftText: text },
      });
    },
    [activeProject.id],
  );

  const setSidebarOpen = useCallback((open: boolean) => {
    dispatchProjects({ type: 'SET_SIDEBAR_OPEN', payload: { open } });
  }, []);

  const clearProjectAnalyzeTimers = useCallback((projectId: string) => {
    const handles = runHandlesMapRef.current.get(projectId);
    if (!handles) return;
    for (const [timer, resolve] of handles.stageTimers) {
      clearTimeout(timer);
      resolve();
    }
    handles.stageTimers.clear();
    if (handles.abortTimer) {
      clearTimeout(handles.abortTimer);
      handles.abortTimer = null;
    }
  }, []);

  const activeRun = runsByProjectId[activeProject.id] ?? DEFAULT_PROJECT_RUN_STATE;
  const {
    isAnalyzing,
    isUpdating,
    loaderState,
    activeMaskedCount,
    analyzeError,
    updateError,
    lastUpdateSummary,
    lastSubmittedText,
  } = activeRun;

  const analyzingStageById = useMemo<Record<string, AnalysisStage>>(() => {
    const map: Record<string, AnalysisStage> = {};
    for (const [projectId, run] of Object.entries(runsByProjectId)) {
      if (run.isAnalyzing) {
        map[projectId] = run.loaderState.stage;
      }
    }
    return map;
  }, [runsByProjectId]);

  // Hydrate persisted projects session strictly on mount inside useEffect (SSR-safe)
  useEffect(() => {
    const saved = loadProjectsState();
    if (saved) {
      dispatchProjects({ type: 'HYDRATE', payload: { state: saved } });
    }
    setHasHydrated(true);
  }, []);

  // Persist projects state after hydration only (never overwrite stored state pre-hydration)
  useEffect(() => {
    if (!hasHydrated) return;
    saveProjectsState(projectsState);
  }, [projectsState, hasHydrated]);

  // Clean up timers & pending fetches on unmount
  useEffect(() => {
    const handlesMap = runHandlesMapRef.current;
    return () => {
      for (const handles of handlesMap.values()) {
        handles.analyzeRunId += 1;
        handles.updateRunId += 1;
        handles.questionsRunId += 1;
        for (const [timer, resolve] of handles.stageTimers) {
          clearTimeout(timer);
          resolve();
        }
        handles.stageTimers.clear();
        if (handles.abortTimer) {
          clearTimeout(handles.abortTimer);
          handles.abortTimer = null;
        }
        if (handles.updateAbortTimer) {
          clearTimeout(handles.updateAbortTimer);
          handles.updateAbortTimer = null;
        }
        if (handles.questionsAbortTimer) {
          clearTimeout(handles.questionsAbortTimer);
          handles.questionsAbortTimer = null;
        }
        handles.abortController?.abort();
        handles.abortController = null;
        handles.updateAbortController?.abort();
        handles.updateAbortController = null;
        handles.questionsAbortController?.abort();
        handles.questionsAbortController = null;
      }
      handlesMap.clear();
    };
  }, []);

  const runLiveAnalyze = useCallback(
    async (textToAnalyze: string) => {
      const trimmed = textToAnalyze.trim();
      if (trimmed.length === 0 || textToAnalyze.length > MAX_BRIEF_CHARS) {
        return;
      }

      const targetProjectId = activeProject.id;
      const targetProjectTypeOverride = state.projectTypeOverride;
      const handles = getOrCreateRunHandles(
        runHandlesMapRef.current,
        targetProjectId,
      );

      // Avoid double-submitting a brief that is already actively analyzing.
      if (handles.abortController !== null) {
        return;
      }

      const runId = ++handles.analyzeRunId;
      clearProjectAnalyzeTimers(targetProjectId);

      const controller = new AbortController();
      handles.abortController = controller;

      // Client-side PII masking MUST run strictly before fetch('/api/analyze')
      const piiResult = maskPii(textToAnalyze, {
        maskEmails: state.piiEnabled,
        maskPhones: state.piiEnabled,
        maskUrls: state.piiEnabled && state.maskUrls,
        maskNames: state.piiEnabled && state.maskNames,
      });

      updateProjectRun(targetProjectId, () => ({
        isAnalyzing: true,
        isUpdating: false,
        loaderState: INITIAL_LOADER_STATE,
        activeMaskedCount: piiResult.counts.total,
        analyzeError: null,
        updateError: null,
        lastUpdateSummary: null,
        lastSubmittedText: textToAnalyze,
      }));

      if (pathname !== '/workspace') {
        router.push('/workspace');
      }

      handles.abortTimer = setTimeout(() => {
        controller.abort();
      }, CLIENT_ABORT_MS);

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const STAGE_MIN_DWELL_MS: Record<
        Exclude<AnalysisStage, 'done'>,
        number
      > = {
        extracting: 650,
        verifying: 700,
        questions: 700,
      };
      const DONE_HOLD_MS = 850;
      const NON_PROJECT_HOLD_MS = 650;

      const runStartedAt = Date.now();
      const stageTracker: { current: AnalysisStage } = {
        current: 'extracting',
      };
      let displayedAt = runStartedAt;
      let extractDurationMs: number | null = null;

      const isStale = () =>
        runId !== handles.analyzeRunId || handles.abortController !== controller;

      const sleep = (ms: number) =>
        new Promise<void>((resolve) => {
          if (ms <= 0) {
            resolve();
            return;
          }
          const id = setTimeout(() => {
            handles.stageTimers.delete(id);
            resolve();
          }, ms);
          handles.stageTimers.set(id, resolve);
        });

      const advanceStage = async (
        nextStage: AnalysisStage,
        patch?: Partial<LoaderState>,
      ): Promise<boolean> => {
        if (isStale()) return false;
        if (!prefersReduced && stageTracker.current !== 'done') {
          const minDwell = STAGE_MIN_DWELL_MS[stageTracker.current];
          const remaining = minDwell - (Date.now() - displayedAt);
          if (remaining > 0) {
            await sleep(remaining);
            if (isStale()) return false;
          }
        }
        stageTracker.current = nextStage;
        displayedAt = Date.now();
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          loaderState: { ...prev.loaderState, ...patch, stage: nextStage },
        }));
        return true;
      };

      // Queue streamed phase updates so the network reader never stalls behind UI dwell timers
      let transitionChain: Promise<void> = Promise.resolve();
      const enqueueTransition = (fn: () => Promise<void>) => {
        transitionChain = transitionChain.then(fn).catch(() => {
          // Errors are handled by the outer try/catch
        });
      };

      try {
        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/x-ndjson, application/json',
          },
          body: JSON.stringify({
            rawText: piiResult.maskedText,
            projectType: targetProjectTypeOverride,
            piiCount: piiResult.counts.total,
            originalTextLength: textToAnalyze.length,
          }),
          signal: controller.signal,
        });
        if (isStale()) return;

        const contentType = response.headers.get('content-type') ?? '';
        let resultData: AnalyzeResponse | null = null;
        let streamError: ApiError | null = null;

        if (!response.ok) {
          const rawJson: unknown = await response.json().catch(() => null);
          if (isStale()) return;
          const parsedError = ApiErrorSchema.safeParse(rawJson);
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            analyzeError: {
              message: parsedError.success
                ? parsedError.data.error
                : 'Analysis failed. Please retry, try a sample, or continue with a manual brief.',
              retryable: parsedError.success ? parsedError.data.retryable : true,
            },
          }));
          return;
        }

        if (contentType.includes('application/x-ndjson') && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          const handleEventLine = (line: string) => {
            const trimmedLine = line.trim();
            if (!trimmedLine) return;
            let event: AnalyzePhaseEvent;
            try {
              event = JSON.parse(trimmedLine) as AnalyzePhaseEvent;
            } catch {
              return;
            }

            if (event.type === 'phase') {
              if (event.phase === 'verifying') {
                extractDurationMs = Date.now() - runStartedAt;
                const capturedExtract = extractDurationMs;
                enqueueTransition(async () => {
                  await advanceStage('verifying', {
                    extractDurationMs: capturedExtract,
                  });
                });
              } else if (event.phase === 'questions') {
                const { verifiedQuotes, unverifiedQuotes, clashCount } =
                  event.summary;
                enqueueTransition(async () => {
                  await advanceStage('questions', {
                    verifySummary: {
                      verifiedQuotes,
                      unverifiedQuotes,
                      clashCount,
                    },
                  });
                });
              }
            } else if (event.type === 'result') {
              resultData = event.data;
            } else if (event.type === 'error') {
              streamError = event.error;
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              handleEventLine(line);
            }
          }
          buffer += decoder.decode();
          if (buffer.trim()) {
            handleEventLine(buffer);
          }
        } else {
          const rawJson: unknown = await response.json().catch(() => null);
          resultData = rawJson as AnalyzeResponse | null;
        }

        if (isStale()) return;

        if (streamError) {
          const parsedErr = ApiErrorSchema.safeParse(streamError);
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            analyzeError: {
              message: parsedErr.success
                ? parsedErr.data.error
                : 'Analysis failed. Please retry, try a sample, or continue with a manual brief.',
              retryable: parsedErr.success ? parsedErr.data.retryable : true,
            },
          }));
          return;
        }

        const parsed = AnalyzeResponseSchema.safeParse(resultData);
        if (!parsed.success) {
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            analyzeError: {
              message:
                'Received an unexpected response format from the analysis API. Please retry.',
              retryable: true,
            },
          }));
          return;
        }

        const restoredAnalysis = remapAnalysisToOriginal(
          parsed.data.analysis,
          piiResult.piiEntries,
        );

        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: targetProjectId,
            action: {
              type: 'LOAD_ANALYSIS',
              payload: {
                rawText: textToAnalyze,
                analysis: restoredAnalysis,
                verificationMeta: parsed.data.verificationMeta,
                source: parsed.data.source,
                phaseBStatus: parsed.data.phaseBStatus,
                piiEntries: piiResult.piiEntries,
                activeSampleId: null,
                projectTypeOverride: targetProjectTypeOverride,
                sourceWarning: parsed.data.sourceWarning ?? null,
              },
            },
          },
        });

        // Finish all real remaining checkpoints visibly before revealing the workspace
        const finalVerifySummary = {
          verifiedQuotes:
            parsed.data.verificationMeta.exactCount +
            parsed.data.verificationMeta.normalizedCount,
          unverifiedQuotes: parsed.data.verificationMeta.unverifiedCount,
          clashCount: restoredAnalysis.conflicts.length,
        };
        const finalExtractMs =
          extractDurationMs ?? Date.now() - runStartedAt;
        const finalPatch: Partial<LoaderState> = {
          extractDurationMs: finalExtractMs,
          verifySummary: finalVerifySummary,
          phaseBStatus: parsed.data.phaseBStatus,
          questionCount: restoredAnalysis.questions.length,
          isProjectRequest: restoredAnalysis.isProjectRequest,
        };

        if (!prefersReduced) {
          // Stop the 24s abort timer now that the full result has arrived
          if (handles.abortTimer) {
            clearTimeout(handles.abortTimer);
            handles.abortTimer = null;
          }

          await transitionChain;
          if (isStale()) return;

          if (stageTracker.current === 'extracting') {
            const ok = await advanceStage('verifying', {
              extractDurationMs: finalExtractMs,
            });
            if (!ok) return;
          }
          if (
            stageTracker.current === 'verifying' &&
            parsed.data.phaseBStatus !== 'skipped'
          ) {
            const ok = await advanceStage('questions', {
              verifySummary: finalVerifySummary,
            });
            if (!ok) return;
          }
          const ok = await advanceStage('done', finalPatch);
          if (!ok) return;

          if (
            parsed.data.analysis.isProjectRequest &&
            activeProjectIdRef.current === targetProjectId
          ) {
            triggerPetHop();
          }

          const holdMs = parsed.data.analysis.isProjectRequest
            ? DONE_HOLD_MS
            : NON_PROJECT_HOLD_MS;
          const exitFadeMs = 220;
          await sleep(Math.max(0, holdMs - exitFadeMs));
          if (isStale()) return;

          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            loaderState: { ...prev.loaderState, isExiting: true },
          }));
          await sleep(exitFadeMs);
        } else if (
          parsed.data.analysis.isProjectRequest &&
          activeProjectIdRef.current === targetProjectId
        ) {
          triggerPetHop();
        }
      } catch (err) {
        if (isStale()) return;
        if (err instanceof Error && err.name === 'AbortError') {
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            analyzeError: {
              message: `Analysis timed out after ${Math.round(CLIENT_ABORT_MS / 1_000)} seconds. Please retry, shorten the brief, or continue manually.`,
              retryable: true,
            },
          }));
          return;
        }
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          analyzeError: {
            message:
              'Network error while reaching /api/analyze. Check your connection and retry.',
            retryable: true,
          },
        }));
      } finally {
        if (!isStale()) {
          handles.abortController = null;
          clearProjectAnalyzeTimers(targetProjectId);
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            isAnalyzing: false,
          }));
        }
      }
    },
    [
      activeProject.id,
      clearProjectAnalyzeTimers,
      pathname,
      router,
      state.maskNames,
      state.maskUrls,
      state.piiEnabled,
      state.projectTypeOverride,
      triggerPetHop,
      updateProjectRun,
    ],
  );

  const fetchNextQuestions = useCallback(
    async (
      targetProjectId: string,
      expectedRevision: number,
      wsSnapshot: WorkspaceState,
    ) => {
      if (!wsSnapshot.analysis) return;

      const handles = getOrCreateRunHandles(
        runHandlesMapRef.current,
        targetProjectId,
      );
      if (handles.questionsAbortTimer) {
        clearTimeout(handles.questionsAbortTimer);
        handles.questionsAbortTimer = null;
      }
      handles.questionsAbortController?.abort();

      const runId = ++handles.questionsRunId;
      const controller = new AbortController();
      handles.questionsAbortController = controller;

      const isStale = () => {
        if (
          runId !== handles.questionsRunId ||
          handles.questionsAbortController !== controller
        ) {
          return true;
        }
        const liveProj = projectsStateRef.current.projects.find(
          (p) => p.id === targetProjectId,
        );
        if (!liveProj) return true;
        return liveProj.workspace.revision !== expectedRevision;
      };

      dispatchProjects({
        type: 'WORKSPACE_ACTION',
        payload: {
          projectId: targetProjectId,
          action: {
            type: 'SET_LOOP_STATUS',
            payload: {
              loopStatus: 'generating_questions',
              questionsError: null,
            },
          },
        },
      });

      handles.questionsAbortTimer = setTimeout(() => {
        controller.abort();
      }, CLIENT_ABORT_MS);

      try {
        // Strict PII-masked structured brief state ONLY (zero raw chat, spans, rawClaims)
        const payload = buildQuestionsRequestPayload(wsSnapshot);
        const response = await fetch('/api/questions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (isStale()) return;

        if (!response.ok) {
          const rawErr: unknown = await response.json().catch(() => null);
          if (isStale()) return;
          const parsedErr = ApiErrorSchema.safeParse(rawErr);
          dispatchProjects({
            type: 'WORKSPACE_ACTION',
            payload: {
              projectId: targetProjectId,
              action: {
                type: 'SET_LOOP_STATUS',
                payload: {
                  loopStatus: 'error',
                  questionsError: parsedErr.success
                    ? parsedErr.data.error
                    : 'Could not check for follow-up questions. Your brief updates are saved.',
                },
              },
            },
          });
          return;
        }

        const rawJson: unknown = await response.json().catch(() => null);
        if (isStale()) return;

        const parsed = QuestionsResponseSchema.safeParse(rawJson);
        if (!parsed.success) {
          dispatchProjects({
            type: 'WORKSPACE_ACTION',
            payload: {
              projectId: targetProjectId,
              action: {
                type: 'SET_LOOP_STATUS',
                payload: {
                  loopStatus: 'error',
                  questionsError:
                    'Unexpected response while checking follow-up questions. Your brief updates are saved.',
                },
              },
            },
          });
          return;
        }

        if (
          parsed.data.phaseBStatus === 'failed' &&
          parsed.data.questions.length === 0
        ) {
          dispatchProjects({
            type: 'WORKSPACE_ACTION',
            payload: {
              projectId: targetProjectId,
              action: {
                type: 'SET_LOOP_STATUS',
                payload: {
                  loopStatus: 'error',
                  questionsError:
                    'Question generation failed on the server. Your brief updates are saved — please retry.',
                },
              },
            },
          });
          return;
        }

        const restoredQuestions = parsed.data.questions.map((q) => ({
          ...q,
          prompt: restorePlaceholders(q.prompt, wsSnapshot.piiEntries),
          tag: q.tag ? restorePlaceholders(q.tag, wsSnapshot.piiEntries) : q.tag,
          whyItMatters: q.whyItMatters
            ? restorePlaceholders(q.whyItMatters, wsSnapshot.piiEntries)
            : q.whyItMatters,
          resolvedValue:
            q.resolvedValue === null
              ? null
              : restorePlaceholders(q.resolvedValue, wsSnapshot.piiEntries),
          options: q.options.map((opt) => ({
            ...opt,
            text: restorePlaceholders(opt.text, wsSnapshot.piiEntries),
            impact: opt.impact
              ? restorePlaceholders(opt.impact, wsSnapshot.piiEntries)
              : opt.impact,
            effects: opt.effects?.map((ef) => ({
              ...ef,
              value: restorePlaceholders(ef.value, wsSnapshot.piiEntries),
            })),
          })),
        }));

        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: targetProjectId,
            action: {
              type: 'MERGE_QUESTIONS',
              payload: {
                questions: restoredQuestions,
                phaseBStatus: parsed.data.phaseBStatus,
                loopStatus: parsed.data.loopStatus,
                readyNote: parsed.data.readyNote
                  ? restorePlaceholders(parsed.data.readyNote, wsSnapshot.piiEntries)
                  : null,
              },
            },
          },
        });
      } catch (err) {
        if (isStale()) return;
        const msg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Follow-up question check timed out. Your brief updates are saved.'
            : 'Network error while checking follow-up questions. Your brief updates are saved.';
        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: targetProjectId,
            action: {
              type: 'SET_LOOP_STATUS',
              payload: {
                loopStatus: 'error',
                questionsError: msg,
              },
            },
          },
        });
      } finally {
        if (
          runId === handles.questionsRunId &&
          handles.questionsAbortController === controller
        ) {
          if (handles.questionsAbortTimer) {
            clearTimeout(handles.questionsAbortTimer);
            handles.questionsAbortTimer = null;
          }
          handles.questionsAbortController = null;
        }
      }
    },
    [],
  );

  const retryQuestions = useCallback(async () => {
    const targetProject = projectsStateRef.current.projects.find(
      (p) => p.id === activeProjectIdRef.current,
    );
    if (!targetProject || !targetProject.workspace.analysis) return;
    await fetchNextQuestions(
      targetProject.id,
      targetProject.workspace.revision,
      targetProject.workspace,
    );
  }, [fetchNextQuestions]);

  const submitUpdate = useCallback(
    async (options?: { skipText?: boolean }) => {
      const targetProjectId = activeProjectIdRef.current;
      const targetProject = projectsStateRef.current.projects.find(
        (p) => p.id === targetProjectId,
      );
      if (!targetProject || !targetProject.workspace.analysis) return;

      const ws = targetProject.workspace;
      const analysis = ws.analysis!;
      const handles = getOrCreateRunHandles(
        runHandlesMapRef.current,
        targetProjectId,
      );
      if (handles.updateAbortController !== null) {
        return;
      }

      const rawFollowUp = options?.skipText ? '' : ws.composerText;
      const trimmedText = rawFollowUp.trim();
      const stagedSelections = { ...ws.stagedSelections };
      const hasStaged = Object.keys(stagedSelections).length > 0;

      if (!trimmedText && !hasStaged) return;
      if (rawFollowUp.length > MAX_BRIEF_CHARS) {
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          updateError: {
            message: `Follow-up exceeds ${MAX_BRIEF_CHARS.toLocaleString('en-US')} characters. Trim it before updating.`,
            retryable: false,
          },
        }));
        return;
      }

      const startRevision = ws.revision;
      const nextSourceNumber = ws.sources.length + 1;
      const sourceId = `src-${nextSourceNumber}`;
      const now = new Date().toISOString();

      // Cancel any earlier Phase B question check before committing new facts
      if (handles.questionsAbortTimer) {
        clearTimeout(handles.questionsAbortTimer);
        handles.questionsAbortTimer = null;
      }
      handles.questionsRunId += 1;
      handles.questionsAbortController?.abort();
      handles.questionsAbortController = null;

      // Helper to commit a local or server-merged turn and kick off Phase B
      const commitMerged = async (
        sourceEntry: SourceEntry | null,
        newPiiEntries: PiiEntry[],
        shorthandSelections: ReturnType<typeof parseShorthandReplies>,
        updateDelta: UpdateResponse | null,
      ) => {
        const merged = mergeBriefTurn({
          analysis,
          stagedSelections,
          shorthandSelections:
            shorthandSelections && !shorthandSelections.ambiguous
              ? shorthandSelections.matched
              : undefined,
          updateDelta,
          dismissedGapIds: ws.dismissedGapIds,
          sourceId: sourceEntry?.id ?? null,
          turnId: `turn-${ws.turns.length + 1}`,
          now,
        });

        const nextVerificationMeta = updateDelta
          ? mergeVerificationMeta(ws.verificationMeta, updateDelta.verificationMeta)
          : undefined;
        const nextSources = sourceEntry ? [...ws.sources, sourceEntry] : ws.sources;
        const seenPlaceholders = new Set(ws.piiEntries.map((e) => e.placeholder));
        const nextPiiEntries = [
          ...ws.piiEntries,
          ...newPiiEntries.filter((e) => !seenPlaceholders.has(e.placeholder)),
        ];
        const nextRevision = startRevision + 1;

        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: targetProjectId,
            action: {
              type: 'COMMIT_UPDATE',
              payload: {
                analysis: merged.analysis,
                sourceEntry,
                newPiiEntries,
                turnRecord: merged.turnRecord,
                verificationMeta: nextVerificationMeta,
                clearDraft: true,
              },
            },
          },
        });

        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          isUpdating: false,
          updateError: null,
          lastUpdateSummary: merged.summary,
        }));

        const nextWsSnapshot: WorkspaceState = {
          ...ws,
          analysis: merged.analysis,
          sources: nextSources,
          piiEntries: nextPiiEntries,
          turns: [...ws.turns, merged.turnRecord],
          composerText: '',
          stagedSelections: {},
          revision: nextRevision,
        };

        // Keep open while pending conflicts require user resolution; otherwise run Phase B
        if ((merged.analysis.pendingConflicts?.length ?? 0) === 0) {
          await fetchNextQuestions(targetProjectId, nextRevision, nextWsSnapshot);
        } else {
          dispatchProjects({
            type: 'WORKSPACE_ACTION',
            payload: {
              projectId: targetProjectId,
              action: {
                type: 'SET_LOOP_STATUS',
                payload: { loopStatus: 'open', questionsError: null },
              },
            },
          });
        }
      };

      // Case A: Tags only -> 0ms local commit + Phase B follow-up check
      if (!trimmedText) {
        await commitMerged(null, [], null, null);
        return;
      }

      // Case B: Check unambiguous copied-order shorthand ("1B, 2A") locally first
      const shorthand = parseShorthandReplies(
        trimmedText,
        ws.copiedQuestionsSnapshot,
        analysis.questions,
      );
      if (shorthand && !shorthand.ambiguous && shorthand.matched.length > 0) {
        const piiResult = maskPii(rawFollowUp, {
          ...getMaskOptions(ws),
          existingEntries: ws.piiEntries,
        });
        const sourceEntry: SourceEntry = {
          id: sourceId,
          label: `Source ${nextSourceNumber}: Follow-up`,
          text: rawFollowUp,
          submittedAt: now,
          piiEntries: piiResult.piiEntries,
          warning: null,
        };
        await commitMerged(sourceEntry, piiResult.piiEntries, shorthand, null);
        return;
      }

      // Case C: Natural follow-up text -> POST /api/update (collision-free PII mask first!)
      const runId = ++handles.updateRunId;
      const controller = new AbortController();
      handles.updateAbortController = controller;

      const piiResult = maskPii(rawFollowUp, {
        ...getMaskOptions(ws),
        existingEntries: ws.piiEntries,
      });

      const isStale = () => {
        if (
          runId !== handles.updateRunId ||
          handles.updateAbortController !== controller
        ) {
          return true;
        }
        const liveProj = projectsStateRef.current.projects.find(
          (p) => p.id === targetProjectId,
        );
        if (!liveProj) return true;
        return liveProj.workspace.revision !== startRevision;
      };

      updateProjectRun(targetProjectId, (prev) => ({
        ...prev,
        isUpdating: true,
        updateError: null,
      }));

      handles.updateAbortTimer = setTimeout(() => {
        controller.abort();
      }, CLIENT_ABORT_MS);

      try {
        const active = activeGaps(analysis, {
          dismissedGapIds: ws.dismissedGapIds,
        });
        const activeGapIds = Array.from(
          new Set([
            ...active.missingItems.map((m) => m.id),
            ...active.ambiguousItems.map((a) => a.id),
            ...active.conflicts.map((c) => c.id),
          ]),
        ).slice(0, 80);

        const m = (val: string) => maskDynamicText(val, ws);
        const requestBody: UpdateRequest = {
          sourceId,
          rawText: piiResult.maskedText,
          piiCount: piiResult.counts.total,
          originalTextLength: rawFollowUp.length,
          openQuestions: analysis.questions
            .filter((q) => !q.dismissed && !isQuestionResolved(q))
            .slice(0, 12)
            .map((q) => ({
              id: q.id,
              rank: q.rank,
              prompt: m(q.prompt),
              linkedGapIds: q.linkedGapIds.slice(0, 16),
              options: q.options.slice(0, 6).map((opt) => ({
                id: opt.id,
                label: opt.label,
                text: m(opt.text),
              })),
            })),
          existingFields: analysis.fields.slice(0, 16).map((f) => ({
            key: f.key as FieldKey,
            label: m(f.label),
            value: f.value === null ? null : m(f.value),
            origin: f.origin,
            ...(f.currencyConfirmed !== undefined
              ? { currencyConfirmed: f.currencyConfirmed }
              : {}),
          })),
          existingChecklist: analysis.checklist.slice(0, 60).map((c) => ({
            id: c.id,
            label: m(c.label),
            status: c.status,
            ...(c.excluded !== undefined ? { excluded: c.excluded } : {}),
          })),
          activeGapIds,
        };

        const response = await fetch('/api/update', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        if (isStale()) return;

        if (!response.ok) {
          const rawErr: unknown = await response.json().catch(() => null);
          if (isStale()) return;
          const parsedErr = ApiErrorSchema.safeParse(rawErr);
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            isUpdating: false,
            updateError: {
              message: parsedErr.success
                ? parsedErr.data.error
                : 'Update failed. Your selected answers and message are still preserved.',
              retryable: parsedErr.success ? parsedErr.data.retryable : true,
            },
          }));
          return;
        }

        const rawJson: unknown = await response.json().catch(() => null);
        if (isStale()) return;

        const parsed = UpdateResponseSchema.safeParse(rawJson);
        if (!parsed.success) {
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            isUpdating: false,
            updateError: {
              message:
                'Unexpected response from /api/update. Your selected answers and message are preserved.',
              retryable: true,
            },
          }));
          return;
        }

        const allPiiEntries = [...ws.piiEntries, ...piiResult.piiEntries];
        const remappedDelta = remapUpdateResponseToOriginal(
          parsed.data,
          piiResult.piiEntries,
          allPiiEntries,
        );
        const sourceEntry: SourceEntry = {
          id: sourceId,
          label: `Source ${nextSourceNumber}: Follow-up`,
          text: rawFollowUp,
          submittedAt: now,
          piiEntries: piiResult.piiEntries,
          warning: remappedDelta.sourceWarning,
        };

        await commitMerged(sourceEntry, piiResult.piiEntries, null, remappedDelta);
      } catch (err) {
        if (isStale()) return;
        const message =
          err instanceof Error && err.name === 'AbortError'
            ? `Update timed out after ${Math.round(CLIENT_ABORT_MS / 1_000)} seconds. Your selected answers and message are preserved.`
            : 'Network error while reaching /api/update. Your selected answers and message are preserved.';
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          isUpdating: false,
          updateError: { message, retryable: true },
        }));
      } finally {
        if (
          runId === handles.updateRunId &&
          handles.updateAbortController === controller
        ) {
          if (handles.updateAbortTimer) {
            clearTimeout(handles.updateAbortTimer);
            handles.updateAbortTimer = null;
          }
          handles.updateAbortController = null;
        }
      }
    },
    [fetchNextQuestions, updateProjectRun],
  );

  const undoLastUpdate = useCallback(() => {
    const targetId = activeProjectIdRef.current;
    const targetProject = projectsStateRef.current.projects.find(
      (p) => p.id === targetId,
    );
    const undoStack = targetProject?.workspace.undoStack ?? [];
    const label = undoStack[undoStack.length - 1]?.label;
    cancelProjectMultiTurn(targetId);
    updateProjectRun(targetId, (prev) => ({
      ...prev,
      lastUpdateSummary: label ? `Undid: ${label}` : 'Reverted last change.',
      updateError: null,
    }));
    dispatchProjects({
      type: 'WORKSPACE_ACTION',
      payload: {
        projectId: targetId,
        action: { type: 'UNDO_LAST_UPDATE' },
      },
    });
  }, [cancelProjectMultiTurn, updateProjectRun]);

  const redoLastUpdate = useCallback(() => {
    const targetId = activeProjectIdRef.current;
    const targetProject = projectsStateRef.current.projects.find(
      (p) => p.id === targetId,
    );
    const redoStack = targetProject?.workspace.redoStack ?? [];
    const label = redoStack[redoStack.length - 1]?.label;
    cancelProjectMultiTurn(targetId);
    updateProjectRun(targetId, (prev) => ({
      ...prev,
      lastUpdateSummary: label ? `Redid: ${label}` : 'Reapplied change.',
      updateError: null,
    }));
    dispatchProjects({
      type: 'WORKSPACE_ACTION',
      payload: {
        projectId: targetId,
        action: { type: 'REDO_LAST_UPDATE' },
      },
    });
  }, [cancelProjectMultiTurn, updateProjectRun]);

  const dismissUpdateError = useCallback(() => {
    updateProjectRun(activeProjectIdRef.current, (prev) => ({
      ...prev,
      updateError: null,
    }));
  }, [updateProjectRun]);

  const handleCancelAnalyze = useCallback(
    (projectId?: string) => {
      const targetId = projectId ?? activeProjectIdRef.current;
      const handles = runHandlesMapRef.current.get(targetId);
      if (handles) {
        handles.analyzeRunId += 1;
        clearProjectAnalyzeTimers(targetId);
        handles.abortController?.abort();
        handles.abortController = null;
      }
      updateProjectRun(targetId, (prev) =>
        prev.isAnalyzing ? { ...prev, isAnalyzing: false } : prev,
      );
    },
    [clearProjectAnalyzeTimers, updateProjectRun],
  );

  const createNewProject = useCallback(() => {
    dispatchProjects({ type: 'CREATE_PROJECT', payload: { reuseIfBlank: true } });
    if (pathname !== '/workspace') {
      router.push('/workspace');
    }
  }, [pathname, router]);

  const selectProject = useCallback(
    (projectId: string) => {
      dispatchProjects({ type: 'SELECT_PROJECT', payload: { projectId } });
      if (pathname !== '/workspace') {
        router.push('/workspace');
      }
    },
    [pathname, router],
  );

  const renameProject = useCallback((projectId: string, title: string) => {
    dispatchProjects({
      type: 'RENAME_PROJECT',
      payload: { projectId, title },
    });
  }, []);

  const togglePinProject = useCallback((projectId: string) => {
    dispatchProjects({
      type: 'TOGGLE_PIN_PROJECT',
      payload: { projectId },
    });
  }, []);

  const archiveProject = useCallback((projectId: string) => {
    dispatchProjects({
      type: 'ARCHIVE_PROJECT',
      payload: { projectId },
    });
  }, []);

  const unarchiveProject = useCallback(
    (projectId: string, select = false) => {
      dispatchProjects({
        type: 'UNARCHIVE_PROJECT',
        payload: { projectId, select },
      });
      if (select && pathname !== '/workspace') {
        router.push('/workspace');
      }
    },
    [pathname, router],
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      handleCancelAnalyze(projectId);
      cancelProjectMultiTurn(projectId);
      runHandlesMapRef.current.delete(projectId);
      setRunsByProjectId((prev) => {
        if (!(projectId in prev)) return prev;
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      dispatchProjects({ type: 'DELETE_PROJECT', payload: { projectId } });
    },
    [cancelProjectMultiTurn, handleCancelAnalyze],
  );

  const handleSelectSample = useCallback(
    (sampleId: string, navigate = true) => {
      const sample = getSampleById(sampleId);
      if (!sample) return;

      // Save any existing analyzed project, active run, or user-written draft intact in its own project.
      const isExistingSampleDraft = SAMPLES.some(
        (s) => s.rawText === activeProject.draftText,
      );
      const isTargetRunning = Boolean(
        runHandlesMapRef.current.get(activeProject.id)?.abortController,
      );
      const shouldPreserveActive =
        isTargetRunning ||
        state.analysis !== null ||
        activeProject.titleCustomized ||
        (activeProject.draftText.trim().length > 0 &&
          activeProject.draftText !== sample.rawText &&
          !isExistingSampleDraft);

      if (shouldPreserveActive) {
        dispatchProjects({
          type: 'CREATE_PROJECT',
          payload: {
            draftText: sample.rawText,
            title: sample.title,
            titleCustomized: false,
            reuseIfBlank: false,
          },
        });
      } else {
        updateProjectRun(activeProject.id, (prev) => ({
          ...prev,
          analyzeError: null,
        }));
        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: activeProject.id,
            action: { type: 'RESET_TO_PASTE' },
            titleHint: sample.title,
          },
        });
        dispatchProjects({
          type: 'SET_DRAFT_TEXT',
          payload: {
            projectId: activeProject.id,
            draftText: sample.rawText,
          },
        });
      }

      if (navigate && pathname !== '/workspace') {
        router.push('/workspace');
      }
    },
    [activeProject, pathname, router, state.analysis, updateProjectRun],
  );

  const handleClearSession = useCallback(() => {
    const handlesMap = runHandlesMapRef.current;
    for (const [id] of handlesMap) {
      handleCancelAnalyze(id);
      cancelProjectMultiTurn(id);
    }
    handlesMap.clear();
    setRunsByProjectId({});
    clearProjectsState();
    dispatchProjects({ type: 'CLEAR_ALL' });
    triggerPetHop();
  }, [cancelProjectMultiTurn, handleCancelAnalyze, triggerPetHop]);

  const inWorkspace = state.analysis !== null && state.verificationMeta !== null;
  const hasAnySavedContent = useMemo(
    () => projectsState.projects.some(hasProjectContent),
    [projectsState.projects],
  );
  const isWorkspaceRoute = pathname === '/workspace';
  const isWorkspaceScrollLocked = isWorkspaceRoute;

  // Lock document scroll at lg+ during active 3-pane workspace so only panes scroll
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('workspace-scroll-lock', isWorkspaceScrollLocked);
    return () => {
      html.classList.remove('workspace-scroll-lock');
    };
  }, [isWorkspaceScrollLocked]);

  const handleStartManualBrief = useCallback(() => {
    const text = lastSubmittedText || draftText;
    const piiResult = maskPii(text, getMaskOptions(state));
    const targetProjectId = activeProject.id;

    updateProjectRun(targetProjectId, (prev) => ({
      ...prev,
      isAnalyzing: false,
      loaderState: INITIAL_LOADER_STATE,
      activeMaskedCount: piiResult.counts.total,
      analyzeError: null,
      updateError: null,
      lastUpdateSummary: null,
    }));

    dispatch({
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: text,
        analysis: {
          isProjectRequest: true,
          detectedProjectType: state.projectTypeOverride,
          spans: [],
          ambiguousItems: [],
          missingItems: [],
          fields: [],
          checklist: [],
          questions: [],
          conflicts: [],
        },
        verificationMeta: {
          totalSpans: 0,
          exactCount: 0,
          normalizedCount: 0,
          unverifiedCount: 0,
          downgradedItemIds: [],
          durationMs: 0,
          clashRuleCount: CLASH_RULE_COUNT,
        },
        source: 'fallback',
        phaseBStatus: 'skipped',
        piiEntries: piiResult.piiEntries,
        projectTypeOverride: state.projectTypeOverride,
      },
    });

    if (pathname !== '/workspace') {
      router.push('/workspace');
    }
  }, [
    activeProject.id,
    dispatch,
    draftText,
    lastSubmittedText,
    pathname,
    router,
    state,
    updateProjectRun,
  ]);

  const errorBannerNode = analyzeError ? (
    <ErrorBanner
      message={analyzeError.message}
      retryable={analyzeError.retryable}
      onRetry={() => {
        const text = lastSubmittedText || draftText;
        if (text.trim()) {
          void runLiveAnalyze(text);
        }
      }}
      onTrySample={() => {
        const first = SAMPLES[0];
        if (first) handleSelectSample(first.id);
      }}
      onStartManual={handleStartManualBrief}
      onDismiss={() =>
        updateProjectRun(activeProject.id, (prev) => ({
          ...prev,
          analyzeError: null,
        }))
      }
    />
  ) : null;

  const contextValue: WorkspaceContextValue = useMemo(
    () => ({
      state,
      dispatch,
      projects: projectsState.projects,
      activeProject,
      activeProjectId: activeProject.id,
      sidebarOpen: projectsState.sidebarOpen,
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
      isUpdating,
      analyzingStageById,
      loaderState,
      activeMaskedCount,
      analyzeError,
      updateError,
      lastUpdateSummary,
      errorBannerNode,
      runLiveAnalyze,
      submitUpdate,
      retryQuestions,
      undoLastUpdate,
      redoLastUpdate,
      dismissUpdateError,
      handleCancelAnalyze,
      handleSelectSample,
      handleClearSession,
    }),
    [
      state,
      dispatch,
      projectsState.projects,
      projectsState.sidebarOpen,
      activeProject,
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
      isUpdating,
      analyzingStageById,
      loaderState,
      activeMaskedCount,
      analyzeError,
      updateError,
      lastUpdateSummary,
      errorBannerNode,
      runLiveAnalyze,
      submitUpdate,
      retryQuestions,
      undoLastUpdate,
      redoLastUpdate,
      dismissUpdateError,
      handleCancelAnalyze,
      handleSelectSample,
      handleClearSession,
    ],
  );

  const petSignals = useMemo<PetExternalSignals>(() => {
    // Only reflect active project state inside /workspace so a "not a brief"
    // or error project never leaks its mood onto /, /privacy, or /404.
    if (!isWorkspaceRoute) {
      return {
        isOverCap: false,
        hasError: false,
        isAnalyzing: false,
        loaderStage: null,
        isProjectRequest: null,
        conflictCount: 0,
        unverifiedCount: 0,
      };
    }
    return {
      isOverCap: draftText.length > MAX_BRIEF_CHARS,
      hasError: analyzeError !== null,
      isAnalyzing,
      loaderStage: isAnalyzing ? loaderState.stage : null,
      isProjectRequest: state.analysis ? state.analysis.isProjectRequest : null,
      conflictCount: state.analysis?.conflicts.length ?? 0,
      unverifiedCount: state.verificationMeta?.unverifiedCount ?? 0,
    };
  }, [
    isWorkspaceRoute,
    draftText.length,
    analyzeError,
    isAnalyzing,
    loaderState.stage,
    state.analysis,
    state.verificationMeta?.unverifiedCount,
  ]);

  return (
    <WorkspaceContext.Provider value={contextValue}>
      <PetProvider signals={petSignals} modalOpen={false}>
        <PetHopBridge hopNonce={petHopNonce} />
        <div
          className={`flex min-h-screen flex-col bg-void text-ink ${
            pathname !== '/' && !isWorkspaceRoute ? 'pt-16' : ''
          } ${
            isWorkspaceScrollLocked
              ? 'lg:h-dvh lg:min-h-0 lg:overflow-clip'
              : ''
          }`.trim()}
        >
          {!isWorkspaceRoute && (
            <AppHeader
              piiEnabled={state.piiEnabled}
              onTogglePii={(enabled) =>
                dispatch({ type: 'SET_PII_ENABLED', payload: { enabled } })
              }
              maskUrls={state.maskUrls}
              onToggleMaskUrls={(enabled) =>
                dispatch({ type: 'SET_MASK_URLS', payload: { enabled } })
              }
              onClearSession={hasAnySavedContent ? handleClearSession : undefined}
            />
          )}

          {children}
        </div>
        <PetOverlay />
      </PetProvider>
    </WorkspaceContext.Provider>
  );
}
