/**
 * Pure workspace state & reducer — zero React imports, zero side effects.
 *
 * Keeps committed brief analysis strictly separate from staged draft state
 * (`composerText`, `stagedSelections`, `copiedQuestionsSnapshot`). Supports
 * append-only multi-source evidence (`sources`), bounded in-memory undo/redo
 * stacks (`undoStack` / `redoStack`), revision-guarded commits, inline edits
 * (`user_override`), exclusions, conflict resolution, and question lifecycle actions.
 */
import { resolvePendingConflict } from '@/lib/brief-merge';
import { FIELD_LABELS, normalizeText } from '@/lib/constants';
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  CopiedQuestionsSnapshot,
  FieldKey,
  PhaseBStatus,
  ProjectType,
  ResponseSource,
  SourceEntry,
  SourceWarning,
  TurnRecord,
  VerificationMeta,
  WorkspaceLoopStatus,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';
import { isBriefEstimateReady, isQuestionResolved } from '@/lib/readiness';
import { recheckClashes } from '@/lib/scope-clash';

export const MAX_HISTORY_DEPTH = 25;

export interface WorkspaceDraftSnapshot {
  composerText: string;
  stagedSelections: Record<string, string>;
}

export interface WorkspaceUndoSnapshot {
  label: string;
  analysis: BriefAnalysis;
  sources: SourceEntry[];
  piiEntries: PiiEntry[];
  turns: TurnRecord[];
  dismissedGapIds: string[];
  askedGapIds: string[];
  loopStatus: WorkspaceLoopStatus;
  readyNote: string | null;
  verificationMeta: VerificationMeta | null;
  phaseBStatus: PhaseBStatus | null;
  /**
   * Draft snapshot to restore when navigating back to this entry (populated
   * only when a commit cleared the draft).
   */
  draftSnapshot: WorkspaceDraftSnapshot | null;
  /**
   * When present (used on redo entries), restore `draftSnapshot` only if the
   * user's current draft still matches this snapshot (avoids clobbering edits).
   */
  restoreDraftOnlyIfMatches?: WorkspaceDraftSnapshot | null;
}

export interface WorkspaceState {
  // Legacy-compatible original brief mirror (synced with sources[0].text)
  rawText: string;
  // Append-only evidence sources (Source 1: Original brief, Source 2: Follow-up, ...)
  sources: SourceEntry[];
  // Cumulative collision-free PII entries across all sources
  piiEntries: PiiEntry[];
  piiEnabled: boolean;
  maskUrls: boolean;
  maskNames: boolean;
  projectTypeOverride: ProjectType | null;
  // Committed truth
  analysis: BriefAnalysis | null;
  verificationMeta: VerificationMeta | null;
  source: ResponseSource | null;
  phaseBStatus: PhaseBStatus | null;
  activeSampleId: string | null;
  turns: TurnRecord[];
  dismissedGapIds: string[];
  askedGapIds: string[];
  loopStatus: WorkspaceLoopStatus;
  readyNote: string | null;
  questionsError: string | null;
  // Staged draft (separate from committed truth)
  composerText: string;
  stagedSelections: Record<string, string>;
  copiedQuestionsSnapshot: CopiedQuestionsSnapshot | null;
  // Bounded in-memory undo/redo stacks (stripped eagerly before sessionStorage)
  undoStack: WorkspaceUndoSnapshot[];
  redoStack: WorkspaceUndoSnapshot[];
  // Monotonic counter incremented on every committed analysis mutation
  revision: number;
}

export const INITIAL_WORKSPACE_STATE: WorkspaceState = {
  rawText: '',
  sources: [],
  piiEntries: [],
  piiEnabled: true,
  maskUrls: false,
  maskNames: false,
  projectTypeOverride: null,
  analysis: null,
  verificationMeta: null,
  source: null,
  phaseBStatus: null,
  activeSampleId: null,
  turns: [],
  dismissedGapIds: [],
  askedGapIds: [],
  loopStatus: 'idle',
  readyNote: null,
  questionsError: null,
  composerText: '',
  stagedSelections: {},
  copiedQuestionsSnapshot: null,
  undoStack: [],
  redoStack: [],
  revision: 0,
};

