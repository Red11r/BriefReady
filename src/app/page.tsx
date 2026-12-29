'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BriefExportDrawer } from '@/components/export/BriefExportDrawer';
import { AiDisclosureModal } from '@/components/header/AiDisclosureModal';
import { AppHeader } from '@/components/header/AppHeader';
import { LandingView } from '@/components/landing/LandingView';
import { ErrorBanner } from '@/components/workspace/ErrorBanner';
import { NonProjectState } from '@/components/workspace/NonProjectState';
import { StagedLoader } from '@/components/workspace/StagedLoader';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import { CLIENT_ABORT_MS, MAX_BRIEF_CHARS } from '@/lib/constants';
import {
  AnalyzeResponseSchema,
  ApiErrorSchema,
  QuestionsResponseSchema,
  type BriefAnalysis,
  type FieldKey,
  type ProjectType,
  type Severity,
  type VerificationMeta,
} from '@/lib/contracts';
import { serializeBriefExport } from '@/lib/graph';
import { maskPii, remapAnalysisToOriginal, restorePlaceholders, type PiiEntry } from '@/lib/pii';
import { computeReadiness } from '@/lib/readiness';
import { getSampleById, SAMPLES } from '@/lib/samples';
import {
  clearSessionState,
  INITIAL_WORKSPACE_STATE,
  loadSessionState,
  saveSessionState,
  workspaceReducer,
  type WorkspaceAction,
  type WorkspaceState,
} from '@/lib/state';

type PageAction =
  | WorkspaceAction
  | { type: '__HYDRATE__'; state: WorkspaceState };

function pageReducer(state: WorkspaceState, action: PageAction): WorkspaceState {
  if (action.type === '__HYDRATE__') {
    return action.state;
  }
  return workspaceReducer(state, action);
}

interface AnalyzeErrorState {
  message: string;
  retryable: boolean;
}

const MANUAL_FIELDS: ReadonlyArray<{
  key: FieldKey;
  label: string;
  reason: string;
  severity: Severity;
}> = [
  {
    key: 'goal',
    label: 'Project Goal',
    reason: 'Enter the primary outcome this project should achieve.',
    severity: 'blocker',
  },
  {
    key: 'audience',
    label: 'Target Audience',
    reason: 'Specify who will use the product.',
    severity: 'warning',
  },
  {
    key: 'platform',
    label: 'Platform',
    reason: 'Clarify web, mobile app, desktop, or design-only scope.',
    severity: 'blocker',
  },
  {
    key: 'deliverables',
    label: 'Deliverables',
    reason: 'List concrete pages, screens, or features expected.',
    severity: 'blocker',
  },
  {
    key: 'budget',
    label: 'Budget',
    reason: 'Add the client budget range or cap.',
    severity: 'blocker',
  },
  {
    key: 'timeline',
    label: 'Timeline',
    reason: 'Add target launch date or milestone schedule.',
    severity: 'blocker',
  },
  {
    key: 'tech_stack',
    label: 'Tech Stack',
    reason: 'Record any preferred framework, CMS, or integrations.',
    severity: 'info',
  },
  {
    key: 'constraints',
    label: 'Constraints',
    reason: 'Capture accessibility, compliance, hosting, or performance rules.',
    severity: 'warning',
  },
];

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

function createManualBlankPayload(): {
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
} {
  const fields = MANUAL_FIELDS.map((item) => ({
    id: `manual-fld-${item.key}`,
    key: item.key,
    label: item.label,
    value: null,
    origin: 'needs_review' as const,
    spanIds: [],
  }));

  const missingItems = MANUAL_FIELDS.map((item) => ({
    id: `manual-miss-${item.key}`,
    field: item.key,
    label: item.label,
    reason: item.reason,
    severity: item.severity,
  }));

  return {
    analysis: {
      isProjectRequest: true,
      detectedProjectType: null,
      spans: [],
      ambiguousItems: [],
      missingItems,
      fields,
      checklist: [],
      questions: [],
      conflicts: [],
    },
    verificationMeta: {
      totalSpans: 0,
      exactCount: 0,
      normalizedCount: 0,
      unverifiedCount: 0,
      downgradedItemIds: fields.map((f) => f.id),
      durationMs: 0,
      clashRuleCount: 0,
    },
  };
}

