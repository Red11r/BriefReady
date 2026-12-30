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
  PhaseBStatus,
  ProjectType,
  ResponseSource,
  VerificationMeta,
} from '@/lib/contracts';
import type { PiiEntry } from '@/lib/pii';

export type WorkspacePaneId = 'source' | 'brief' | 'questions';

export type OverrideTarget = 'field' | 'checklist' | 'ambiguous';

export interface WorkspaceState {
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
        piiEntries: [...piiEntries],
        showMasked: false,
        projectTypeOverride,
        analysis,
        verificationMeta,
        source,
        phaseBStatus,
        activeItemId: null,
        activePane: 'source',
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
      for (const existing of state.analysis.questions) {
        existingById.set(existing.id, existing);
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
          mergedById.set(incoming.id, incoming);
          continue;
        }
        // Never overwrite user-resolved questions on Phase B retry
        if (
          existing.selectedOptionId !== null ||
          existing.resolvedValue !== null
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
  }
}
