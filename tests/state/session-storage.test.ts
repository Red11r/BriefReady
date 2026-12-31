import { describe, expect, it } from 'vitest';
import type { BriefAnalysis, VerificationMeta } from '@/lib/contracts';
import {
  clearSessionState,
  createInitialWorkspaceState,
  loadSessionState,
  saveSessionState,
  workspaceReducer,
} from '@/lib/state';
import { withMockSessionStorage } from '../helpers/session-storage';

const MINIMAL_ANALYSIS: BriefAnalysis = {
  isProjectRequest: true,
  detectedProjectType: 'mobile_app',
  spans: [
    {
      id: 'sp-1',
      quote: 'Need an app for my gym',
      start: 0,
      end: 22,
      offsetHint: 0,
      kind: 'fact',
      linkedItemIds: ['f-goal'],
      verificationStatus: 'exact',
    },
  ],
  ambiguousItems: [],
  missingItems: [],
  fields: [
    {
      id: 'f-goal',
      key: 'goal',
      label: 'Goal',
      value: 'Gym app',
      origin: 'quote',
      spanIds: ['sp-1'],
    },
  ],
  checklist: [],
  questions: [],
  conflicts: [],
};

const MINIMAL_META: VerificationMeta = {
  totalSpans: 1,
  exactCount: 1,
  normalizedCount: 0,
  unverifiedCount: 0,
  downgradedItemIds: [],
  durationMs: 0,
  clashRuleCount: 4,
};

