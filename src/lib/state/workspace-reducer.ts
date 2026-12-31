import { newDraft, snapshotCopy, type Draft, type Sources } from '../brief-draft';
import { reconcileFields, type mergeUpdate } from '../merge-update';
/**
 * Pure workspace state & reducer — zero React imports, zero side effects.
 *
 * Manual edits and status confirmations ALWAYS tag `origin: 'user_override'`
 * so they remain visually distinct from `quote`, `ai_suggestion`, and
 * `needs_review`.
 */
import type {
  BriefAnalysis,
  ClarifyingQuestion,
  FieldKey,
  PhaseBStatus,
  ProjectType,
  QuestionOption,
  ResponseSource,
  VerificationMeta,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';

export type WorkspacePaneId = 'source' | 'brief' | 'questions';

export type OverrideTarget = 'field' | 'checklist' | 'ambiguous';

type UpdateResult = NonNullable<ReturnType<typeof mergeUpdate>>;
export interface WorkspaceState {
  revision: number;
  updateDraft: Draft;
  sources: Sources;
  summary?: string;
  undo?: Pick<WorkspaceState, 'analysis' | 'verificationMeta' | 'sources' | 'piiEntries' |
    'phaseBStatus' | 'updateDraft'>;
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
  | { type: 'SNAPSHOT_COPY'; questions: ClarifyingQuestion[] }
  | { type: 'COMMIT_UPDATE'; result: UpdateResult; revision: number }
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
      type: 'RESOLVE_QUESTION';
      payload: {
        questionId: string;
        optionId: string | null;
        resolvedValue?: string | null;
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
      type: 'SET_CLIENT_RESPONSE';
      payload: {
        questionId: string;
        response: string;
      };
    }
  | {
      type: 'CONFIRM_CLIENT_RESPONSE';
      payload: {
        questionId: string;
        nowIso?: string;
      };
    }
  | {
      type: 'APPLY_RESPONSE_TO_FIELD';
      payload: {
        questionId: string;
        fieldKey: FieldKey;
        fieldLabel: string;
        value: string;
        fieldId?: string;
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
    piiEntries: [],
  };
}

export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  if (action.type === 'SET_UPDATE_TEXT') {
    return { ...state, updateDraft: { ...state.updateDraft, text: action.text } };
  }
  if (action.type === 'SNAPSHOT_COPY') {
    return { ...state, updateDraft: snapshotCopy(state.updateDraft, action.questions) };
  }
  if (action.type === 'STAGE_OPTION') {
    if (action.optionId !== null && !state.analysis?.questions.some(q =>
      !q.dismissed && q.id === action.questionId && q.options.some(o => o.id === action.optionId))) return state;
    const choices = new Map(Object.entries(state.updateDraft.choices));
    if (action.optionId === null) choices.delete(action.questionId);
    else choices.set(action.questionId, action.optionId);
    return { ...state, updateDraft: { ...state.updateDraft, choices: Object.fromEntries(choices) } };
  }
  if (action.type === 'COMMIT_UPDATE') {
    if (action.revision !== state.revision) return state;
    return { ...state, ...action.result, revision: state.revision + 1,
      undo: { analysis: state.analysis, verificationMeta: state.verificationMeta,
        sources: state.sources, piiEntries: state.piiEntries, phaseBStatus: state.phaseBStatus,
        updateDraft: state.updateDraft },
      activeItemId: null, phaseBStatus: 'skipped' };
  }
  if (action.type === 'UNDO_UPDATE') {
    if (!state.undo) return state;
    return { ...state, ...state.undo, undo: undefined, revision: state.revision + 1,
      summary: 'Update undone. Your draft is restored.', activeItemId: null };
  }
  if (action.type === 'MERGE_PHASE_B' && action.revision !== undefined && action.revision !== state.revision) return state;
  const next = reduceWorkspace(state, action);
  if (next === state || action.type === 'MERGE_PHASE_B' ||
      (state.analysis === next.analysis && state.projectTypeOverride === next.projectTypeOverride)) return next;
  if (next.analysis && (action.type === 'EDIT_FIELD' || action.type === 'OVERRIDE_STATUS')) {
    const field = next.analysis.fields.find(f => f.id === (action.type === 'EDIT_FIELD' ? action.payload.fieldId : action.payload.id));
    if (field) {
      next.analysis = structuredClone(next.analysis);
      reconcileFields(next.analysis, new Set([field.key]));
    }
  }
  const choices = Object.entries(next.updateDraft.choices).filter(([id, option]) =>
    !(action.type === 'EDIT_QUESTION' && action.payload.questionId === id) &&
    next.analysis?.questions.some(q => q.id === id && !q.dismissed && q.options.some(o => o.id === option)
      && state.analysis?.questions.find(previous => previous.id === q.id)?.resolvedValue === q.resolvedValue));
  return { ...next, revision: state.revision + 1, undo: undefined, summary: undefined,
    updateDraft: { ...next.updateDraft, choices: Object.fromEntries(choices) } };
}

function reduceWorkspace(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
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
      } = action.payload;

      return {
        ...state,
        rawText,
        updateDraft: newDraft(),
        sources: [{ id: 'original', text: rawText }],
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
      let changed = false;

      const fields = state.analysis.fields.map((field) => {
        if (field.id !== fieldId) return field;
        changed = true;
        return {
          ...field,
          value: normalizedValue,
          spanIds: [],
          origin: 'user_override' as const,
        };
      });

      if (!changed) return state;

      return {
        ...state,
        analysis: {
          ...state.analysis,
          fields,
        },
      };
    }

    case 'OVERRIDE_STATUS': {
      if (!state.analysis) return state;
      const { target, id } = action.payload;

      if (target === 'field') {
        let changed = false;
        const fields = state.analysis.fields.map((field) => {
          if (field.id !== id) return field;
          changed = true;
          return {
            ...field,
            origin: 'user_override' as const,
          };
        });
        if (!changed) return state;
        return {
          ...state,
          analysis: { ...state.analysis, fields },
        };
      }

      if (target === 'checklist') {
        let changed = false;
        const checklist = state.analysis.checklist.map((item) => {
          if (item.id !== id) return item;
          changed = true;
          return {
            ...item,
            origin: 'user_override' as const,
            status: 'confirmed' as const,
          };
        });
        if (!changed) return state;
        return {
          ...state,
          analysis: { ...state.analysis, checklist },
        };
      }

      if (target === 'ambiguous') {
        let changed = false;
        const ambiguousItems = state.analysis.ambiguousItems.map((item) => {
          if (item.id !== id) return item;
          changed = true;
          return {
            ...item,
            origin: 'user_override' as const,
          };
        });
        if (!changed) return state;
        return {
          ...state,
          analysis: { ...state.analysis, ambiguousItems },
        };
      }

      return state;
    }

    case 'RESOLVE_QUESTION': {
      if (!state.analysis) return state;
      const { questionId, optionId, resolvedValue } = action.payload;
      let changed = false;

      const questions = state.analysis.questions.map((question) => {
        if (question.id !== questionId) return question;
        if (
          optionId !== null &&
          !question.options.some((opt) => opt.id === optionId)
        ) {
          return question;
        }
        changed = true;

        let nextResolvedValue: string | null = null;
        if (resolvedValue !== undefined) {
          nextResolvedValue = resolvedValue;
        } else if (optionId !== null) {
          const matchedOption = question.options.find(
            (opt) => opt.id === optionId,
          );
          nextResolvedValue = matchedOption ? matchedOption.text : null;
        }

        return {
          ...question,
          selectedOptionId: optionId,
          resolvedValue: nextResolvedValue,
          clientResponse: optionId !== null ? null : question.clientResponse ?? null,
          responseStatus:
            optionId !== null
              ? ('answered_option' as const)
              : ('open' as const),
          respondedAt: optionId !== null ? new Date().toISOString() : null,
        };
      });

      if (!changed) return state;

      return {
        ...state,
        analysis: {
          ...state.analysis,
          questions,
        },
      };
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
            ? (nextOptions.find((o) => o.id === question.selectedOptionId)
                ?.text ?? question.resolvedValue)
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
      return { ...state, analysis: { ...state.analysis, questions } };
    }

    case 'ADD_QUESTION': {
      if (!state.analysis) return state;
      const prompt = action.payload.prompt.trim();
      if (!prompt) return state;
      const whyItMatters =
        action.payload.whyItMatters.trim() ||
        'Added manually during brief review.';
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
      return {
        ...state,
        analysis: {
          ...state.analysis,
          questions: [...state.analysis.questions, newQuestion],
        },
      };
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
      return { ...state, analysis: { ...state.analysis, questions } };
    }

    case 'SET_CLIENT_RESPONSE': {
      if (!state.analysis) return state;
      const { questionId, response } = action.payload;
      const trimmed = response.trim();
      let changed = false;
      const questions = state.analysis.questions.map((question) => {
        if (question.id !== questionId) return question;
        changed = true;
        if (!trimmed) {
          return {
            ...question,
            clientResponse: null,
            resolvedValue:
              question.selectedOptionId !== null
                ? (question.options.find(
                    (o) => o.id === question.selectedOptionId,
                  )?.text ?? null)
                : null,
            responseStatus:
              question.selectedOptionId !== null
                ? ('answered_option' as const)
                : ('open' as const),
            respondedAt: null,
          };
        }
        return {
          ...question,
          selectedOptionId: null,
          clientResponse: response,
          resolvedValue: trimmed,
          // Always require explicit confirmation before counting toward Readiness.
          responseStatus: 'needs_confirmation' as const,
          respondedAt: null,
        };
      });
      if (!changed) return state;
      return { ...state, analysis: { ...state.analysis, questions } };
    }

    case 'CONFIRM_CLIENT_RESPONSE': {
      if (!state.analysis) return state;
      const { questionId, nowIso } = action.payload;
      let changed = false;
      const questions = state.analysis.questions.map((question) => {
        if (question.id !== questionId) return question;
        const text = (question.clientResponse ?? question.resolvedValue ?? '').trim();
        if (!text) return question;
        changed = true;
        return {
          ...question,
          selectedOptionId: null,
          clientResponse: question.clientResponse ?? text,
          resolvedValue: text,
          responseStatus: 'answered_custom' as const,
          respondedAt: nowIso ?? new Date().toISOString(),
          origin: 'user_override' as const,
        };
      });
      if (!changed) return state;
      return { ...state, analysis: { ...state.analysis, questions } };
    }

    case 'APPLY_RESPONSE_TO_FIELD': {
      if (!state.analysis) return state;
      const { fieldKey, fieldLabel, fieldId } = action.payload;
      const value = action.payload.value.trim();
      if (!value) return state;

      const existingIdx = state.analysis.fields.findIndex(
        (f) => f.key === fieldKey,
      );
      let fields: BriefAnalysis['fields'];
      if (existingIdx >= 0) {
        fields = state.analysis.fields.map((f, idx) =>
          idx === existingIdx
            ? { ...f, value, origin: 'user_override' as const }
            : f,
        );
      } else {
        const existingIds = new Set(state.analysis.fields.map((f) => f.id));
        let nextId = fieldId?.trim() || `fld-user-${fieldKey}`;
        let suffix = 2;
        while (existingIds.has(nextId)) {
          nextId = `fld-user-${fieldKey}-${suffix++}`;
        }
        fields = [
          ...state.analysis.fields,
          {
            id: nextId,
            key: fieldKey,
            label: fieldLabel.trim() || fieldKey,
            value,
            origin: 'user_override',
            spanIds: [],
          },
        ];
      }

      return {
        ...state,
        analysis: { ...state.analysis, fields },
      };
    }

    case 'SET_PROJECT_TYPE': {
      return {
        ...state,
        projectTypeOverride: action.payload.projectType,
      };
    }

    case 'SET_ACTIVE_ITEM': {
      return {
        ...state,
        activeItemId: action.payload.itemId,
      };
    }

    case 'SET_ACTIVE_PANE': {
      return {
        ...state,
        activePane: action.payload.pane,
      };
    }

    case 'MERGE_PHASE_B': {
      if (!state.analysis) return state;
      const { questions: incomingQuestions, phaseBStatus } = action.payload;

      const existingById = new Map<string, ClarifyingQuestion>();
      const coveredGapSignatures = new Set<string>();
      const gapSignature = (ids: readonly string[]) =>
        ids.length > 0 ? [...new Set(ids)].sort().join('|') : '';

      for (const existing of state.analysis.questions) {
        existingById.set(existing.id, existing);
        if (!existing.dismissed && existing.resolvedValue == null) {
          const sig = gapSignature(existing.linkedGapIds);
          if (sig) coveredGapSignatures.add(sig);
        }
      }

      const mergedById = new Map<string, ClarifyingQuestion>(existingById);
      const seenIncomingIds = new Set<string>();
      for (const incoming of incomingQuestions) {
        if (seenIncomingIds.has(incoming.id)) {
          continue;
        }
        seenIncomingIds.add(incoming.id);
        const existing = existingById.get(incoming.id);
        if (!existing) {
          const sig = gapSignature(incoming.linkedGapIds);
          // Avoid duplicating an already-covered gap when Phase B retry generates fresh IDs.
          if (sig && coveredGapSignatures.has(sig)) {
            continue;
          }
          if (sig) coveredGapSignatures.add(sig);
          mergedById.set(incoming.id, incoming);
          continue;
        }
        // Never overwrite user-edited, custom, dismissed, or answered questions on Phase B retry.
        if (
          existing.origin === 'user_override' ||
          existing.isCustom ||
          existing.dismissed ||
          existing.selectedOptionId !== null ||
          (existing.clientResponse !== null && existing.clientResponse !== undefined) ||
          existing.resolvedValue !== null ||
          existing.responseStatus === 'needs_confirmation' ||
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

      const questions = Array.from(mergedById.values()).sort(
        (a, b) => a.rank - b.rank,
      );

      return {
        ...state,
        phaseBStatus,
        analysis: {
          ...state.analysis,
          questions,
        },
      };
    }

    case 'SET_PII_ENABLED': {
      return { ...state, piiEnabled: action.payload.enabled };
    }

    case 'SET_MASK_URLS': {
      return { ...state, maskUrls: action.payload.enabled };
    }

    case 'SET_MASK_NAMES': {
      return { ...state, maskNames: action.payload.enabled };
    }

    case 'SET_SHOW_MASKED': {
      return { ...state, showMasked: action.payload.showMasked };
    }

    case 'RESET_TO_PASTE': {
      return {
        ...state,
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
    }

    case 'CLEAR_SESSION': {
      return createInitialWorkspaceState();
    }
    default: return state;
  }
}
