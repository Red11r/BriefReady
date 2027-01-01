import { describe, expect, it } from 'vitest';
import type { BriefAnalysis, VerificationMeta } from '@/lib/contracts';
import {
  MAX_HISTORY_DEPTH,
  SESSION_STORAGE_KEY,
  clearSessionState,
  createInitialProjectsState,
  createInitialWorkspaceState,
  loadSessionState,
  saveProjectsState,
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

      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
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
      expect(migrated?.undoStack).toEqual([]);
      expect(migrated?.redoStack).toEqual([]);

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
    expect(state.undoStack).toHaveLength(1);
    expect(state.redoStack).toEqual([]);

    // Undo restores prior brief AND submitted composer text + staged chip!
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    expect(state.sources).toHaveLength(1);
    expect(state.composerText).toBe('Also add UPI later');
    expect(state.stagedSelections).toEqual({ 'q-1': 'o-b' });
    expect(state.undoStack).toEqual([]);
    expect(state.redoStack).toHaveLength(1);

    // Exclude checklist item (never deletes) — new committed mutation clears redoStack
    state = workspaceReducer(state, {
      type: 'TOGGLE_CHECKLIST_EXCLUDED',
      payload: { itemId: 'chk-1' },
    });
    expect(state.redoStack).toEqual([]);
    expect(state.undoStack).toHaveLength(1);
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

  it('supports multi-step undo/redo, preserves metadata and MERGE_QUESTIONS, guards no-ops, protects drafts, caps depth, and strips history on save', () => {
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
      },
    });

    // Step 1: Commit update with new verificationMeta and clearDraft
    state = workspaceReducer(state, {
      type: 'SET_COMPOSER_TEXT',
      payload: { text: 'Budget is 80k' },
    });
    const updatedMeta: VerificationMeta = {
      ...MINIMAL_META,
      totalSpans: 2,
      exactCount: 2,
    };
    state = workspaceReducer(state, {
      type: 'COMMIT_UPDATE',
      payload: {
        analysis: { ...state.analysis! },
        verificationMeta: updatedMeta,
        clearDraft: true,
        sourceEntry: {
          id: 'src-2',
          label: 'Source 2: Follow-up',
          text: 'Budget is 80k',
          submittedAt: '2026-12-31T12:00:00.000Z',
          piiEntries: [],
        },
      },
    });

    // Phase B refreshes questions & phaseBStatus after commit (not a separate history step)
    state = workspaceReducer(state, {
      type: 'MERGE_QUESTIONS',
      payload: {
        questions: [
          {
            id: 'q-2',
            rank: 2,
            prompt: 'Timeline?',
            kind: 'missing',
            tag: 'Timeline',
            linkedGapIds: ['miss-timeline'],
            options: [
              { id: 'q2-a', label: 'A', text: '1 month' },
              { id: 'q2-b', label: 'B', text: '2 months' },
            ],
            selectedOptionId: null,
            resolvedValue: null,
          },
        ],
        phaseBStatus: 'skipped',
        loopStatus: 'open',
      },
    });

    // Step 2: Edit field
    state = workspaceReducer(state, {
      type: 'UPDATE_FIELD',
      payload: { fieldKey: 'goal', value: 'Gym membership app' },
    });

    // Step 3: Dismiss the newly generated open question q-2
    state = workspaceReducer(state, {
      type: 'DISMISS_QUESTION',
      payload: { questionId: 'q-2' },
    });

    expect(state.undoStack.map((s) => s.label)).toEqual([
      'Update brief',
      'Edit Goal',
      'Dismiss question',
    ]);

    // Undo step 3 -> redoStack keeps it even across draft typing & chip toggles
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    expect(state.analysis?.questions.find((q) => q.id === 'q-2')?.dismissed).toBeFalsy();
    expect(state.redoStack).toHaveLength(1);

    state = workspaceReducer(state, {
      type: 'SET_COMPOSER_TEXT',
      payload: { text: 'Draft typed while undone' },
    });
    expect(state.redoStack).toHaveLength(1);

    // Clear composer before testing empty-draft restore on commit undo
    state = workspaceReducer(state, { type: 'CLEAR_STAGED_DRAFT' });
    expect(state.redoStack).toHaveLength(1);

    // Undo step 2 (Edit Goal) -> restores previous goal, does not touch draft
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    expect(state.analysis?.fields[0].value).toBe('Gym app');
    expect(state.redoStack).toHaveLength(2);

    // No-op confirm on already user_override field does not push history or wipe redoStack
    const revBeforeNoop = state.revision;
    state = workspaceReducer(state, {
      type: 'UPDATE_FIELD',
      payload: { fieldKey: 'budget', value: '80k' },
    });
    // Undo that budget edit so we have a redo entry again
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    const revAfterUndo = state.revision;
    // Now f-goal is still 'quote' so confirm it once, then test second confirm is a no-op
    state = workspaceReducer(state, {
      type: 'CONFIRM_FIELD',
      payload: { fieldId: 'f-goal' },
    });
    state = workspaceReducer(state, {
      type: 'CONFIRM_CHECKLIST_ITEM',
      payload: { itemId: 'chk-1' },
    });
    // Undo the checklist confirm so redoStack is non-empty, then re-confirm a user_override field
    state = workspaceReducer(state, { type: 'UNDO_LAST_UPDATE' });
    const revBeforeSecondConfirm = state.revision;
    const undoLenBeforeNoop = state.undoStack.length;
    const redoLenBeforeNoop = state.redoStack.length;
    state = workspaceReducer(state, {
      type: 'CONFIRM_FIELD',
      payload: { fieldId: 'f-goal' },
    });
    expect(state.revision).toBe(revBeforeSecondConfirm);
    expect(state.undoStack).toHaveLength(undoLenBeforeNoop);
    expect(state.redoStack).toHaveLength(redoLenBeforeNoop);
    expect(revAfterUndo).toBeGreaterThan(revBeforeNoop);

    // Test fresh undo/redo across COMMIT_UPDATE + MERGE_QUESTIONS + draft protection
    let fresh = workspaceReducer(createInitialWorkspaceState(), {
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
              excluded: false,
            },
          ],
        },
        verificationMeta: MINIMAL_META,
        source: 'live',
        phaseBStatus: 'ok',
      },
    });
    fresh = workspaceReducer(fresh, {
      type: 'SET_COMPOSER_TEXT',
      payload: { text: 'Original follow-up' },
    });
    fresh = workspaceReducer(fresh, {
      type: 'COMMIT_UPDATE',
      payload: {
        analysis: fresh.analysis!,
        verificationMeta: updatedMeta,
        clearDraft: true,
        sourceEntry: {
          id: 'src-2',
          label: 'Source 2: Follow-up',
          text: 'Original follow-up',
          submittedAt: '2026-12-31T12:00:00.000Z',
          piiEntries: [],
        },
      },
    });
    fresh = workspaceReducer(fresh, {
      type: 'MERGE_QUESTIONS',
      payload: {
        questions: [
          {
            id: 'q-2',
            rank: 1,
            prompt: 'Timeline?',
            kind: 'missing',
            tag: 'Timeline',
            linkedGapIds: ['miss-timeline'],
            options: [
              { id: 'q2-a', label: 'A', text: '1 month' },
              { id: 'q2-b', label: 'B', text: '2 months' },
            ],
            selectedOptionId: null,
            resolvedValue: null,
          },
        ],
        phaseBStatus: 'skipped',
        loopStatus: 'open',
      },
    });

    // Undo restores verificationMeta, phaseBStatus, AND submitted draft (since current draft is empty)
    fresh = workspaceReducer(fresh, { type: 'UNDO_LAST_UPDATE' });
    expect(fresh.sources).toHaveLength(1);
    expect(fresh.verificationMeta).toEqual(MINIMAL_META);
    expect(fresh.phaseBStatus).toBe('ok');
    expect(fresh.analysis?.questions).toHaveLength(0);
    expect(fresh.composerText).toBe('Original follow-up');

    // Redo restores updatedMeta, phaseBStatus='skipped', generated q-2, and clears unchanged restored draft
    fresh = workspaceReducer(fresh, { type: 'REDO_LAST_UPDATE' });
    expect(fresh.sources).toHaveLength(2);
    expect(fresh.verificationMeta).toEqual(updatedMeta);
    expect(fresh.phaseBStatus).toBe('skipped');
    expect(fresh.analysis?.questions).toHaveLength(1);
    expect(fresh.composerText).toBe('');

    // Undo does NOT clobber a new non-empty draft typed after commit
    fresh = workspaceReducer(fresh, {
      type: 'SET_COMPOSER_TEXT',
      payload: { text: 'New draft in progress' },
    });
    fresh = workspaceReducer(fresh, { type: 'UNDO_LAST_UPDATE' });
    expect(fresh.sources).toHaveLength(1);
    expect(fresh.composerText).toBe('New draft in progress');

    // Stack caps at MAX_HISTORY_DEPTH
    let capped = fresh;
    for (let i = 0; i < MAX_HISTORY_DEPTH + 5; i += 1) {
      capped = workspaceReducer(capped, {
        type: 'UPDATE_FIELD',
        payload: { fieldKey: 'goal', value: `Goal ${i}` },
      });
    }
    expect(capped.undoStack).toHaveLength(MAX_HISTORY_DEPTH);
    expect(capped.redoStack).toEqual([]);

    // saveProjectsState strips undoStack & redoStack eagerly
    const withRedo = workspaceReducer(capped, { type: 'UNDO_LAST_UPDATE' });
    expect(withRedo.undoStack.length).toBeGreaterThan(0);
    expect(withRedo.redoStack.length).toBe(1);
    withMockSessionStorage(({ store }) => {
      const baseProjects = createInitialProjectsState();
      saveProjectsState({
        ...baseProjects,
        projects: [
          { ...baseProjects.projects[0], workspace: withRedo },
        ],
      });
      const serialized = Array.from(store.values())[0];
      expect(serialized).not.toContain('"undoStack"');
      expect(serialized).not.toContain('"redoStack"');
    });

    // RESET_TO_PASTE and CLEAR_SESSION clear both stacks
    const reset = workspaceReducer(withRedo, { type: 'RESET_TO_PASTE' });
    expect(reset.undoStack).toEqual([]);
    expect(reset.redoStack).toEqual([]);

    const cleared = workspaceReducer(withRedo, { type: 'CLEAR_SESSION' });
    expect(cleared.undoStack).toEqual([]);
    expect(cleared.redoStack).toEqual([]);
  });

  it('clears spanIds and sourceQuestionId on value-changing manual edits but preserves them on confirm', () => {
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: 'Budget 50k',
        analysis: {
          isProjectRequest: true,
          detectedProjectType: 'website',
          spans: [
            {
              id: 'sp-1',
              sourceId: 'src-1',
              quote: 'Budget 50k',
              start: 0,
              end: 10,
              offsetHint: 0,
              kind: 'fact',
              linkedItemIds: ['f-budget'],
              verificationStatus: 'exact',
            },
          ],
          ambiguousItems: [],
          missingItems: [],
          fields: [
            {
              id: 'f-budget',
              key: 'budget',
              label: 'Budget',
              value: '50k',
              origin: 'quote',
              spanIds: ['sp-1'],
              sourceQuestionId: 'q-1',
            },
          ],
          checklist: [],
          questions: [],
          conflicts: [],
        },
        verificationMeta: {
          totalSpans: 1,
          exactCount: 1,
          normalizedCount: 0,
          unverifiedCount: 0,
          downgradedItemIds: [],
          durationMs: 1,
          clashRuleCount: 4,
        },
        source: 'live',
        phaseBStatus: 'skipped',
      },
    });

    // Confirm preserves provenance links
    state = workspaceReducer(state, {
      type: 'CONFIRM_FIELD',
      payload: { fieldId: 'f-budget' },
    });
    expect(state.analysis?.fields[0].spanIds).toEqual(['sp-1']);
    expect(state.analysis?.fields[0].sourceQuestionId).toBe('q-1');

    // Editing to the identical value keeps provenance links
    state = workspaceReducer(state, {
      type: 'UPDATE_FIELD',
      payload: { fieldKey: 'budget', value: '  50k  ' },
    });
    expect(state.analysis?.fields[0].spanIds).toEqual(['sp-1']);
    expect(state.analysis?.fields[0].sourceQuestionId).toBe('q-1');

    // Editing to a different manual value clears provenance links
    state = workspaceReducer(state, {
      type: 'UPDATE_FIELD',
      payload: { fieldKey: 'budget', value: '75k INR' },
    });
    expect(state.analysis?.fields[0].spanIds).toEqual([]);
    expect(state.analysis?.fields[0].sourceQuestionId).toBeUndefined();
  });
});
