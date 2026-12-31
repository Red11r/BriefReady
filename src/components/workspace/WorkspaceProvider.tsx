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
import { BriefExportDrawer } from '@/components/export/BriefExportDrawer';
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
  CLIENT_ABORT_MS,
  MAX_BRIEF_CHARS,
  PII_PLACEHOLDER_PATTERN,
  SERVER_BUDGET_MS,
} from '@/lib/constants';
import {
  AnalyzeResponseSchema,
  ApiErrorSchema,
  QuestionsResponseSchema,
  type AnalyzePhaseEvent,
  type AnalyzeResponse,
  type ApiError,
  type BriefAnalysis,
  type ProjectType,
} from '@/lib/contracts';
import { serializeBriefExport } from '@/lib/graph';
import {
  maskPii,
  remapAnalysisToOriginal,
  restorePlaceholders,
  type PiiEntry,
} from '@/lib/pii';
import { computeReadiness, hasUnresolvedGaps, remainingSlots, uncoveredGaps } from '@/lib/readiness';
import { prepareUpdate } from '@/lib/brief-draft';
import { applyUpdate } from '@/lib/apply-update';
import { UpdateResponseSchema } from '@/lib/update-contracts';
import { getSampleById, SAMPLES } from '@/lib/samples';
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

interface ProjectRunState {
  isAnalyzing: boolean;
  loaderState: LoaderState;
  activeMaskedCount: number;
  analyzeError: AnalyzeErrorState | null;
  lastSubmittedText: string;
  isRetryingQuestions: boolean;
  retryError: string | null;
  isUpdating: boolean;
  updateError: string | null;
}

const DEFAULT_PROJECT_RUN_STATE: ProjectRunState = {
  isAnalyzing: false,
  loaderState: INITIAL_LOADER_STATE,
  activeMaskedCount: 0,
  analyzeError: null,
  lastSubmittedText: '',
  isRetryingQuestions: false,
  retryError: null,
  isUpdating: false,
  updateError: null,
};

interface ProjectRunHandles {
  analyzeRunId: number;
  abortController: AbortController | null;
  stageTimers: Map<ReturnType<typeof setTimeout>, () => void>;
  abortTimer: ReturnType<typeof setTimeout> | null;
  retryAbortController: AbortController | null;
  retryRequestId: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  updateAbortController: AbortController | null;
  updateRequestId: number;
  updateTimer: ReturnType<typeof setTimeout> | null;
  updateRevision: number | null;
}

function getOrCreateRunHandles(
  map: Map<string, ProjectRunHandles>,
  projectId: string,
): ProjectRunHandles {
  let handles = map.get(projectId);
  if (!handles) {
    handles = {
      analyzeRunId: 0,
      abortController: null,
      stageTimers: new Map(),
      abortTimer: null,
      retryAbortController: null,
      retryRequestId: 0,
      retryTimer: null,
      updateAbortController: null,
      updateRequestId: 0,
      updateTimer: null,
      updateRevision: null,
    };
    map.set(projectId, handles);
  }
  return handles;
}

const PHASE_B_PLACEHOLDER_TOKEN = new RegExp(
  PII_PLACEHOLDER_PATTERN.source,
  'g',
);

const PII_PREFIX_BY_KIND: Record<PiiEntry['kind'], string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  url: 'URL',
  name: 'NAME',
};

