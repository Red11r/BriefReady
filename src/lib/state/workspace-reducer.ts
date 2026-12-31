/**
 * Pure workspace state & reducer — zero React imports, zero side effects.
 *
 * Manual edits, option answers, and conflict resolutions ALWAYS tag
 * `origin: 'user_override'` so they remain visually distinct from `quote`,
 * `ai_suggestion`, and `needs_review`.
 */
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  PhaseBStatus,
  ProjectType,
  QuestionOption,
  ResponseSource,
  VerificationMeta,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import { newDraft, type Draft, type Sources } from '../brief-draft';
import {
  reconcileFields,
  resolvePendingConflictInAnalysis,
  type applyUpdate,
} from '../apply-update';
import { isQuestionResolved } from '../readiness';
import { recheckClashes } from '../scope-clash';

export type WorkspacePaneId = 'source' | 'brief' | 'questions';

export type OverrideTarget = 'field' | 'checklist' | 'ambiguous';

export type UpdateResult = NonNullable<ReturnType<typeof applyUpdate>>;

export interface WorkspaceState {
  revision: number;
  updateDraft: Draft;
  sources: Sources;
  summary?: string;
  undo?: Pick<
    WorkspaceState,
    | 'analysis'
    | 'verificationMeta'
    | 'sources'
    | 'piiEntries'
    | 'phaseBStatus'
    | 'updateDraft'
  >;
  rawText: string;
  piiEntries: PiiEntry[];
  piiEnabled: boolean;
  maskUrls: boolean;
  maskNames: boolean;
  showMasked: boolean;
  projectTypeOverride: ProjectType | null;
  analysis: BriefAnalysis | null;
  verificationMeta: VerificationMeta | null;
  source: ResponseSource | null;
  phaseBStatus: PhaseBStatus | null;
  activeItemId: string | null;
  activePane: WorkspacePaneId;
  activeSampleId: string | null;
}

export const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  revision: 0,
  updateDraft: newDraft(),
  sources: [],
  rawText: '',
  piiEntries: [],
  piiEnabled: true,
  maskUrls: false,
  maskNames: false,
  showMasked: false,
  projectTypeOverride: null,
  analysis: null,
  verificationMeta: null,
  source: null,
  phaseBStatus: null,
  activeItemId: null,
  activePane: 'source',
  activeSampleId: null,
};

export type WorkspaceAction =
  | { type: 'SET_UPDATE_TEXT'; text: string }
  | { type: 'STAGE_OPTION'; questionId: string; optionId: string | null }
  | { type: 'COMMIT_UPDATE'; result: UpdateResult; revision: number }
  | {
      type: 'RESOLVE_PENDING_CONFLICT';
      payload: { conflictId: string; choice: 'keep' | 'use_incoming'; now?: string };
    }
  | { type: 'UNDO_UPDATE' }
  | {
      type: 'LOAD_ANALYSIS';
      payload: {
        rawText: string;
        analysis: BriefAnalysis;
        verificationMeta: VerificationMeta;
        source: ResponseSource;
        phaseBStatus: PhaseBStatus;
        piiEntries?: PiiEntry[];
        activeSampleId?: string | null;
        projectTypeOverride?: ProjectType | null;
      };
    }
  | {
      type: 'EDIT_FIELD';
      payload: {
        fieldId: string;
        value: string | null;
      };
    }
  | {
      type: 'OVERRIDE_STATUS';
      payload: {
        target: OverrideTarget;
        id: string;
      };
    }
  | {
      type: 'EDIT_QUESTION';
      payload: {
        questionId: string;
        prompt: string;
        whyItMatters: string;
        options?: QuestionOption[];
      };
    }
  | {
      type: 'ADD_QUESTION';
      payload: {
        id: string;
        prompt: string;
        whyItMatters: string;
        linkedGapIds?: string[];
        options?: QuestionOption[];
      };
    }
  | {
      type: 'TOGGLE_DISMISS_QUESTION';
      payload: {
        questionId: string;
        dismissed?: boolean;
      };
    }
  | {
      type: 'SET_PROJECT_TYPE';
      payload: {
        projectType: ProjectType | null;
      };
    }
  | {
      type: 'SET_ACTIVE_ITEM';
      payload: {
        itemId: string | null;
      };
    }
  | {
      type: 'SET_ACTIVE_PANE';
      payload: {
        pane: WorkspacePaneId;
      };
    }
  | {
      type: 'MERGE_PHASE_B';
      revision?: number;
      payload: {
        questions: ClarifyingQuestion[];
        phaseBStatus: PhaseBStatus;
      };
    }
  | {
      type: 'SET_PII_ENABLED';
      payload: { enabled: boolean };
    }
  | {
      type: 'SET_MASK_URLS';
      payload: { enabled: boolean };
    }
  | {
      type: 'SET_MASK_NAMES';
      payload: { enabled: boolean };
    }
  | {
      type: 'SET_SHOW_MASKED';
      payload: { showMasked: boolean };
    }
  | {
      type: 'RESET_TO_PASTE';
    }
  | {
      type: 'CLEAR_SESSION';
    };

