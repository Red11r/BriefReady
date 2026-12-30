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
import { CLIENT_ABORT_MS, MAX_BRIEF_CHARS } from '@/lib/constants';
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
import { computeReadiness } from '@/lib/readiness';
import { getSampleById, SAMPLES } from '@/lib/samples';
import {
  clearProjectsState,
  createInitialProjectsState,
  getActiveProject,
  hasProjectContent,
  isProjectBlank,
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

const PHASE_B_PLACEHOLDER_TOKEN = /\[(?:EMAIL|PHONE|URL|NAME)_\d+\]/g;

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
    fields: BriefAnalysis['fields'];
    checklist: BriefAnalysis['checklist'];
    missingItems: BriefAnalysis['missingItems'];
    ambiguousItems: BriefAnalysis['ambiguousItems'];
    conflicts: BriefAnalysis['conflicts'];
  };
  restoreEntries: PiiEntry[];
} {
  if (!piiEnabled) {
    return {
      body: {
        projectType,
        fields: analysis.fields.map((field) => ({ ...field, value: null })),
        checklist: analysis.checklist,
        missingItems: analysis.missingItems,
        ambiguousItems: analysis.ambiguousItems,
        conflicts: analysis.conflicts.map((conflict) => ({
          ...conflict,
          rawClaims: [],
        })),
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
      fields: analysis.fields.map((field) => ({
        ...field,
        label: maskText(field.label),
        value: null,
      })),
      checklist: analysis.checklist.map((item) => ({
        ...item,
        label: maskText(item.label),
      })),
      missingItems: analysis.missingItems.map((item) => ({
        ...item,
        label: maskText(item.label),
        reason: maskText(item.reason),
      })),
      ambiguousItems: analysis.ambiguousItems.map((item) => ({
        ...item,
        term: maskText(item.term),
        reason: maskText(item.reason),
      })),
      conflicts: analysis.conflicts.map((conflict) => ({
        ...conflict,
        title: maskText(conflict.title),
        summary: maskText(conflict.summary),
        rawClaims: [],
      })),
    },
    restoreEntries,
  };
}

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
  loaderState: LoaderState;
  activeMaskedCount: number;
  analyzeError: AnalyzeErrorState | null;
  errorBannerNode: ReactNode;
  isRetryingQuestions: boolean;
  retryError: string | null;
  runLiveAnalyze: (textToAnalyze: string) => Promise<void>;
  handleCancelAnalyze: () => void;
  handleSelectSample: (sampleId: string, navigate?: boolean) => void;
  handleBackToLanding: () => void;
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
        action.type === 'RESOLVE_QUESTION'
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

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [loaderState, setLoaderState] = useState<LoaderState>(
    INITIAL_LOADER_STATE,
  );
  const analyzeRunIdRef = useRef(0);
  const [activeMaskedCount, setActiveMaskedCount] = useState(0);
  const [analyzeError, setAnalyzeError] = useState<AnalyzeErrorState | null>(
    null,
  );
  const [lastSubmittedText, setLastSubmittedText] = useState('');

  const [isRetryingQuestions, setIsRetryingQuestions] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stageTimersRef = useRef(
    new Map<ReturnType<typeof setTimeout>, () => void>(),
  );
  const abortTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAbortRef = useRef<AbortController | null>(null);
  const retryRequestIdRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAnalyzeTimers = useCallback(() => {
    for (const [timer, resolve] of stageTimersRef.current) {
      clearTimeout(timer);
      resolve();
    }
    stageTimersRef.current.clear();
    if (abortTimerRef.current) {
      clearTimeout(abortTimerRef.current);
      abortTimerRef.current = null;
    }
  }, []);

  const stopRetryRequest = useCallback(() => {
    retryRequestIdRef.current += 1;
    retryAbortRef.current?.abort();
    retryAbortRef.current = null;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const cancelRetryQuestions = useCallback(() => {
    stopRetryRequest();
    setIsRetryingQuestions(false);
  }, [stopRetryRequest]);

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
    return () => {
      analyzeRunIdRef.current += 1;
      clearAnalyzeTimers();
      abortRef.current?.abort();
      abortRef.current = null;
      stopRetryRequest();
    };
  }, [clearAnalyzeTimers, stopRetryRequest]);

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

      const runId = ++analyzeRunIdRef.current;
      cancelRetryQuestions();
      clearAnalyzeTimers();
      abortRef.current?.abort();

      const controller = new AbortController();
      abortRef.current = controller;

      setAnalyzeError(null);
      setRetryError(null);
      setLastSubmittedText(textToAnalyze);
      setLoaderState(INITIAL_LOADER_STATE);
      setIsAnalyzing(true);

      if (pathname !== '/workspace') {
        router.push('/workspace');
      }

      // Client-side PII masking MUST run strictly before fetch('/api/analyze')
      const piiResult = maskPii(textToAnalyze, {
        maskEmails: state.piiEnabled,
        maskPhones: state.piiEnabled,
        maskUrls: state.piiEnabled && state.maskUrls,
        maskNames: state.piiEnabled && state.maskNames,
      });
      setActiveMaskedCount(piiResult.counts.total);

      abortTimerRef.current = setTimeout(() => {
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
        runId !== analyzeRunIdRef.current || abortRef.current !== controller;

      const sleep = (ms: number) =>
        new Promise<void>((resolve) => {
          if (ms <= 0) {
            resolve();
            return;
          }
          const id = setTimeout(() => {
            stageTimersRef.current.delete(id);
            resolve();
          }, ms);
          stageTimersRef.current.set(id, resolve);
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
        setLoaderState((prev) => ({ ...prev, ...patch, stage: nextStage }));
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
          setAnalyzeError({
            message: parsedError.success
              ? parsedError.data.error
              : 'Analysis failed. Please retry, try a sample, or continue with a manual brief.',
            retryable: parsedError.success ? parsedError.data.retryable : true,
          });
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
          setAnalyzeError({
            message: parsedErr.success
              ? parsedErr.data.error
              : 'Analysis failed. Please retry, try a sample, or continue with a manual brief.',
            retryable: parsedErr.success ? parsedErr.data.retryable : true,
          });
          return;
        }

        const parsed = AnalyzeResponseSchema.safeParse(resultData);
        if (!parsed.success) {
          setAnalyzeError({
            message:
              'Received an unexpected response format from the analysis API. Please retry.',
            retryable: true,
          });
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
          if (abortTimerRef.current) {
            clearTimeout(abortTimerRef.current);
            abortTimerRef.current = null;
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

          if (parsed.data.analysis.isProjectRequest) {
            triggerPetHop();
          }

          const holdMs = parsed.data.analysis.isProjectRequest
            ? DONE_HOLD_MS
            : NON_PROJECT_HOLD_MS;
          const exitFadeMs = 220;
          await sleep(Math.max(0, holdMs - exitFadeMs));
          if (isStale()) return;

          setLoaderState((prev) => ({ ...prev, isExiting: true }));
          await sleep(exitFadeMs);
        } else if (parsed.data.analysis.isProjectRequest) {
          triggerPetHop();
        }
      } catch (err) {
        if (isStale()) return;
        if (err instanceof Error && err.name === 'AbortError') {
          setAnalyzeError({
            message:
              'Analysis timed out after 24 seconds. Please retry, shorten the brief, or continue manually.',
            retryable: true,
          });
          return;
        }
        setAnalyzeError({
          message:
            'Network error while reaching /api/analyze. Check your connection and retry.',
          retryable: true,
        });
      } finally {
        if (!isStale()) {
          abortRef.current = null;
          clearAnalyzeTimers();
          setIsAnalyzing(false);
        }
      }
    },
    [
      activeProject.id,
      cancelRetryQuestions,
      clearAnalyzeTimers,
      pathname,
      router,
      state.maskNames,
      state.maskUrls,
      state.piiEnabled,
      state.projectTypeOverride,
      triggerPetHop,
    ],
  );

  const handleCancelAnalyze = useCallback(() => {
    analyzeRunIdRef.current += 1;
    clearAnalyzeTimers();
    abortRef.current?.abort();
    abortRef.current = null;
    setIsAnalyzing(false);
  }, [clearAnalyzeTimers]);

  const createNewProject = useCallback(() => {
    handleCancelAnalyze();
    cancelRetryQuestions();
    setAnalyzeError(null);
    setRetryError(null);
    setLastSubmittedText('');
    dispatchProjects({ type: 'CREATE_PROJECT', payload: { reuseIfBlank: true } });
    if (pathname !== '/workspace') {
      router.push('/workspace');
    }
  }, [cancelRetryQuestions, handleCancelAnalyze, pathname, router]);

  const selectProject = useCallback(
    (projectId: string) => {
      handleCancelAnalyze();
      cancelRetryQuestions();
      setAnalyzeError(null);
      setRetryError(null);
      setLastSubmittedText('');
      dispatchProjects({ type: 'SELECT_PROJECT', payload: { projectId } });
      if (pathname !== '/workspace') {
        router.push('/workspace');
      }
    },
    [cancelRetryQuestions, handleCancelAnalyze, pathname, router],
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

  const archiveProject = useCallback(
    (projectId: string) => {
      if (projectId === activeProject.id) {
        handleCancelAnalyze();
        cancelRetryQuestions();
        setAnalyzeError(null);
        setRetryError(null);
        setLastSubmittedText('');
      }
      dispatchProjects({
        type: 'ARCHIVE_PROJECT',
        payload: { projectId },
      });
    },
    [activeProject.id, cancelRetryQuestions, handleCancelAnalyze],
  );

  const unarchiveProject = useCallback(
    (projectId: string, select = false) => {
      if (select) {
        handleCancelAnalyze();
        cancelRetryQuestions();
        setAnalyzeError(null);
        setRetryError(null);
        setLastSubmittedText('');
      }
      dispatchProjects({
        type: 'UNARCHIVE_PROJECT',
        payload: { projectId, select },
      });
      if (select && pathname !== '/workspace') {
        router.push('/workspace');
      }
    },
    [cancelRetryQuestions, handleCancelAnalyze, pathname, router],
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      if (projectId === activeProject.id) {
        handleCancelAnalyze();
        cancelRetryQuestions();
        setAnalyzeError(null);
        setRetryError(null);
        setLastSubmittedText('');
      }
      dispatchProjects({ type: 'DELETE_PROJECT', payload: { projectId } });
    },
    [activeProject.id, cancelRetryQuestions, handleCancelAnalyze],
  );

  const handleSelectSample = useCallback(
    (sampleId: string, navigate = true) => {
      const sample = getSampleById(sampleId);
      if (!sample) return;

      handleCancelAnalyze();
      cancelRetryQuestions();
      setAnalyzeError(null);
      setRetryError(null);

      // Save any existing analyzed project or user-written draft intact by opening a new project for the sample.
      const isExistingSampleDraft = SAMPLES.some(
        (s) => s.rawText === activeProject.draftText,
      );
      const shouldPreserveActive =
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
    [
      activeProject,
      cancelRetryQuestions,
      handleCancelAnalyze,
      pathname,
      router,
      state.analysis,
    ],
  );

  const handleBackToLanding = useCallback(() => {
    handleCancelAnalyze();
    cancelRetryQuestions();
    setExportOpen(false);
    setAnalyzeError(null);
    setRetryError(null);
    router.push('/');
  }, [cancelRetryQuestions, handleCancelAnalyze, router]);

  const handleClearSession = useCallback(() => {
    handleCancelAnalyze();
    cancelRetryQuestions();
    setExportOpen(false);
    setAnalyzeError(null);
    setRetryError(null);
    setLastSubmittedText('');
    setActiveMaskedCount(0);
    clearProjectsState();
    dispatchProjects({ type: 'CLEAR_ALL' });
    triggerPetHop();
  }, [cancelRetryQuestions, handleCancelAnalyze, triggerPetHop]);

  const handleRetryQuestions = useCallback(async () => {
    if (!state.analysis || retryAbortRef.current) return;
    const targetProjectId = activeProject.id;
    const requestId = ++retryRequestIdRef.current;

    const controller = new AbortController();
    retryAbortRef.current = controller;
    retryTimerRef.current = setTimeout(
      () => controller.abort(),
      CLIENT_ABORT_MS,
    );

    setIsRetryingQuestions(true);
    setRetryError(null);

    try {
      // Strictly send verified structured gaps only — NO rawText, NO spans,
      // NO field values, NO raw conflict claims, and re-masked outgoing text.
      const { body, restoreEntries } = buildPhaseBRetryPayload(
        state.analysis,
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
      if (requestId !== retryRequestIdRef.current) return;
      if (!response.ok) {
        const parsedError = ApiErrorSchema.safeParse(rawJson);
        setRetryError(
          parsedError.success
            ? parsedError.data.error
            : 'Could not regenerate questions. Please try again.',
        );
        return;
      }

      const parsed = QuestionsResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        setRetryError('Received invalid questions response. Please retry.');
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

      dispatchProjects({
        type: 'WORKSPACE_ACTION',
        payload: {
          projectId: targetProjectId,
          action: {
            type: 'MERGE_PHASE_B',
            payload: {
              questions: restoredQuestions,
              phaseBStatus: parsed.data.phaseBStatus,
            },
          },
        },
      });
    } catch (err) {
      if (requestId !== retryRequestIdRef.current) return;
      if (err instanceof Error && err.name === 'AbortError') {
        setRetryError('Questions retry timed out. Please try again.');
      } else {
        setRetryError('Network error while retrying questions.');
      }
    } finally {
      if (requestId === retryRequestIdRef.current) {
        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
        retryAbortRef.current = null;
        setIsRetryingQuestions(false);
      }
    }
  }, [
    activeProject.id,
    effectiveProjectType,
    state.analysis,
    state.maskNames,
    state.maskUrls,
    state.piiEnabled,
  ]);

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
      onDismiss={() => setAnalyzeError(null)}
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
      loaderState,
      activeMaskedCount,
      analyzeError,
      errorBannerNode,
      isRetryingQuestions,
      retryError,
      runLiveAnalyze,
      handleCancelAnalyze,
      handleSelectSample,
      handleBackToLanding,
      handleClearSession,
      handleRetryQuestions,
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
      loaderState,
      activeMaskedCount,
      analyzeError,
      errorBannerNode,
      isRetryingQuestions,
      retryError,
      runLiveAnalyze,
      handleCancelAnalyze,
      handleSelectSample,
      handleBackToLanding,
      handleClearSession,
      handleRetryQuestions,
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
          />
        </div>
        <PetOverlay />
      </PetProvider>
    </WorkspaceContext.Provider>
  );
}