describe('workspaceReducer & session-storage', () => {
  it('persists, validates, handles quota/corruption, and clears sessionStorage', () => {
    withMockSessionStorage(({ store, storage, setWindowStorage }) => {
      const state = workspaceReducer(createInitialWorkspaceState(), {
        type: 'LOAD_ANALYSIS',
        payload: {
          rawText: 'Need an app for my gym',
          analysis: MINIMAL_ANALYSIS,
          verificationMeta: MINIMAL_META,
          source: 'live',
          phaseBStatus: 'ok',
          piiEntries: [
            {
              id: 'pii-1',
              kind: 'email',
              placeholder: '[EMAIL_1]',
              original: 'a@b.com',
              origStart: 0,
              origEnd: 7,
              maskedStart: 0,
              maskedEnd: 9,
            },
          ],
        },
      });

      saveSessionState(state);
      const reloaded = loadSessionState();
      expect(reloaded).not.toBeNull();
      expect(reloaded?.rawText).toBe(state.rawText);
      expect(reloaded?.sources).toHaveLength(1);
      expect(reloaded?.sources[0].id).toBe('src-1');
      expect(reloaded?.sources[0].text).toBe('Need an app for my gym');
      expect(reloaded?.analysis).toEqual(state.analysis);

      // Legacy v1 payload without `sources` migrates automatically to src-1
      const { sources: _sources, ...legacyPayload } = state;
      void _sources;
      storage.setItem('briefready.session.v1', JSON.stringify(legacyPayload));
      const migrated = loadSessionState();
      expect(migrated?.sources).toHaveLength(1);
      expect(migrated?.sources[0].id).toBe('src-1');
      expect(migrated?.sources[0].label).toBe('Source 1: Original brief');
      expect(migrated?.sources[0].text).toBe('Need an app for my gym');
      expect(migrated?.loopStatus).toBe('open');
      expect(migrated?.undo).toBeNull();

      // Corrupt JSON rejected
      storage.setItem('briefready.session.v1', '{bad json');
      expect(loadSessionState()).toBeNull();

      // Negative / inverted PII offsets rejected
      storage.setItem(
        'briefready.session.v1',
        JSON.stringify({
          ...state,
          piiEntries: [{ ...state.piiEntries[0], origStart: -1, origEnd: 5 }],
        }),
      );
      expect(loadSessionState()).toBeNull();

      storage.setItem(
        'briefready.session.v1',
        JSON.stringify({
          ...state,
          piiEntries: [{ ...state.piiEntries[0], maskedStart: 10, maskedEnd: 2 }],
        }),
      );
      expect(loadSessionState()).toBeNull();

      // >15k rawText rejected
      storage.setItem(
        'briefready.session.v1',
        JSON.stringify({
          ...state,
          rawText: 'a'.repeat(15_001),
        }),
      );
      expect(loadSessionState()).toBeNull();

      clearSessionState();
      expect(store.size).toBe(0);

      // Quota error safely swallowed
      setWindowStorage({
        ...storage,
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      });
      expect(() => saveSessionState(state)).not.toThrow();
    });
  });

  it('supports multi-turn draft, commit, undo (restoring draft), inline edits, dismiss/reopen, and merge questions', () => {
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: 'Need an app for my gym',
        analysis: {
          ...MINIMAL_ANALYSIS,
          checklist: [
            {
              id: 'chk-1',
              label: 'Member check-in',
              category: 'Core',
              origin: 'quote',
              spanIds: [],
              status: 'confirmed',
            },
          ],
          questions: [
            {
              id: 'q-1',
              rank: 1,
              prompt: 'Target budget?',
              kind: 'missing',
              tag: 'Budget',
              linkedGapIds: ['miss-budget'],
              options: [
                { id: 'o-a', label: 'A', text: 'Under ₹50k' },
                { id: 'o-b', label: 'B', text: '₹50k–₹1L' },
              ],
              selectedOptionId: null,
              resolvedValue: null,
            },
          ],
        },
        verificationMeta: MINIMAL_META,
        source: 'live',
        phaseBStatus: 'ok',
        sourceWarning: {
          kind: 'missed_info',
          message: 'Possible missed detail.',
          dismissed: false,
        },
      },
    });

    // Stage option + composer text
    state = workspaceReducer(state, {
      type: 'TOGGLE_STAGED_OPTION',
      payload: { questionId: 'q-1', optionId: 'o-a' },
    });
    state = workspaceReducer(state, {
      type: 'SET_COMPOSER_TEXT',
      payload: { text: 'Also add UPI later' },
    });
    expect(state.stagedSelections['q-1']).toBe('o-a');
    expect(state.composerText).toBe('Also add UPI later');

    // Toggle same option off removes chip
    state = workspaceReducer(state, {
      type: 'TOGGLE_STAGED_OPTION',
      payload: { questionId: 'q-1', optionId: 'o-a' },
    });
    expect(state.stagedSelections['q-1']).toBeUndefined();

    // Stage again and commit update
    state = workspaceReducer(state, {
      type: 'TOGGLE_STAGED_OPTION',
      payload: { questionId: 'q-1', optionId: 'o-b' },
    });
    const revBefore = state.revision;
    state = workspaceReducer(state, {
      type: 'COMMIT_UPDATE',
      payload: {
        analysis: {
          ...state.analysis!,
          questions: state.analysis!.questions.map((q) => ({
            ...q,
            selectedOptionId: 'o-b',
            resolvedValue: '₹50k–₹1L',
            responseStatus: 'answered_option' as const,
            answerOrigin: 'user_override' as const,
            settledGapIds: ['miss-budget'],
          })),
        },
        sourceEntry: {
          id: 'src-2',
          label: 'Source 2: Follow-up',
          text: 'Also add UPI later',
          submittedAt: '2026-12-31T12:00:00.000Z',
          piiEntries: [],
        },
      },
    });
    expect(state.revision).toBe(revBefore + 1);
    expect(state.sources).toHaveLength(2);
    expect(state.composerText).toBe('');
    expect(state.stagedSelections).toEqual({});
    expect(state.undo).not.toBeNull();

    // Undo restores prior brief AND submitted composer text + staged chip!
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    expect(state.sources).toHaveLength(1);
    expect(state.composerText).toBe('Also add UPI later');
    expect(state.stagedSelections).toEqual({ 'q-1': 'o-b' });
    expect(state.undo).toBeNull();

    // Exclude checklist item (never deletes)
    state = workspaceReducer(state, {
      type: 'TOGGLE_CHECKLIST_EXCLUDED',
      payload: { itemId: 'chk-1' },
    });
    expect(state.analysis?.checklist).toHaveLength(1);
    expect(state.analysis?.checklist[0].excluded).toBe(true);

    // Dismiss source warning
    state = workspaceReducer(state, {
      type: 'DISMISS_SOURCE_WARNING',
      payload: { sourceId: 'src-1' },
    });
    expect(state.sources[0].warning?.dismissed).toBe(true);

    // Dismiss question -> adds linkedGapIds to dismissedGapIds
    state = workspaceReducer(state, {
      type: 'DISMISS_QUESTION',
      payload: { questionId: 'q-1' },
    });
    expect(state.dismissedGapIds).toContain('miss-budget');
    expect(state.stagedSelections['q-1']).toBeUndefined();

    // Reopen question clears dismissal/selection and reopens loop
    state = workspaceReducer(state, {
      type: 'REOPEN_QUESTION',
      payload: { questionId: 'q-1' },
    });
    expect(state.analysis?.questions[0].dismissed).toBe(false);
    expect(state.loopStatus).toBe('open');
  });
});