export function createInitialWorkspaceState(): WorkspaceState {
  return {
    ...INITIAL_WORKSPACE_STATE,
    updateDraft: newDraft(),
    sources: [],
    piiEntries: [],
  };
}

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  switch (action.type) {
    case 'SET_UPDATE_TEXT':
      return {
        ...state,
        updateDraft: { ...state.updateDraft, text: action.text },
      };

    case 'STAGE_OPTION': {
      if (
        action.optionId !== null &&
        !state.analysis?.questions.some(
          (q) =>
            !q.dismissed &&
            q.id === action.questionId &&
            q.options.some((o) => o.id === action.optionId),
        )
      ) {
        return state;
      }
      const choices = new Map(Object.entries(state.updateDraft.choices));
      if (action.optionId === null) choices.delete(action.questionId);
      else choices.set(action.questionId, action.optionId);
      return {
        ...state,
        updateDraft: {
          ...state.updateDraft,
          choices: Object.fromEntries(choices),
        },
      };
    }

    case 'COMMIT_UPDATE': {
      if (action.revision !== state.revision) return state;
      return {
        ...state,
        ...action.result,
        revision: state.revision + 1,
        undo: {
          analysis: state.analysis,
          verificationMeta: state.verificationMeta,
          sources: state.sources,
          piiEntries: state.piiEntries,
          phaseBStatus: state.phaseBStatus,
          updateDraft: state.updateDraft,
        },
        activeItemId: null,
        phaseBStatus: 'skipped',
      };
    }

    case 'RESOLVE_PENDING_CONFLICT': {
      if (!state.analysis) return state;
      const { conflictId, choice, now = new Date().toISOString() } = action.payload;
      const nextAnalysis = resolvePendingConflictInAnalysis(
        state.analysis,
        conflictId,
        choice,
        now,
      );
      if (nextAnalysis === state.analysis) return state;
      return {
        ...state,
        analysis: nextAnalysis,
        revision: state.revision + 1,
        undo: undefined,
        summary:
          choice === 'keep'
            ? 'Kept previous value.'
            : 'Updated brief with the new value.',
      };
    }

    case 'UNDO_UPDATE': {
      if (!state.undo) return state;
      return {
        ...state,
        ...state.undo,
        undo: undefined,
        revision: state.revision + 1,
        summary: 'Update undone. Your draft is restored.',
        activeItemId: null,
      };
    }

    case 'MERGE_PHASE_B': {
      if (action.revision !== undefined && action.revision !== state.revision) {
        return state;
      }
      return mergePhaseB(state, action.payload.questions, action.payload.phaseBStatus);
    }

    case 'LOAD_ANALYSIS': {
      const {
        rawText,
        analysis,
        verificationMeta,
        source,
        phaseBStatus,
        piiEntries = [],
        activeSampleId = null,
        projectTypeOverride = null,
      } = action.payload;
      const { undo: _undo, summary: _summary, ...rest } = state;
      void _undo;
      void _summary;
      return {
        ...rest,
        revision: state.revision + 1,
        rawText,
        updateDraft: newDraft(),
        sources: [{ id: 'original', label: 'Original brief', text: rawText }],
        piiEntries: [...piiEntries],
        showMasked: false,
        projectTypeOverride,
        analysis,
        verificationMeta,
        source,
        phaseBStatus,
        activeItemId: null,
        activePane: 'brief',
        activeSampleId,
      };
    }

    case 'EDIT_FIELD': {
      if (!state.analysis) return state;
      const { fieldId, value } = action.payload;
      const normalizedValue =
        value === null || value.trim().length === 0 ? null : value;
      const field = state.analysis.fields.find((f) => f.id === fieldId);
      if (!field) return state;

      const nextAnalysis = structuredClone(state.analysis);
      const target = nextAnalysis.fields.find((f) => f.id === fieldId)!;
      target.value = normalizedValue;
      target.spanIds = [];
      target.origin = 'user_override';
      nextAnalysis.pendingConflicts = (nextAnalysis.pendingConflicts ?? []).filter(
        (c) => c.targetId !== fieldId,
      );
      reconcileFields(nextAnalysis, new Set([target.key]));

      return bumpAnalysisRevision(state, nextAnalysis);
    }

    case 'OVERRIDE_STATUS': {
      if (!state.analysis) return state;
      const { target, id } = action.payload;
      const nextAnalysis = structuredClone(state.analysis);
      let changed = false;

      if (target === 'field') {
        const field = nextAnalysis.fields.find((f) => f.id === id);
        if (field) {
          field.origin = 'user_override';
          reconcileFields(nextAnalysis, new Set([field.key]));
          changed = true;
        }
      } else if (target === 'checklist') {
        const item = nextAnalysis.checklist.find((c) => c.id === id);
        if (item) {
          item.origin = 'user_override';
          item.status = 'confirmed';
          nextAnalysis.conflicts = recheckClashes(nextAnalysis, new Set(['checklist']));
          changed = true;
        }
      } else if (target === 'ambiguous') {
        const item = nextAnalysis.ambiguousItems.find((a) => a.id === id);
        if (item) {
          item.origin = 'user_override';
          changed = true;
        }
      }

      return changed ? bumpAnalysisRevision(state, nextAnalysis) : state;
    }

    case 'EDIT_QUESTION': {
      if (!state.analysis) return state;
      const { questionId, options } = action.payload;
      const prompt = action.payload.prompt.trim();
      const whyItMatters = action.payload.whyItMatters.trim();
      if (!prompt) return state;

      let changed = false;
      const questions = state.analysis.questions.map((question) => {
        if (question.id !== questionId) return question;
        changed = true;
        const nextOptions = options
          ? options.map((opt) => ({
              ...opt,
              effects: undefined,
              text: opt.text.trim() || opt.text,
              impact: opt.impact.trim() || 'Impact pending confirmation.',
            }))
          : question.options;
        const updatedResolvedValue =
          question.selectedOptionId !== null &&
          question.responseStatus !== 'answered_custom'
            ? (nextOptions.find((o) => o.id === question.selectedOptionId)?.text ??
              question.resolvedValue)
            : question.resolvedValue;

        return {
          ...question,
          prompt,
          whyItMatters: whyItMatters || question.whyItMatters,
          options: nextOptions,
          resolvedValue: updatedResolvedValue,
          origin: 'user_override' as const,
        };
      });

      if (!changed) return state;
      const choices = { ...state.updateDraft.choices };
      delete choices[questionId];
      return {
        ...state,
        analysis: { ...state.analysis, questions },
        revision: state.revision + 1,
        undo: undefined,
        summary: undefined,
        updateDraft: { ...state.updateDraft, choices },
      };
    }

    case 'ADD_QUESTION': {
      if (!state.analysis) return state;
      const prompt = action.payload.prompt.trim();
      if (!prompt) return state;
      const whyItMatters =
        action.payload.whyItMatters.trim() || 'Added manually during brief review.';
      const existingIds = new Set(state.analysis.questions.map((q) => q.id));
      let nextId = action.payload.id.trim() || 'custom-q-1';
      let suffix = 2;
      while (existingIds.has(nextId)) {
        nextId = `${action.payload.id.trim() || 'custom-q'}-${suffix++}`;
      }
      const maxRank = state.analysis.questions.reduce(
        (max, q) => Math.max(max, q.rank),
        0,
      );
      const newQuestion: ClarifyingQuestion = {
        id: nextId,
        rank: maxRank + 1,
        prompt,
        whyItMatters,
        linkedGapIds: action.payload.linkedGapIds ?? [],
        options: action.payload.options ?? [],
        selectedOptionId: null,
        resolvedValue: null,
        origin: 'user_override',
        isCustom: true,
        clientResponse: null,
        responseStatus: 'open',
        respondedAt: null,
        dismissed: false,
      };
      return bumpAnalysisRevision(state, {
        ...state.analysis,
        questions: [...state.analysis.questions, newQuestion],
      });
    }

    case 'TOGGLE_DISMISS_QUESTION': {
      if (!state.analysis) return state;
      const { questionId, dismissed } = action.payload;
      let changed = false;
      const questions = state.analysis.questions.map((question) => {
        if (question.id !== questionId) return question;
        const nextDismissed = dismissed ?? !question.dismissed;
        if (Boolean(question.dismissed) === nextDismissed) return question;
        changed = true;
        return { ...question, dismissed: nextDismissed };
      });
      if (!changed) return state;
      return bumpAnalysisRevision(state, { ...state.analysis, questions });
    }

    case 'SET_PROJECT_TYPE':
      return {
        ...state,
        projectTypeOverride: action.payload.projectType,
        revision: state.revision + 1,
      };

    case 'SET_ACTIVE_ITEM':
      return { ...state, activeItemId: action.payload.itemId };

    case 'SET_ACTIVE_PANE':
      return { ...state, activePane: action.payload.pane };

    case 'SET_PII_ENABLED':
      return { ...state, piiEnabled: action.payload.enabled };

    case 'SET_MASK_URLS':
      return { ...state, maskUrls: action.payload.enabled };

    case 'SET_MASK_NAMES':
      return { ...state, maskNames: action.payload.enabled };

    case 'SET_SHOW_MASKED':
      return { ...state, showMasked: action.payload.showMasked };

    case 'RESET_TO_PASTE':
      return {
        ...state,
        revision: state.revision + 1,
        undo: undefined,
        summary: undefined,
        rawText: '',
        updateDraft: newDraft(),
        sources: [],
        piiEntries: [],
        showMasked: false,
        analysis: null,
        verificationMeta: null,
        source: null,
        phaseBStatus: null,
        activeItemId: null,
        activePane: 'source',
        activeSampleId: null,
      };

    case 'CLEAR_SESSION':
      return createInitialWorkspaceState();
  }
}