export type WorkspaceAction =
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
        sourceWarning?: SourceWarning | null;
        submittedAt?: string;
      };
    }
  | {
      type: 'COMMIT_UPDATE';
      payload: {
        analysis: BriefAnalysis;
        sourceEntry?: SourceEntry | null;
        newPiiEntries?: PiiEntry[];
        turnRecord?: TurnRecord | null;
        verificationMeta?: VerificationMeta;
        clearDraft?: boolean;
      };
    }
  | {
      type: 'SET_LOOP_STATUS';
      payload: {
        loopStatus: WorkspaceLoopStatus;
        readyNote?: string | null;
        questionsError?: string | null;
      };
    }
  | {
      type: 'MERGE_QUESTIONS';
      payload: {
        questions: ClarifyingQuestion[];
        phaseBStatus: PhaseBStatus;
        loopStatus: 'open' | 'ready';
        readyNote?: string | null;
        askedGapIds?: string[];
      };
    }
  | {
      type: 'SET_COMPOSER_TEXT';
      payload: { text: string };
    }
  | {
      type: 'TOGGLE_STAGED_OPTION';
      payload: { questionId: string; optionId: string };
    }
  | {
      type: 'REMOVE_STAGED_OPTION';
      payload: { questionId: string };
    }
  | {
      type: 'CLEAR_STAGED_DRAFT';
    }
  | {
      type: 'SET_COPIED_SNAPSHOT';
      payload: { snapshot: CopiedQuestionsSnapshot | null };
    }
  | {
      type: 'UPDATE_FIELD';
      payload: {
        fieldKey: FieldKey;
        label?: string;
        value: string | null;
        currencyConfirmed?: boolean;
      };
    }
  | {
      type: 'CONFIRM_FIELD';
      payload: { fieldId: string };
    }
  | {
      type: 'TOGGLE_CHECKLIST_EXCLUDED';
      payload: { itemId: string; excluded?: boolean };
    }
  | {
      type: 'CONFIRM_CHECKLIST_ITEM';
      payload: { itemId: string };
    }
  | {
      type: 'ADD_CHECKLIST_ITEM';
      payload: { label: string; category?: string };
    }
  | {
      type: 'RESOLVE_PENDING_CONFLICT';
      payload: {
        conflictId: string;
        decision: 'keep_current' | 'use_new';
        now?: string;
      };
    }
  | {
      type: 'DISMISS_QUESTION';
      payload: { questionId: string; dismissGaps?: boolean };
    }
  | {
      type: 'DISMISS_GAP';
      payload: { gapId: string };
    }
  | {
      type: 'REOPEN_QUESTION';
      payload: { questionId: string };
    }
  | {
      type: 'DISMISS_SOURCE_WARNING';
      payload: { sourceId: string };
    }
  | {
      type: 'UNDO_LAST_UPDATE';
    }
  | {
      type: 'REDO_LAST_UPDATE';
    }
  | {
      type: 'SET_PROJECT_TYPE';
      payload: {
        projectType: ProjectType | null;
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
      type: 'RESET_TO_PASTE';
    }
  | {
      type: 'CLEAR_SESSION';
    };

export function createInitialWorkspaceState(): WorkspaceState {
  return {
    ...INITIAL_WORKSPACE_STATE,
    sources: [],
    piiEntries: [],
    turns: [],
    dismissedGapIds: [],
    askedGapIds: [],
    stagedSelections: {},
    undoStack: [],
    redoStack: [],
  };
}

function captureDraft(state: WorkspaceState): WorkspaceDraftSnapshot {
  return {
    composerText: state.composerText,
    stagedSelections: { ...state.stagedSelections },
  };
}

function isDraftEmpty(state: WorkspaceState): boolean {
  return (
    state.composerText === '' &&
    Object.keys(state.stagedSelections).length === 0
  );
}

function draftsMatch(
  state: WorkspaceState,
  target: WorkspaceDraftSnapshot,
): boolean {
  if (state.composerText !== target.composerText) return false;
  const aKeys = Object.keys(state.stagedSelections);
  const bKeys = Object.keys(target.stagedSelections);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (state.stagedSelections[key] !== target.stagedSelections[key]) {
      return false;
    }
  }
  return true;
}