function buildPhaseBRetryPayload(
  analysis: BriefAnalysis,
  projectType: ProjectType | null,
  piiEnabled: boolean,
  maskUrls: boolean,
  maskNames: boolean,
): {
  body: {
    projectType: ProjectType | null;
    fields: Array<Omit<BriefAnalysis['fields'][number], 'value'> & { hasValue: boolean }>;
    checklist: BriefAnalysis['checklist'];
    missingItems: BriefAnalysis['missingItems'];
    ambiguousItems: BriefAnalysis['ambiguousItems'];
    conflicts: Array<Omit<BriefAnalysis['conflicts'][number], 'rawClaims'>>;
  };
  restoreEntries: PiiEntry[];
} {
  if (!piiEnabled) {
    return {
      body: {
        projectType,
        fields: analysis.fields.map(({ value, ...field }) => ({
          ...field,
          hasValue: typeof value === 'string' && value.trim().length > 0,
        })),
        checklist: analysis.checklist,
        missingItems: analysis.missingItems,
        ambiguousItems: analysis.ambiguousItems,
        conflicts: analysis.conflicts.map(({ rawClaims: _rawClaims, ...conflict }) => {
          void _rawClaims;
          return conflict;
        }),
      },
      restoreEntries: [],
    };
  }

  const maskOpts = {
    maskEmails: true,
    maskPhones: true,
    maskUrls,
    maskNames,
  };

  const existingTokens = new Set<string>();
  const collectTokens = (text: string) => {
    for (const match of text.matchAll(PHASE_B_PLACEHOLDER_TOKEN)) {
      existingTokens.add(match[0]);
    }
  };

  for (const field of analysis.fields) collectTokens(field.label);
  for (const item of analysis.checklist) collectTokens(item.label);
  for (const item of analysis.missingItems) {
    collectTokens(item.label);
    collectTokens(item.reason);
  }
  for (const item of analysis.ambiguousItems) {
    collectTokens(item.term);
    collectTokens(item.reason);
  }
  for (const conflict of analysis.conflicts) {
    collectTokens(conflict.title);
    collectTokens(conflict.summary);
  }

  const counters: Record<PiiEntry['kind'], number> = {
    email: 0,
    phone: 0,
    url: 0,
    name: 0,
  };
  const originalToPlaceholder = new Map<string, string>();
  const restoreEntries: PiiEntry[] = [];

  const maskText = (text: string): string => {
    const result = maskPii(text, maskOpts);
    if (result.piiEntries.length === 0) return text;
    const localMap = new Map<string, string>();
    for (const entry of result.piiEntries) {
      let placeholder = originalToPlaceholder.get(entry.original);
      if (!placeholder) {
        do {
          counters[entry.kind] += 1;
          placeholder = `[${PII_PREFIX_BY_KIND[entry.kind]}_${counters[entry.kind]}]`;
        } while (existingTokens.has(placeholder));
        existingTokens.add(placeholder);
        originalToPlaceholder.set(entry.original, placeholder);
        restoreEntries.push({
          ...entry,
          id: `retry-${entry.kind}-${counters[entry.kind]}`,
          placeholder,
        });
      }
      localMap.set(entry.placeholder, placeholder);
    }
    return result.maskedText.replace(
      PHASE_B_PLACEHOLDER_TOKEN,
      (token) => localMap.get(token) ?? token,
    );
  };

  return {
    body: {
      projectType,
      fields: analysis.fields.map(({ value, ...field }) => ({
        ...field,
        label: maskText(field.label),
        hasValue: typeof value === 'string' && value.trim().length > 0,
      })),
      checklist: analysis.checklist.map((item) => ({
        ...item,
        category: maskText(item.category),
        label: maskText(item.label),
      })),
      missingItems: analysis.missingItems.map((item) => ({
        ...item,
        label: maskText(item.label),
        field: maskText(item.field),
        reason: maskText(item.reason),
      })),
      ambiguousItems: analysis.ambiguousItems.map((item) => ({
        ...item,
        term: maskText(item.term),
        reason: maskText(item.reason),
      })),
      conflicts: analysis.conflicts.map(({ rawClaims: _rawClaims, ...conflict }) => {
        void _rawClaims;
        return {
          ...conflict,
          title: maskText(conflict.title),
          summary: maskText(conflict.summary),
        };
      }),
    },
    restoreEntries,
  };
}

export interface BriefUpdatesController {
  pending: boolean;
  error: string | null;
  submit: (selectionsOnly?: boolean) => Promise<void>;
  cancel: () => void;
  clearError: () => void;
  undo: () => void;
  resolveConflict: (conflictId: string, choice: 'keep' | 'use_incoming') => void;
}