function bumpAnalysisRevision(
  state: WorkspaceState,
  analysis: BriefAnalysis,
): WorkspaceState {
  const choices = Object.entries(state.updateDraft.choices).filter(([id, option]) =>
    analysis.questions.some(
      (q) =>
        q.id === id &&
        !q.dismissed &&
        q.options.some((o) => o.id === option) &&
        state.analysis?.questions.find((prev) => prev.id === q.id)?.resolvedValue ===
          q.resolvedValue,
    ),
  );
  return {
    ...state,
    analysis,
    revision: state.revision + 1,
    undo: undefined,
    summary: undefined,
    updateDraft: {
      ...state.updateDraft,
      choices: Object.fromEntries(choices),
    },
  };
}

function mergePhaseB(
  state: WorkspaceState,
  incomingQuestions: ClarifyingQuestion[],
  phaseBStatus: PhaseBStatus,
): WorkspaceState {
  if (!state.analysis) return state;

  const existingById = new Map<string, ClarifyingQuestion>();
  const coveredGapIds = new Set<string>();
  const existingPrompts = new Set<string>();
  const normalizePrompt = (prompt: string) =>
    prompt.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  for (const existing of state.analysis.questions) {
    existingById.set(existing.id, existing);
    const normPrompt = normalizePrompt(existing.prompt);
    if (normPrompt) existingPrompts.add(normPrompt);
    // Treat both open and already-answered questions as covering their gaps so
    // retries/regenerations never re-ask the same topic under a new ID.
    if (!existing.dismissed) {
      const ids = isQuestionResolved(existing)
        ? (existing.settledGapIds ?? existing.linkedGapIds)
        : existing.linkedGapIds;
      for (const id of ids) coveredGapIds.add(id);
    }
  }

  const mergedById = new Map<string, ClarifyingQuestion>(existingById);
  const seenIncomingIds = new Set<string>();
  for (const incoming of incomingQuestions) {
    if (seenIncomingIds.has(incoming.id)) continue;
    seenIncomingIds.add(incoming.id);
    const existing = existingById.get(incoming.id);
    if (!existing) {
      const normPrompt = normalizePrompt(incoming.prompt);
      if (normPrompt && existingPrompts.has(normPrompt)) continue;
      if (
        incoming.linkedGapIds.length > 0 &&
        incoming.linkedGapIds.every((id) => coveredGapIds.has(id))
      ) {
        continue;
      }
      if (normPrompt) existingPrompts.add(normPrompt);
      for (const id of incoming.linkedGapIds) coveredGapIds.add(id);
      mergedById.set(incoming.id, incoming);
      continue;
    }
    if (
      existing.origin === 'user_override' ||
      existing.isCustom ||
      existing.dismissed ||
      existing.selectedOptionId !== null ||
      existing.resolvedValue !== null ||
      existing.responseStatus === 'answered_custom' ||
      existing.responseStatus === 'answered_option'
    ) {
      continue;
    }
    mergedById.set(incoming.id, {
      ...incoming,
      selectedOptionId: existing.selectedOptionId,
      resolvedValue: existing.resolvedValue,
    });
  }

  const questions = Array.from(mergedById.values()).sort((a, b) => a.rank - b.rank);
  return {
    ...state,
    phaseBStatus,
    analysis: {
      ...state.analysis,
      questions,
    },
  };
}