function captureSnapshot(
  state: WorkspaceState,
  label: string,
  options?: {
    draftSnapshot?: WorkspaceDraftSnapshot | null;
    restoreDraftOnlyIfMatches?: WorkspaceDraftSnapshot | null;
  },
): WorkspaceUndoSnapshot | null {
  if (!state.analysis) return null;
  return {
    label,
    analysis: state.analysis,
    sources: state.sources,
    piiEntries: state.piiEntries,
    turns: state.turns,
    dismissedGapIds: state.dismissedGapIds,
    askedGapIds: state.askedGapIds,
    loopStatus: state.loopStatus,
    readyNote: state.readyNote,
    verificationMeta: state.verificationMeta,
    phaseBStatus: state.phaseBStatus,
    draftSnapshot: options?.draftSnapshot ?? null,
    restoreDraftOnlyIfMatches: options?.restoreDraftOnlyIfMatches ?? null,
  };
}

function pushBounded(
  stack: readonly WorkspaceUndoSnapshot[],
  entry: WorkspaceUndoSnapshot | null,
): WorkspaceUndoSnapshot[] {
  if (!entry) return [...stack];
  const next = [...stack, entry];
  return next.length > MAX_HISTORY_DEPTH
    ? next.slice(next.length - MAX_HISTORY_DEPTH)
    : next;
}

function pushHistory(
  state: WorkspaceState,
  label: string,
  options?: { includeDraft?: boolean },
): Pick<WorkspaceState, 'undoStack' | 'redoStack'> {
  const entry = captureSnapshot(state, label, {
    draftSnapshot: options?.includeDraft ? captureDraft(state) : null,
  });
  return {
    undoStack: pushBounded(state.undoStack, entry),
    redoStack: [],
  };
}

function uniqueStrings(values: readonly string[]): string[] {
  return Array.from(new Set(values));
}

function deriveLoopStatus(
  analysis: BriefAnalysis,
  dismissedGapIds: readonly string[],
): WorkspaceLoopStatus {
  const hasOpenQuestions = analysis.questions.some(
    (q) => !q.dismissed && !isQuestionResolved(q),
  );
  if (hasOpenQuestions) return 'open';
  return isBriefEstimateReady(analysis, { dismissedGapIds }) ? 'ready' : 'open';
}