export default function HomePage() {
  const [state, dispatch] = useReducer(pageReducer, INITIAL_WORKSPACE_STATE);
  const [draftText, setDraftText] = useState('');
  const [hasHydrated, setHasHydrated] = useState(false);

  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [loaderStage, setLoaderStage] = useState<0 | 1 | 2 | 3>(0);
  const [activeMaskedCount, setActiveMaskedCount] = useState(0);
  const [analyzeError, setAnalyzeError] = useState<AnalyzeErrorState | null>(
    null,
  );
  const [lastSubmittedText, setLastSubmittedText] = useState('');

  const [isRetryingQuestions, setIsRetryingQuestions] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const userCancelledRef = useRef(false);
  const stageTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const abortTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAbortRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAnalyzeTimers = useCallback(() => {
    for (const timer of stageTimersRef.current) {
      clearTimeout(timer);
    }
    stageTimersRef.current = [];
    if (abortTimerRef.current) {
      clearTimeout(abortTimerRef.current);
      abortTimerRef.current = null;
    }
  }, []);

  // Hydrate persisted session strictly on mount inside useEffect (SSR-safe)
  useEffect(() => {
    const saved = loadSessionState();
    if (saved) {
      dispatch({ type: '__HYDRATE__', state: saved });
      if (saved.rawText) {
        setDraftText(saved.rawText);
      }
    }
    setHasHydrated(true);
  }, []);

  // Persist workspace state after hydration only (never overwrite stored state pre-hydration)
  useEffect(() => {
    if (!hasHydrated) return;
    saveSessionState(state);
  }, [state, hasHydrated]);

  // Clean up timers & pending fetches on unmount
  useEffect(() => {
    return () => {
      clearAnalyzeTimers();
      abortRef.current?.abort();
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
      retryAbortRef.current?.abort();
    };
  }, [clearAnalyzeTimers]);

  const draftMaskCount = useMemo(() => {
    if (!draftText) return 0;
    return maskPii(draftText, {
      maskEmails: state.piiEnabled,
      maskPhones: state.piiEnabled,
      maskUrls: state.piiEnabled && state.maskUrls,
      maskNames: state.piiEnabled && state.maskNames,
    }).counts.total;
  }, [draftText, state.piiEnabled, state.maskUrls, state.maskNames]);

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
  }, [state.analysis, state.verificationMeta, state.source, effectiveProjectType]);

  const runLiveAnalyze = useCallback(
    async (textToAnalyze: string) => {
      const trimmed = textToAnalyze.trim();
      if (trimmed.length === 0 || textToAnalyze.length > MAX_BRIEF_CHARS) {
        return;
      }

      clearAnalyzeTimers();
      abortRef.current?.abort();
      userCancelledRef.current = false;

      const controller = new AbortController();
      abortRef.current = controller;

      setAnalyzeError(null);
      setRetryError(null);
      setLastSubmittedText(textToAnalyze);
      setIsAnalyzing(true);

      // Client-side PII masking MUST run strictly before fetch('/api/analyze')
      const piiResult = maskPii(textToAnalyze, {
        maskEmails: state.piiEnabled,
        maskPhones: state.piiEnabled,
        maskUrls: state.piiEnabled && state.maskUrls,
        maskNames: state.piiEnabled && state.maskNames,
      });
      setActiveMaskedCount(piiResult.counts.total);
      setLoaderStage(1);

      stageTimersRef.current = [
        setTimeout(() => setLoaderStage(2), 3_500),
        setTimeout(() => setLoaderStage(3), 9_000),
      ];
      abortTimerRef.current = setTimeout(() => {
        controller.abort();
      }, CLIENT_ABORT_MS);

      try {
        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            rawText: piiResult.maskedText,
            projectType: state.projectTypeOverride,
            piiCount: piiResult.counts.total,
          }),
          signal: controller.signal,
        });

        const rawJson: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          const parsedError = ApiErrorSchema.safeParse(rawJson);
          setAnalyzeError({
            message: parsedError.success
              ? parsedError.data.error
              : 'Analysis failed. Please retry, try a sample, or continue with a manual brief.',
            retryable: parsedError.success ? parsedError.data.retryable : true,
          });
          return;
        }

        const parsed = AnalyzeResponseSchema.safeParse(rawJson);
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

        dispatch({
          type: 'LOAD_ANALYSIS',
          payload: {
            rawText: textToAnalyze,
            analysis: restoredAnalysis,
            verificationMeta: parsed.data.verificationMeta,
            source: parsed.data.source,
            phaseBStatus: parsed.data.phaseBStatus,
            piiEntries: piiResult.piiEntries,
            activeSampleId: null,
            projectTypeOverride: state.projectTypeOverride,
          },
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          if (!userCancelledRef.current) {
            setAnalyzeError({
              message:
                'Analysis timed out after 24 seconds. Please retry, shorten the brief, or continue manually.',
              retryable: true,
            });
          }
          return;
        }
        setAnalyzeError({
          message:
            'Network error while reaching /api/analyze. Check your connection and retry.',
          retryable: true,
        });
      } finally {
        clearAnalyzeTimers();
        setIsAnalyzing(false);
      }
    },
    [
      clearAnalyzeTimers,
      state.maskNames,
      state.maskUrls,
      state.piiEnabled,
      state.projectTypeOverride,
    ],
  );

  const handleCancelAnalyze = useCallback(() => {
    userCancelledRef.current = true;
    clearAnalyzeTimers();
    abortRef.current?.abort();
    setIsAnalyzing(false);
  }, [clearAnalyzeTimers]);

  const handleSelectSample = useCallback(
    (sampleId: string) => {
      const sample = getSampleById(sampleId);
      if (!sample) return;

      handleCancelAnalyze();
      setAnalyzeError(null);
      setRetryError(null);
      setDraftText(sample.rawText);

      // Detect fictional PII tokens for the Masked/Original toggle without altering golden offsets
      const samplePii = maskPii(sample.rawText, {
        maskEmails: state.piiEnabled,
        maskPhones: state.piiEnabled,
        maskUrls: state.piiEnabled && state.maskUrls,
        maskNames: state.piiEnabled && state.maskNames,
      });

      dispatch({
        type: 'LOAD_ANALYSIS',
        payload: {
          rawText: sample.rawText,
          analysis: sample.response.analysis,
          verificationMeta: sample.response.verificationMeta,
          source: sample.response.source,
          phaseBStatus: sample.response.phaseBStatus,
          piiEntries: samplePii.piiEntries,
          activeSampleId: sample.id,
          projectTypeOverride: null,
        },
      });
    },
    [handleCancelAnalyze, state.maskNames, state.maskUrls, state.piiEnabled],
  );

  const handleStartManual = useCallback(() => {
    handleCancelAnalyze();
    setAnalyzeError(null);
    setRetryError(null);
    const { analysis, verificationMeta } = createManualBlankPayload();
    dispatch({
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: draftText,
        analysis,
        verificationMeta,
        source: 'fallback',
        phaseBStatus: 'skipped',
        piiEntries: [],
        activeSampleId: null,
        projectTypeOverride: state.projectTypeOverride,
      },
    });
  }, [draftText, handleCancelAnalyze, state.projectTypeOverride]);

  const handleBackToLanding = useCallback(() => {
    retryAbortRef.current?.abort();
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setExportOpen(false);
    setAnalyzeError(null);
    setRetryError(null);
    setIsRetryingQuestions(false);
    dispatch({ type: 'CLEAR_SESSION' });
    clearSessionState();
  }, []);

  const handleClearSession = useCallback(() => {
    handleCancelAnalyze();
    retryAbortRef.current?.abort();
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setExportOpen(false);
    setAnalyzeError(null);
    setRetryError(null);
    setDraftText('');
    setLastSubmittedText('');
    setActiveMaskedCount(0);
    setIsRetryingQuestions(false);
    clearSessionState();
    dispatch({ type: 'CLEAR_SESSION' });
  }, [handleCancelAnalyze]);

  const handleRetryQuestions = useCallback(async () => {
    if (!state.analysis || isRetryingQuestions) return;

    retryAbortRef.current?.abort();
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
    }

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

      dispatch({
        type: 'MERGE_PHASE_B',
        payload: {
          questions: restoredQuestions,
          phaseBStatus: parsed.data.phaseBStatus,
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setRetryError('Questions retry timed out. Please try again.');
      } else {
        setRetryError('Network error while retrying questions.');
      }
    } finally {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setIsRetryingQuestions(false);
    }
  }, [
    effectiveProjectType,
    isRetryingQuestions,
    state.analysis,
    state.maskNames,
    state.maskUrls,
    state.piiEnabled,
  ]);

  const activeSample = state.activeSampleId
    ? getSampleById(state.activeSampleId)
    : undefined;
  const inWorkspace = state.analysis !== null && state.verificationMeta !== null;
  const isWorkspaceScrollLocked =
    inWorkspace && state.analysis!.isProjectRequest && !isAnalyzing;

  // Lock document scroll at lg+ during active 3-pane workspace so only panes scroll
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('workspace-scroll-lock', isWorkspaceScrollLocked);
    return () => {
      html.classList.remove('workspace-scroll-lock');
    };
  }, [isWorkspaceScrollLocked]);
  const headerMaskedCount = inWorkspace
    ? state.piiEntries.length
    : draftMaskCount;

  const headerSubtitle = activeSample
    ? activeSample.title
    : inWorkspace
      ? 'Active workspace'
      : 'Client brief clarity workspace';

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
      onStartManual={handleStartManual}
      onTrySample={() => {
        const first = SAMPLES[0];
        if (first) handleSelectSample(first.id);
      }}
      onDismiss={() => setAnalyzeError(null)}
    />
  ) : null;

  return (
    <div
      className={`flex min-h-screen flex-col bg-surface-muted text-ink ${
        isWorkspaceScrollLocked ? 'lg:h-dvh lg:min-h-0 lg:overflow-hidden' : ''
      }`.trim()}
    >
      <AppHeader
        subtitle={headerSubtitle}
        showBack={inWorkspace}
        onBack={handleBackToLanding}
        piiEnabled={state.piiEnabled}
        onTogglePii={(enabled) =>
          dispatch({ type: 'SET_PII_ENABLED', payload: { enabled } })
        }
        maskUrls={state.maskUrls}
        onToggleMaskUrls={(enabled) =>
          dispatch({ type: 'SET_MASK_URLS', payload: { enabled } })
        }
        maskedCount={headerMaskedCount}
        onOpenDisclosure={() => setDisclosureOpen(true)}
        onClearSession={inWorkspace || draftText ? handleClearSession : undefined}
        demoFallback={inWorkspace && state.source === 'sample-cache'}
      />

      {isAnalyzing ? (
        <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-12 sm:px-6">
          <div className="w-full">
            <StagedLoader
              stage={loaderStage}
              onCancel={handleCancelAnalyze}
              maskedCount={activeMaskedCount}
            />
          </div>
        </main>
      ) : inWorkspace && !state.analysis!.isProjectRequest ? (
        <NonProjectState
          onBackToPaste={handleBackToLanding}
          onSelectSample={handleSelectSample}
        />
      ) : inWorkspace ? (
        <>
          {analyzeError && (
            <div className="mx-auto w-full max-w-[1440px] px-4 pt-4 sm:px-6">
              {errorBannerNode}
            </div>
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
            onRerunLive={() => {
              void runLiveAnalyze(state.rawText);
            }}
            onOpenExport={() => setExportOpen(true)}
          />
        </>
      ) : (
        <LandingView
          draftText={draftText}
          onDraftChange={setDraftText}
          projectType={state.projectTypeOverride}
          onProjectTypeChange={(projectType) =>
            dispatch({ type: 'SET_PROJECT_TYPE', payload: { projectType } })
          }
          piiEnabled={state.piiEnabled}
          maskUrls={state.maskUrls}
          maskNames={state.maskNames}
          onAnalyze={() => {
            void runLiveAnalyze(draftText);
          }}
          onSelectSample={handleSelectSample}
          onStartManual={handleStartManual}
          errorBanner={errorBannerNode}
        />
      )}

      <AiDisclosureModal
        open={disclosureOpen}
        onClose={() => setDisclosureOpen(false)}
      />

      <BriefExportDrawer
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        exportData={exportData}
      />
    </div>
  );
}