export interface WorkspaceContextValue {
  updates: BriefUpdatesController;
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
  analyzingStageById: Record<string, AnalysisStage>;
  loaderState: LoaderState;
  activeMaskedCount: number;
  analyzeError: AnalyzeErrorState | null;
  errorBannerNode: ReactNode;
  isRetryingQuestions: boolean;
  retryError: string | null;
  runLiveAnalyze: (textToAnalyze: string) => Promise<void>;
  handleCancelAnalyze: (projectId?: string) => void;
  handleSelectSample: (sampleId: string, navigate?: boolean) => void;
  handleClearSession: () => void;
  handleRetryQuestions: () => Promise<void>;
  openExport: () => void;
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

  const dispatch = useCallback(
    (action: WorkspaceAction) => {
      dispatchProjects({
        type: 'WORKSPACE_ACTION',
        payload: { projectId: activeProject.id, action },
      });
      if (
        action.type === 'EDIT_FIELD' ||
        action.type === 'OVERRIDE_STATUS' ||
        action.type === 'COMMIT_UPDATE' ||
        action.type === 'RESOLVE_PENDING_CONFLICT'
      ) {
        triggerPetHop();
      }
    },
    [activeProject.id, triggerPetHop],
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

  const [exportOpen, setExportOpen] = useState(false);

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

  const stopProjectRetryRequest = useCallback((projectId: string) => {
    const handles = runHandlesMapRef.current.get(projectId);
    if (!handles) return;
    handles.retryRequestId += 1;
    handles.retryAbortController?.abort();
    handles.retryAbortController = null;
    if (handles.retryTimer) {
      clearTimeout(handles.retryTimer);
      handles.retryTimer = null;
    }
  }, []);

  const cancelRetryQuestions = useCallback(
    (projectId: string) => {
      stopProjectRetryRequest(projectId);
      updateProjectRun(projectId, (prev) =>
        prev.isRetryingQuestions || prev.retryError
          ? { ...prev, isRetryingQuestions: false, retryError: null }
          : prev,
      );
    },
    [stopProjectRetryRequest, updateProjectRun],
  );

  const stopProjectUpdateRequest = useCallback((projectId: string) => {
    const handles = runHandlesMapRef.current.get(projectId);
    if (!handles) return;
    handles.updateRequestId += 1;
    handles.updateRevision = null;
    handles.updateAbortController?.abort();
    handles.updateAbortController = null;
    if (handles.updateTimer) {
      clearTimeout(handles.updateTimer);
      handles.updateTimer = null;
    }
  }, []);

  const cancelProjectUpdate = useCallback(
    (projectId: string) => {
      stopProjectUpdateRequest(projectId);
      updateProjectRun(projectId, (prev) =>
        prev.isUpdating || prev.updateError
          ? { ...prev, isUpdating: false, updateError: null }
          : prev,
      );
    },
    [stopProjectUpdateRequest, updateProjectRun],
  );

  // Abort any in-flight update whose project revision changed due to edits/undo.
  useEffect(() => {
    for (const [projectId, handles] of runHandlesMapRef.current) {
      if (handles.updateAbortController === null || handles.updateRevision === null) continue;
      const project = projectsState.projects.find((p) => p.id === projectId);
      if (project?.workspace.revision === handles.updateRevision) continue;
      cancelProjectUpdate(projectId);
    }
  }, [projectsState.projects, cancelProjectUpdate]);

  const activeRun = runsByProjectId[activeProject.id] ?? DEFAULT_PROJECT_RUN_STATE;
  const {
    isAnalyzing,
    loaderState,
    activeMaskedCount,
    analyzeError,
    lastSubmittedText,
    isRetryingQuestions,
    retryError,
    isUpdating,
    updateError,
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
        for (const [timer, resolve] of handles.stageTimers) {
          clearTimeout(timer);
          resolve();
        }
        handles.stageTimers.clear();
        if (handles.abortTimer) {
          clearTimeout(handles.abortTimer);
          handles.abortTimer = null;
        }
        handles.abortController?.abort();
        handles.abortController = null;
        handles.retryRequestId += 1;
        handles.retryAbortController?.abort();
        handles.retryAbortController = null;
        if (handles.retryTimer) {
          clearTimeout(handles.retryTimer);
          handles.retryTimer = null;
        }
      }
      handlesMap.clear();
    };
  }, []);

  const effectiveProjectType =
    state.projectTypeOverride ?? state.analysis?.detectedProjectType ?? null;

  const exportData = useMemo(() => {
    if (!state.analysis || !state.verificationMeta || !state.source) {
      return null;
    }
    const readiness = computeReadiness(state.analysis, effectiveProjectType);
    return serializeBriefExport({
      analysis: state.analysis,
      verificationMeta: state.verificationMeta,
      source: state.source,
      projectType: effectiveProjectType,
      readinessScore: readiness.score,
    });
  }, [
    state.analysis,
    state.verificationMeta,
    state.source,
    effectiveProjectType,
  ]);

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
      cancelRetryQuestions(targetProjectId);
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
        loaderState: INITIAL_LOADER_STATE,
        activeMaskedCount: piiResult.counts.total,
        analyzeError: null,
        lastSubmittedText: textToAnalyze,
        isRetryingQuestions: false,
        retryError: null,
        isUpdating: false,
        updateError: null,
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
              message:
                'Analysis timed out after 24 seconds. Please retry, shorten the brief, or continue manually.',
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
      cancelRetryQuestions,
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
      cancelRetryQuestions(projectId);
      stopProjectUpdateRequest(projectId);
      runHandlesMapRef.current.delete(projectId);
      setRunsByProjectId((prev) => {
        if (!(projectId in prev)) return prev;
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      dispatchProjects({ type: 'DELETE_PROJECT', payload: { projectId } });
    },
    [cancelRetryQuestions, handleCancelAnalyze, stopProjectUpdateRequest],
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
          retryError: null,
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
      cancelRetryQuestions(id);
      stopProjectUpdateRequest(id);
    }
    handlesMap.clear();
    setRunsByProjectId({});
    setExportOpen(false);
    clearProjectsState();
    dispatchProjects({ type: 'CLEAR_ALL' });
    triggerPetHop();
  }, [cancelRetryQuestions, handleCancelAnalyze, stopProjectUpdateRequest, triggerPetHop]);

  const handleRetryQuestions = useCallback(async (
    analysis = state.analysis, revision = state.revision, deadline = Date.now() + CLIENT_ABORT_MS,
  ) => {
    if (!analysis) return;
    const gaps = uncoveredGaps(analysis);
    const slots = remainingSlots(analysis);
    if (!slots || !hasUnresolvedGaps(gaps) || deadline - Date.now() < 3000) return;
    const targetProjectId = activeProject.id;
    const handles = getOrCreateRunHandles(
      runHandlesMapRef.current,
      targetProjectId,
    );
    if (handles.retryAbortController) return;
    const requestId = ++handles.retryRequestId;

    const controller = new AbortController();
    handles.retryAbortController = controller;
    handles.retryTimer = setTimeout(
      () => controller.abort(),
      Math.max(0, deadline - Date.now()),
    );

    updateProjectRun(targetProjectId, (prev) => ({
      ...prev,
      isRetryingQuestions: true,
      retryError: null,
    }));

    try {
      // Strictly send verified structured gaps only — NO rawText, NO spans,
      // NO field values, NO raw conflict claims, and re-masked outgoing text.
      const { body, restoreEntries } = buildPhaseBRetryPayload(
        gaps,
        effectiveProjectType,
        state.piiEnabled,
        state.maskUrls,
        state.maskNames,
      );

      const response = await fetch('/api/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawJson: unknown = await response.json().catch(() => null);
      if (requestId !== handles.retryRequestId) return;
      if (!response.ok) {
        const parsedError = ApiErrorSchema.safeParse(rawJson);
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          retryError: parsedError.success
            ? parsedError.data.error
            : 'Could not regenerate questions. Please try again.',
        }));
        return;
      }

      const parsed = QuestionsResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          retryError: 'Received invalid questions response. Please retry.',
        }));
        return;
      }

      const restoredQuestions =
        restoreEntries.length > 0
          ? parsed.data.questions.map((question) => ({
              ...question,
              prompt: restorePlaceholders(question.prompt, restoreEntries),
              whyItMatters: restorePlaceholders(
                question.whyItMatters,
                restoreEntries,
              ),
              resolvedValue:
                question.resolvedValue === null
                  ? null
                  : restorePlaceholders(question.resolvedValue, restoreEntries),
              options: question.options.map((opt) => ({
                ...opt,
                text: restorePlaceholders(opt.text, restoreEntries),
                impact: restorePlaceholders(opt.impact, restoreEntries),
              })),
            }))
          : parsed.data.questions;

      // Provider question IDs often restart at q-1. Preserve all existing decisions.
      const used = new Set([...analysis.questions, ...analysis.fields, ...analysis.checklist,
        ...analysis.missingItems, ...analysis.conflicts, ...analysis.ambiguousItems].map(item => item.id));
      let rank = Math.max(0, ...analysis.questions.map(q => q.rank));
      const covered = new Set<string>();
      const questions = restoredQuestions.flatMap(q => {
        if (!q.linkedGapIds.some(id => !covered.has(id))) return [];
        q.linkedGapIds.forEach(id => covered.add(id));
        let id = q.id;
        let suffix = 0;
        while (used.has(id)) id = q.id + '-' + (++suffix);
        used.add(id);
        return [{ ...q, id, rank: ++rank }];
      }).slice(0, slots);
      dispatchProjects({
        type: 'WORKSPACE_ACTION',
        payload: {
          projectId: targetProjectId,
          action: {
            type: 'MERGE_PHASE_B',
            revision,
            payload: {
              questions,
              phaseBStatus: parsed.data.phaseBStatus,
            },
          },
        },
      });
    } catch (err) {
      if (requestId !== handles.retryRequestId) return;
      updateProjectRun(targetProjectId, (prev) => ({
        ...prev,
        retryError:
          err instanceof Error && err.name === 'AbortError'
            ? 'Questions retry timed out. Please try again.'
            : 'Network error while retrying questions.',
      }));
    } finally {
      if (requestId === handles.retryRequestId) {
        if (handles.retryTimer) {
          clearTimeout(handles.retryTimer);
          handles.retryTimer = null;
        }
        handles.retryAbortController = null;
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          isRetryingQuestions: false,
        }));
      }
    }
  }, [
    activeProject.id,
    effectiveProjectType,
    state.analysis,
    state.revision,
    state.maskNames,
    state.maskUrls,
    state.piiEnabled,
    updateProjectRun,
  ]);

  const submitUpdate = useCallback(
    async (selectionsOnly = false) => {
      const targetProjectId = activeProject.id;
      const { analysis, revision, updateDraft } = state;
      if (!analysis) return;

      const handles = getOrCreateRunHandles(runHandlesMapRef.current, targetProjectId);
      if (handles.updateAbortController) return;

      const text = selectionsOnly ? '' : updateDraft.text.trim();
      const hasTags = Object.keys(updateDraft.choices).length > 0;
      if (!text && !hasTags) return;

      if (text && state.sources.at(-1)?.text === text && !hasTags) {
        updateProjectRun(targetProjectId, (prev) => ({
          ...prev,
          isUpdating: false,
          updateError: 'This message is already in the brief.',
        }));
        return;
      }

      const controller = new AbortController();
      const deadline = Date.now() + SERVER_BUDGET_MS;
      const requestId = handles.updateRequestId + 1;
      handles.updateRequestId = requestId;
      handles.updateAbortController = controller;
      handles.updateRevision = revision;
      handles.updateTimer = setTimeout(() => controller.abort(), CLIENT_ABORT_MS);

      cancelRetryQuestions(targetProjectId);
      updateProjectRun(targetProjectId, (prev) => ({
        ...prev,
        isUpdating: true,
        updateError: null,
      }));

      let error: string | null = null;
      try {
        let changes: ReturnType<typeof UpdateResponseSchema.parse>['changes'] = [];
        let needsReview: ReturnType<typeof UpdateResponseSchema.parse>['needsReview'] = [];
        let newMissing: ReturnType<typeof UpdateResponseSchema.parse>['newMissing'] = [];
        let entries: PiiEntry[] = [];

        if (text) {
          const { body, piiEntries, ids } = prepareUpdate(
            analysis,
            text,
            {
              maskEmails: state.piiEnabled,
              maskPhones: state.piiEnabled,
              maskUrls: state.piiEnabled && state.maskUrls,
              maskNames: state.piiEnabled && state.maskNames,
              existingEntries: state.piiEntries,
            },
            effectiveProjectType,
          );
          entries = piiEntries;
          const response = await fetch('/api/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          const data: unknown = await response.json();
          if (!response.ok) {
            error = ApiErrorSchema.safeParse(data).data?.error ?? 'Update failed. Please retry.';
            return;
          }
          const parsed = UpdateResponseSchema.parse(data);
          changes = parsed.changes.map((change) => ({
            ...change,
            targets: change.targets.flatMap((ref) => ids.get(ref) ?? []),
          }));
          needsReview = parsed.needsReview;
          newMissing = parsed.newMissing;

          if (!hasTags && !changes.length && !needsReview.length && !newMissing.length) {
            error = 'No clear update found. Add a little more detail and try again.';
            return;
          }
        }

        if (controller.signal.aborted || handles.updateRequestId !== requestId) return;

        const result = applyUpdate(state, {
          changes,
          needsReview,
          newMissing,
          entries,
          selectionsOnly,
          now: new Date().toISOString(),
        });
        if (!result) {
          error = 'No new decisions found. Your draft is still here.';
          return;
        }
        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: targetProjectId,
            action: { type: 'COMMIT_UPDATE', result, revision },
          },
        });
        triggerPetHop();
        void handleRetryQuestions(result.analysis, revision + 1, deadline);
      } catch {
        if (handles.updateRequestId === requestId) {
          error = controller.signal.aborted
            ? 'Update timed out. Your draft is saved.'
            : 'Update failed. Your draft is saved. Try again.';
        }
      } finally {
        if (handles.updateRequestId === requestId) {
          if (handles.updateTimer) {
            clearTimeout(handles.updateTimer);
            handles.updateTimer = null;
          }
          handles.updateAbortController = null;
          handles.updateRevision = null;
          updateProjectRun(targetProjectId, (prev) => ({
            ...prev,
            isUpdating: false,
            updateError: error,
          }));
        }
      }
    },
    [
      activeProject.id,
      cancelRetryQuestions,
      effectiveProjectType,
      handleRetryQuestions,
      state,
      triggerPetHop,
      updateProjectRun,
    ],
  );

  const updates = useMemo<BriefUpdatesController>(
    () => ({
      pending: isUpdating,
      error: updateError,
      submit: submitUpdate,
      cancel: () => cancelProjectUpdate(activeProject.id),
      clearError: () => {
        if (updateError) {
          updateProjectRun(activeProject.id, (prev) => ({
            ...prev,
            updateError: null,
          }));
        }
      },
      undo: () => {
        cancelProjectUpdate(activeProject.id);
        cancelRetryQuestions(activeProject.id);
        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: activeProject.id,
            action: { type: 'UNDO_UPDATE' },
          },
        });
      },
      resolveConflict: (conflictId, choice) => {
        dispatchProjects({
          type: 'WORKSPACE_ACTION',
          payload: {
            projectId: activeProject.id,
            action: {
              type: 'RESOLVE_PENDING_CONFLICT',
              payload: { conflictId, choice },
            },
          },
        });
        triggerPetHop();
      },
    }),
    [
      activeProject.id,
      cancelProjectUpdate,
      cancelRetryQuestions,
      isUpdating,
      submitUpdate,
      triggerPetHop,
      updateError,
      updateProjectRun,
    ],
  );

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
      updates,
      openExport: () => setExportOpen(true),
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
      updates,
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
      <PetProvider signals={petSignals} modalOpen={exportOpen}>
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

          <BriefExportDrawer
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            exportData={exportData}
            analysis={state.analysis}
          />
        </div>
        <PetOverlay />
      </PetProvider>
    </WorkspaceContext.Provider>
  );
}