function mergePiiEntries(
  existing: readonly PiiEntry[],
  incoming: readonly PiiEntry[] | undefined,
): PiiEntry[] {
  if (!incoming || incoming.length === 0) return [...existing];
  const seen = new Set(existing.map((e) => e.placeholder));
  const out = [...existing];
  for (const entry of incoming) {
    if (seen.has(entry.placeholder)) continue;
    seen.add(entry.placeholder);
    out.push(entry);
  }
  return out;
}

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  switch (action.type) {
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
        sourceWarning = null,
        submittedAt = new Date().toISOString(),
      } = action.payload;

      const firstSource: SourceEntry = {
        id: 'src-1',
        label: 'Source 1: Original brief',
        text: rawText,
        submittedAt,
        piiEntries: [...piiEntries],
        warning: sourceWarning,
      };
      const askedGapIds = uniqueStrings(
        analysis.questions.flatMap((q) => q.linkedGapIds),
      );
      const nextLoopStatus = deriveLoopStatus(analysis, []);

      return {
        ...state,
        rawText,
        sources: [firstSource],
        piiEntries: [...piiEntries],
        projectTypeOverride,
        analysis,
        verificationMeta,
        source,
        phaseBStatus,
        activeSampleId,
        turns: [],
        dismissedGapIds: [],
        askedGapIds,
        loopStatus: nextLoopStatus,
        readyNote: null,
        questionsError: null,
        composerText: '',
        stagedSelections: {},
        copiedQuestionsSnapshot: null,
        undoStack: [],
        redoStack: [],
        revision: state.revision + 1,
      };
    }

    case 'COMMIT_UPDATE': {
      const {
        analysis,
        sourceEntry = null,
        newPiiEntries,
        turnRecord = null,
        verificationMeta,
        clearDraft = true,
      } = action.payload;

      const history = pushHistory(state, 'Update brief', {
        includeDraft: clearDraft,
      });
      const nextSources = sourceEntry
        ? [...state.sources, sourceEntry]
        : state.sources;
      const nextPiiEntries = mergePiiEntries(
        state.piiEntries,
        newPiiEntries ?? sourceEntry?.piiEntries,
      );
      const nextTurns = turnRecord ? [...state.turns, turnRecord] : state.turns;

      return {
        ...state,
        sources: nextSources,
        piiEntries: nextPiiEntries,
        analysis,
        verificationMeta: verificationMeta ?? state.verificationMeta,
        turns: nextTurns,
        composerText: clearDraft ? '' : state.composerText,
        stagedSelections: clearDraft ? {} : state.stagedSelections,
        questionsError: null,
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'SET_LOOP_STATUS':
      return {
        ...state,
        loopStatus: action.payload.loopStatus,
        readyNote:
          action.payload.readyNote !== undefined
            ? action.payload.readyNote
            : state.readyNote,
        questionsError:
          action.payload.questionsError !== undefined
            ? action.payload.questionsError
            : action.payload.loopStatus === 'error'
              ? state.questionsError
              : null,
      };

    case 'MERGE_QUESTIONS': {
      if (!state.analysis) return state;
      const {
        questions: incoming,
        phaseBStatus,
        loopStatus,
        readyNote = null,
        askedGapIds: extraAsked = [],
      } = action.payload;

      // Preserve answered, needs_confirmation, dismissed, and custom questions.
      const kept = state.analysis.questions.filter(
        (q) =>
          q.isCustom ||
          q.dismissed ||
          isQuestionResolved(q) ||
          q.responseStatus === 'needs_confirmation',
      );
      const existingOpenById = new Map(
        state.analysis.questions
          .filter((q) => !kept.includes(q))
          .map((q) => [q.id, q]),
      );
      const usedIds = new Set(kept.map((q) => q.id));
      const makeUniqueQuestion = (q: ClarifyingQuestion): ClarifyingQuestion => {
        if (!usedIds.has(q.id)) {
          usedIds.add(q.id);
          return q;
        }
        let suffix = 2;
        while (usedIds.has(`${q.id}-${suffix}`)) {
          suffix += 1;
        }
        const nextId = `${q.id}-${suffix}`;
        usedIds.add(nextId);
        return {
          ...q,
          id: nextId,
          options: q.options.map((opt) => ({
            ...opt,
            id: `${nextId}-${opt.label.toLowerCase()}`,
          })),
        };
      };

      const appended: ClarifyingQuestion[] = [];
      for (const q of incoming) {
        // Skip duplicate question covering an already-dismissed gap only (if ALL linked gaps dismissed)
        if (
          q.linkedGapIds.length > 0 &&
          q.linkedGapIds.every((id) => state.dismissedGapIds.includes(id))
        ) {
          continue;
        }
        // Keep existing open question object if already present (preserves staged selection)
        const existingOpen = existingOpenById.get(q.id);
        if (existingOpen && !usedIds.has(existingOpen.id)) {
          usedIds.add(existingOpen.id);
          appended.push(existingOpen);
          continue;
        }
        // Never drop a fresh follow-up question just because the LLM reused an ID
        // like "q-1" or "q-currency" from an already-answered or dismissed question.
        appended.push(makeUniqueQuestion(q));
      }

      const nextQuestions = [...kept, ...appended];
      const nextAsked = uniqueStrings([
        ...state.askedGapIds,
        ...extraAsked,
        ...appended.flatMap((q) => q.linkedGapIds),
      ]);

      return {
        ...state,
        analysis: {
          ...state.analysis,
          questions: nextQuestions,
        },
        phaseBStatus,
        loopStatus,
        readyNote,
        questionsError: null,
        askedGapIds: nextAsked,
      };
    }

    case 'SET_COMPOSER_TEXT':
      if (state.composerText === action.payload.text) return state;
      return { ...state, composerText: action.payload.text };

    case 'TOGGLE_STAGED_OPTION': {
      const { questionId, optionId } = action.payload;
      const current = state.stagedSelections[questionId];
      const next = { ...state.stagedSelections };
      if (current === optionId) {
        delete next[questionId];
      } else {
        next[questionId] = optionId;
      }
      return { ...state, stagedSelections: next };
    }

    case 'REMOVE_STAGED_OPTION': {
      if (!(action.payload.questionId in state.stagedSelections)) return state;
      const next = { ...state.stagedSelections };
      delete next[action.payload.questionId];
      return { ...state, stagedSelections: next };
    }

    case 'CLEAR_STAGED_DRAFT':
      if (
        state.composerText === '' &&
        Object.keys(state.stagedSelections).length === 0
      ) {
        return state;
      }
      return { ...state, composerText: '', stagedSelections: {} };

    case 'SET_COPIED_SNAPSHOT':
      return { ...state, copiedQuestionsSnapshot: action.payload.snapshot };

    case 'UPDATE_FIELD': {
      if (!state.analysis) return state;
      const { fieldKey, label, value, currencyConfirmed } = action.payload;
      const fieldLabel = label ?? FIELD_LABELS[fieldKey];
      const history = pushHistory(state, `Edit ${fieldLabel}`);
      const trimmed = value === null ? null : value.trim();
      const idx = state.analysis.fields.findIndex((f) => f.key === fieldKey);
      const fields = [...state.analysis.fields];

      if (idx !== -1) {
        const nextValue = trimmed && trimmed.length > 0 ? trimmed : null;
        const valueChanged =
          normalizeText(fields[idx].value ?? '') !==
          normalizeText(nextValue ?? '');
        fields[idx] = {
          ...fields[idx],
          value: nextValue,
          origin: 'user_override',
          ...(valueChanged
            ? { spanIds: [], sourceQuestionId: undefined }
            : {}),
          ...(currencyConfirmed !== undefined ? { currencyConfirmed } : {}),
        };
      } else {
        fields.push({
          id: `f-${fieldKey}`,
          key: fieldKey,
          label: fieldLabel,
          value: trimmed && trimmed.length > 0 ? trimmed : null,
          origin: 'user_override',
          spanIds: [],
          ...(currencyConfirmed !== undefined ? { currencyConfirmed } : {}),
        });
      }

      const draft = { ...state.analysis, fields };
      const conflicts = recheckClashes(draft, new Set([fieldKey]), {
        dismissedGapIds: state.dismissedGapIds,
      });
      const nextAnalysis = { ...draft, conflicts };

      return {
        ...state,
        analysis: nextAnalysis,
        loopStatus: deriveLoopStatus(nextAnalysis, state.dismissedGapIds),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'CONFIRM_FIELD': {
      if (!state.analysis) return state;
      const target = state.analysis.fields.find(
        (f) => f.id === action.payload.fieldId,
      );
      if (!target || target.origin === 'user_override') return state;
      const history = pushHistory(state, `Confirm ${target.label}`);
      const fields = state.analysis.fields.map((f) =>
        f.id === action.payload.fieldId
          ? { ...f, origin: 'user_override' as const }
          : f,
      );
      const nextAnalysis = { ...state.analysis, fields };
      return {
        ...state,
        analysis: nextAnalysis,
        loopStatus: deriveLoopStatus(nextAnalysis, state.dismissedGapIds),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'TOGGLE_CHECKLIST_EXCLUDED': {
      if (!state.analysis) return state;
      const target = state.analysis.checklist.find(
        (c) => c.id === action.payload.itemId,
      );
      if (!target) return state;
      const nextExcluded =
        action.payload.excluded !== undefined
          ? action.payload.excluded
          : !target.excluded;
      const history = pushHistory(
        state,
        nextExcluded ? `Exclude ${target.label}` : `Restore ${target.label}`,
      );
      const checklist = state.analysis.checklist.map((c) =>
        c.id === action.payload.itemId
          ? {
              ...c,
              excluded: nextExcluded,
              origin: 'user_override' as const,
            }
          : c,
      );
      const draft = { ...state.analysis, checklist };
      const conflicts = recheckClashes(draft, new Set(['checklist']), {
        dismissedGapIds: state.dismissedGapIds,
      });
      const nextAnalysis = { ...draft, conflicts };
      return {
        ...state,
        analysis: nextAnalysis,
        loopStatus: deriveLoopStatus(nextAnalysis, state.dismissedGapIds),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'CONFIRM_CHECKLIST_ITEM': {
      if (!state.analysis) return state;
      const target = state.analysis.checklist.find(
        (c) => c.id === action.payload.itemId,
      );
      if (
        !target ||
        (target.origin === 'user_override' &&
          target.status === 'confirmed' &&
          !target.excluded)
      ) {
        return state;
      }
      const history = pushHistory(state, `Confirm ${target.label}`);
      const checklist = state.analysis.checklist.map((c) =>
        c.id === action.payload.itemId
          ? {
              ...c,
              origin: 'user_override' as const,
              status: 'confirmed' as const,
              excluded: false,
            }
          : c,
      );
      const draft = { ...state.analysis, checklist };
      const conflicts = recheckClashes(draft, new Set(['checklist']), {
        dismissedGapIds: state.dismissedGapIds,
      });
      const nextAnalysis = { ...draft, conflicts };
      return {
        ...state,
        analysis: nextAnalysis,
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'ADD_CHECKLIST_ITEM': {
      if (!state.analysis) return state;
      const label = action.payload.label.trim();
      if (!label) return state;
      const history = pushHistory(state, `Add ${label}`);
      const used = new Set(state.analysis.checklist.map((c) => c.id));
      let id = `chk-user-${state.analysis.checklist.length + 1}`;
      let n = 2;
      while (used.has(id)) {
        id = `chk-user-${state.analysis.checklist.length + n}`;
        n += 1;
      }
      const checklist = [
        ...state.analysis.checklist,
        {
          id,
          label,
          category: action.payload.category?.trim() || 'Scope',
          origin: 'user_override' as const,
          spanIds: [],
          status: 'confirmed' as const,
          excluded: false,
        },
      ];
      const draft = { ...state.analysis, checklist };
      const conflicts = recheckClashes(draft, new Set(['checklist']), {
        dismissedGapIds: state.dismissedGapIds,
      });
      const nextAnalysis = { ...draft, conflicts };
      return {
        ...state,
        analysis: nextAnalysis,
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'RESOLVE_PENDING_CONFLICT': {
      if (!state.analysis) return state;
      const history = pushHistory(
        state,
        action.payload.decision === 'use_new'
          ? 'Use new value for conflict'
          : 'Keep current value for conflict',
      );
      const { analysis: nextAnalysis } = resolvePendingConflict(
        state.analysis,
        action.payload.conflictId,
        action.payload.decision,
        { dismissedGapIds: state.dismissedGapIds, now: action.payload.now },
      );
      return {
        ...state,
        analysis: nextAnalysis,
        loopStatus: deriveLoopStatus(nextAnalysis, state.dismissedGapIds),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'DISMISS_QUESTION': {
      if (!state.analysis) return state;
      const target = state.analysis.questions.find(
        (q) => q.id === action.payload.questionId,
      );
      if (!target || target.dismissed) return state;
      const history = pushHistory(state, 'Dismiss question');
      const dismissGaps = action.payload.dismissGaps ?? true;
      const questions = state.analysis.questions.map((q) =>
        q.id === target.id ? { ...q, dismissed: true } : q,
      );
      const nextDismissed = dismissGaps
        ? uniqueStrings([...state.dismissedGapIds, ...target.linkedGapIds])
        : state.dismissedGapIds;
      const nextStaged = { ...state.stagedSelections };
      delete nextStaged[target.id];
      const nextAnalysis = { ...state.analysis, questions };
      return {
        ...state,
        analysis: nextAnalysis,
        dismissedGapIds: nextDismissed,
        stagedSelections: nextStaged,
        loopStatus: deriveLoopStatus(nextAnalysis, nextDismissed),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'DISMISS_GAP': {
      if (!state.analysis) return state;
      if (state.dismissedGapIds.includes(action.payload.gapId)) return state;
      const history = pushHistory(state, 'Dismiss gap');
      const nextDismissed = [...state.dismissedGapIds, action.payload.gapId];
      return {
        ...state,
        dismissedGapIds: nextDismissed,
        loopStatus: deriveLoopStatus(state.analysis, nextDismissed),
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'REOPEN_QUESTION': {
      if (!state.analysis) return state;
      const target = state.analysis.questions.find(
        (q) => q.id === action.payload.questionId,
      );
      if (!target) return state;
      const history = pushHistory(state, 'Reopen question');
      const questions = state.analysis.questions.map((q) =>
        q.id === target.id
          ? {
              ...q,
              selectedOptionId: null,
              resolvedValue: null,
              clientResponse: null,
              responseStatus: 'open' as const,
              answerOrigin: undefined,
              answerSpanIds: undefined,
              settledGapIds: [],
              respondedAt: null,
              dismissed: false,
              prismNote: undefined,
            }
          : q,
      );
      // Restore linked gaps if no other still-dismissed question suppresses them.
      const stillDismissedGaps = new Set(
        questions.filter((q) => q.dismissed).flatMap((q) => q.linkedGapIds),
      );
      const restoredGapIds = new Set(
        target.linkedGapIds.filter((id) => !stillDismissedGaps.has(id)),
      );
      const nextDismissedGapIds = target.dismissed
        ? state.dismissedGapIds.filter((id) => !restoredGapIds.has(id))
        : state.dismissedGapIds;
      const nextAnalysis = { ...state.analysis, questions };
      return {
        ...state,
        analysis: nextAnalysis,
        dismissedGapIds: nextDismissedGapIds,
        loopStatus: deriveLoopStatus(nextAnalysis, nextDismissedGapIds),
        readyNote: null,
        ...history,
        revision: state.revision + 1,
      };
    }

    case 'DISMISS_SOURCE_WARNING': {
      const nextSources = state.sources.map((src) =>
        src.id === action.payload.sourceId && src.warning
          ? { ...src, warning: { ...src.warning, dismissed: true } }
          : src,
      );
      return { ...state, sources: nextSources };
    }

    case 'UNDO_LAST_UPDATE': {
      if (state.undoStack.length === 0) return state;
      const snap = state.undoStack[state.undoStack.length - 1];
      const remainingUndo = state.undoStack.slice(0, -1);

      const shouldRestoreDraft =
        snap.draftSnapshot !== null && isDraftEmpty(state);
      const redoEntry = captureSnapshot(state, snap.label, {
        draftSnapshot: shouldRestoreDraft ? captureDraft(state) : null,
        restoreDraftOnlyIfMatches: shouldRestoreDraft
          ? snap.draftSnapshot
          : null,
      });

      return {
        ...state,
        analysis: snap.analysis,
        sources: snap.sources,
        rawText: snap.sources[0]?.text ?? state.rawText,
        piiEntries: snap.piiEntries,
        turns: snap.turns,
        dismissedGapIds: snap.dismissedGapIds,
        askedGapIds: snap.askedGapIds,
        loopStatus: snap.loopStatus,
        readyNote: snap.readyNote,
        verificationMeta: snap.verificationMeta,
        phaseBStatus: snap.phaseBStatus,
        composerText: shouldRestoreDraft
          ? snap.draftSnapshot!.composerText
          : state.composerText,
        stagedSelections: shouldRestoreDraft
          ? { ...snap.draftSnapshot!.stagedSelections }
          : state.stagedSelections,
        questionsError: null,
        undoStack: remainingUndo,
        redoStack: pushBounded(state.redoStack, redoEntry),
        revision: state.revision + 1,
      };
    }

    case 'REDO_LAST_UPDATE': {
      if (state.redoStack.length === 0) return state;
      const snap = state.redoStack[state.redoStack.length - 1];
      const remainingRedo = state.redoStack.slice(0, -1);

      const canRestoreDraft =
        snap.draftSnapshot !== null &&
        (!snap.restoreDraftOnlyIfMatches ||
          draftsMatch(state, snap.restoreDraftOnlyIfMatches));
      const undoEntry = captureSnapshot(state, snap.label, {
        draftSnapshot: canRestoreDraft ? captureDraft(state) : null,
      });

      return {
        ...state,
        analysis: snap.analysis,
        sources: snap.sources,
        rawText: snap.sources[0]?.text ?? state.rawText,
        piiEntries: snap.piiEntries,
        turns: snap.turns,
        dismissedGapIds: snap.dismissedGapIds,
        askedGapIds: snap.askedGapIds,
        loopStatus: snap.loopStatus,
        readyNote: snap.readyNote,
        verificationMeta: snap.verificationMeta,
        phaseBStatus: snap.phaseBStatus,
        composerText: canRestoreDraft
          ? snap.draftSnapshot!.composerText
          : state.composerText,
        stagedSelections: canRestoreDraft
          ? { ...snap.draftSnapshot!.stagedSelections }
          : state.stagedSelections,
        questionsError: null,
        undoStack: pushBounded(state.undoStack, undoEntry),
        redoStack: remainingRedo,
        revision: state.revision + 1,
      };
    }

    case 'SET_PROJECT_TYPE':
      return {
        ...state,
        projectTypeOverride: action.payload.projectType,
      };

    case 'SET_PII_ENABLED':
      return { ...state, piiEnabled: action.payload.enabled };

    case 'SET_MASK_URLS':
      return { ...state, maskUrls: action.payload.enabled };

    case 'SET_MASK_NAMES':
      return { ...state, maskNames: action.payload.enabled };

    case 'RESET_TO_PASTE':
      return {
        ...state,
        rawText: '',
        sources: [],
        piiEntries: [],
        analysis: null,
        verificationMeta: null,
        source: null,
        phaseBStatus: null,
        activeSampleId: null,
        turns: [],
        dismissedGapIds: [],
        askedGapIds: [],
        loopStatus: 'idle',
        readyNote: null,
        questionsError: null,
        composerText: '',
        stagedSelections: {},
        copiedQuestionsSnapshot: null,
        undoStack: [],
        redoStack: [],
        revision: state.revision + 1,
      };

    case 'CLEAR_SESSION':
      return createInitialWorkspaceState();
  }
}
