import { describe, expect, it } from 'vitest';
import type { BriefAnalysis } from '@/lib/contracts';
import {
  computeReadiness,
  getReadinessTone,
  hasUnresolvedGaps,
} from '@/lib/readiness';
import { getSampleById } from '@/lib/samples';
import {
  clearSessionState,
  createInitialWorkspaceState,
  loadSessionState,
  saveSessionState,
  workspaceReducer,
} from '@/lib/state';

function mustGetSample(id: string) {
  const sample = getSampleById(id);
  if (!sample) {
    throw new Error(`Missing sample fixture: ${id}`);
  }
  return sample;
}

describe('hasUnresolvedGaps', () => {
  it('includes unresolved fields and checklist items, but ignores fully confirmed items', () => {
    const sample = mustGetSample('rich-brief').response.analysis;
    const confirmed = {
      ...sample,
      missingItems: [],
      ambiguousItems: [],
      conflicts: [],
      fields: sample.fields.map((field) => ({
        ...field,
        value: field.value ?? 'Confirmed by user',
        origin: 'quote' as const,
      })),
      checklist: sample.checklist.map((item) => ({
        ...item,
        origin: 'quote' as const,
        status: 'confirmed' as const,
      })),
    };

    expect(hasUnresolvedGaps(confirmed)).toBe(false);
    expect(
      hasUnresolvedGaps({
        ...confirmed,
        fields: confirmed.fields.map((field, index) =>
          index === 0 ? { ...field, origin: 'needs_review' as const } : field,
        ),
      }),
    ).toBe(true);
    expect(
      hasUnresolvedGaps({
        ...confirmed,
        checklist: confirmed.checklist.map((item, index) =>
          index === 0 ? { ...item, status: 'tbc' as const } : item,
        ),
      }),
    ).toBe(true);
  });
});

describe('computeReadiness', () => {
  it('scores one-liner low (~10-25%) with zero invented facts', () => {
    const sample = mustGetSample('one-liner');
    const result = computeReadiness(sample.response.analysis);
    expect(result.score).toBeGreaterThanOrEqual(10);
    expect(result.score).toBeLessThanOrEqual(25);
    expect(result.confirmedFields).toBe(2);
    expect(result.openBlockers).toBe(5);
    expect(result.conflictCount).toBe(0);
  });

  it('scores rich-brief high (>=85%)', () => {
    const sample = mustGetSample('rich-brief');
    const result = computeReadiness(sample.response.analysis);
    expect(result.score).toBeGreaterThanOrEqual(85);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.confirmedFields).toBe(8);
    expect(result.totalFields).toBe(8);
    // ai_suggestion checklist item is excluded from confirmed count
    expect(result.confirmedChecklist).toBe(8);
    expect(result.totalChecklist).toBe(9);
  });

  it('excludes needs_review and ai_suggestion items on hinglish-whatsapp', () => {
    const sample = mustGetSample('hinglish-whatsapp');
    const result = computeReadiness(sample.response.analysis);
    // 5 quote checklist items, 1 ai_suggestion, 1 needs_review
    expect(result.confirmedChecklist).toBe(5);
    expect(result.totalChecklist).toBe(7);
    expect(result.unverifiedCount).toBeGreaterThan(0);
  });

  it('scores contradictory-email clearly lower than rich-brief', () => {
    const contradictory = computeReadiness(
      mustGetSample('contradictory-email').response.analysis,
    );
    const rich = computeReadiness(
      mustGetSample('rich-brief').response.analysis,
    );
    expect(contradictory.conflictCount).toBe(2);
    expect(contradictory.score).toBeLessThan(rich.score - 20);
  });

  it('returns score 0 when isProjectRequest is false', () => {
    const nonProject: BriefAnalysis = {
      isProjectRequest: false,
      detectedProjectType: null,
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f1',
          key: 'goal',
          label: 'Goal',
          value: 'Happy birthday!',
          origin: 'quote',
          spanIds: [],
        },
      ],
      checklist: [],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(nonProject);
    expect(result.score).toBe(0);
  });

  it('excludes needs_review, ai_suggestion, and null-value fields from confirmed counts', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-quote',
          key: 'goal',
          label: 'Goal',
          value: 'Booking site',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-empty',
          key: 'budget',
          label: 'Budget',
          value: '   ',
          origin: 'quote',
          spanIds: [],
        },
        {
          id: 'f-null',
          key: 'timeline',
          label: 'Timeline',
          value: null,
          origin: 'user_override',
          spanIds: [],
        },
        {
          id: 'f-ai',
          key: 'audience',
          label: 'Audience',
          value: 'Maybe families',
          origin: 'ai_suggestion',
          spanIds: [],
        },
        {
          id: 'f-unverified',
          key: 'platform',
          label: 'Platform',
          value: 'Native app',
          origin: 'needs_review',
          spanIds: [],
        },
      ],
      checklist: [
        {
          id: 'c-unv',
          label: 'Unverified item',
          category: 'Scope',
          origin: 'quote',
          spanIds: [],
          status: 'needs_review',
        },
        {
          id: 'c-ai',
          label: 'Suggested item',
          category: 'Scope',
          origin: 'ai_suggestion',
          spanIds: [],
          status: 'confirmed',
        },
        {
          id: 'c-ok',
          label: 'Confirmed item',
          category: 'Scope',
          origin: 'user_override',
          spanIds: [],
          status: 'confirmed',
        },
      ],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(analysis);
    expect(result.confirmedFields).toBe(1);
    expect(result.confirmedChecklist).toBe(1);
    expect(result.unverifiedCount).toBe(1);
  });

  it('excludes tbc quote checklist items and avoids double-counting unverified spans vs linked items', () => {
    const analysis: BriefAnalysis = {
      isProjectRequest: true,
      detectedProjectType: 'website',
      spans: [
        {
          id: 'sp-unv-linked',
          quote: 'unverified quote',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: ['f-unv'],
          verificationStatus: 'unverified',
        },
        {
          id: 'sp-unv-orphan',
          quote: 'orphan unverified',
          start: null,
          end: null,
          offsetHint: null,
          kind: 'fact',
          linkedItemIds: [],
          verificationStatus: 'unverified',
        },
      ],
      ambiguousItems: [],
      missingItems: [],
      fields: [
        {
          id: 'f-unv',
          key: 'goal',
          label: 'Goal',
          value: 'Some goal',
          origin: 'needs_review',
          spanIds: ['sp-unv-linked'],
        },
      ],
      checklist: [
        {
          id: 'c-tbc',
          label: 'Maybe SSO',
          category: 'Auth',
          origin: 'quote',
          spanIds: [],
          status: 'tbc',
        },
      ],
      questions: [],
      conflicts: [],
    };
    const result = computeReadiness(analysis);
    expect(result.confirmedChecklist).toBe(0);
    // f-unv + orphan unverified span = 2 (sp-unv-linked is NOT double-counted)
    expect(result.unverifiedCount).toBe(2);
  });

  it('drops unverifiedCount when confirming a downgraded item linked to an unverified span (LIB-1)', () => {
    const sample = mustGetSample('hinglish-whatsapp');
    const before = computeReadiness(sample.response.analysis);
    expect(before.unverifiedCount).toBe(1);

    const state = workspaceReducer(
      workspaceReducer(createInitialWorkspaceState(), {
        type: 'LOAD_ANALYSIS',
        payload: {
          rawText: sample.rawText,
          analysis: sample.response.analysis,
          verificationMeta: sample.response.verificationMeta,
          source: sample.response.source,
          phaseBStatus: sample.response.phaseBStatus,
          activeSampleId: sample.id,
        },
      }),
      {
        type: 'OVERRIDE_STATUS',
        payload: { target: 'checklist', id: 'hw-chk-ig' },
      },
    );

    const after = computeReadiness(state.analysis!);
    expect(after.unverifiedCount).toBe(0);
  });

  it('maps readiness scores to threshold tones', () => {
    expect(getReadinessTone(100)).toBe('verified');
    expect(getReadinessTone(75)).toBe('verified');
    expect(getReadinessTone(74)).toBe('unverified');
    expect(getReadinessTone(40)).toBe('unverified');
    expect(getReadinessTone(39)).toBe('clash');
    expect(getReadinessTone(0)).toBe('clash');
  });
});

describe('workspaceReducer & session-storage', () => {
  it('tags EDIT_FIELD and OVERRIDE_STATUS as user_override and lifts Readiness', () => {
    const sample = mustGetSample('hinglish-whatsapp');
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: sample.rawText,
        analysis: sample.response.analysis,
        verificationMeta: sample.response.verificationMeta,
        source: sample.response.source,
        phaseBStatus: sample.response.phaseBStatus,
        activeSampleId: sample.id,
      },
    });

    const before = computeReadiness(state.analysis!);

    // Confirm unverified checklist item
    state = workspaceReducer(state, {
      type: 'OVERRIDE_STATUS',
      payload: { target: 'checklist', id: 'hw-chk-ig' },
    });
    const confirmedItem = state.analysis!.checklist.find(
      (c) => c.id === 'hw-chk-ig',
    );
    expect(confirmedItem?.origin).toBe('user_override');
    expect(confirmedItem?.status).toBe('confirmed');

    // Edit an existing field
    state = workspaceReducer(state, {
      type: 'EDIT_FIELD',
      payload: { fieldId: 'hw-fld-platform', value: 'Next.js responsive web storefront' },
    });
    const editedField = state.analysis!.fields.find(
      (f) => f.id === 'hw-fld-platform',
    );
    expect(editedField?.origin).toBe('user_override');
    expect(editedField?.value).toBe('Next.js responsive web storefront');

    // Resolve blocker question hw-q-1 (budget)
    state = workspaceReducer(state, {
      type: 'RESOLVE_QUESTION',
      payload: { questionId: 'hw-q-1', optionId: 'hw-q-1-b' },
    });
    const resolvedQ = state.analysis!.questions.find((q) => q.id === 'hw-q-1');
    expect(resolvedQ?.selectedOptionId).toBe('hw-q-1-b');
    expect(resolvedQ?.resolvedValue).toContain('₹25,000–₹60,000');

    const after = computeReadiness(state.analysis!);
    expect(after.confirmedChecklist).toBe(before.confirmedChecklist + 1);
    expect(after.score).toBeGreaterThan(before.score);
  });

  it('preserves user-resolved questions during MERGE_PHASE_B', () => {
    const sample = mustGetSample('one-liner');
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: sample.rawText,
        analysis: sample.response.analysis,
        verificationMeta: sample.response.verificationMeta,
        source: sample.response.source,
        phaseBStatus: 'failed',
      },
    });

    state = workspaceReducer(state, {
      type: 'RESOLVE_QUESTION',
      payload: { questionId: 'ol-q-1', optionId: 'ol-q-1-a' },
    });

    state = workspaceReducer(state, {
      type: 'MERGE_PHASE_B',
      payload: {
        phaseBStatus: 'ok',
        questions: [
          {
            id: 'ol-q-1',
            rank: 1,
            prompt: 'Overwritten prompt from retry',
            whyItMatters: 'Should NOT overwrite resolved question',
            linkedGapIds: ['ol-miss-goal'],
            options: [],
            selectedOptionId: null,
            resolvedValue: null,
          },
          {
            id: 'ol-q-5',
            rank: 5,
            prompt: 'Any existing brand guidelines?',
            whyItMatters: 'Design handoff speed',
            linkedGapIds: [],
            options: [],
            selectedOptionId: null,
            resolvedValue: null,
          },
        ],
      },
    });

    expect(state.phaseBStatus).toBe('ok');
    const q1 = state.analysis!.questions.find((q) => q.id === 'ol-q-1');
    expect(q1?.selectedOptionId).toBe('ol-q-1-a');
    expect(q1?.prompt).not.toBe('Overwritten prompt from retry');
    expect(state.analysis!.questions.some((q) => q.id === 'ol-q-5')).toBe(true);
  });

  it('resets state cleanly on CLEAR_SESSION and is SSR-safe for sessionStorage', () => {
    const sample = mustGetSample('one-liner');
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: sample.rawText,
        analysis: sample.response.analysis,
        verificationMeta: sample.response.verificationMeta,
        source: sample.response.source,
        phaseBStatus: sample.response.phaseBStatus,
        activeSampleId: sample.id,
      },
    });
    state = workspaceReducer(state, { type: 'CLEAR_SESSION' });
    expect(state.analysis).toBeNull();
    expect(state.rawText).toBe('');
    expect(state.activeSampleId).toBeNull();

    // Node test env has `window === undefined` — verify safe no-op behavior
    expect(loadSessionState()).toBeNull();
    expect(() => saveSessionState(state)).not.toThrow();
    expect(() => clearSessionState()).not.toThrow();
  });

  it('handles remaining reducer actions, invalid optionId, blank EDIT_FIELD, and duplicate MERGE_PHASE_B IDs', () => {
    const sample = mustGetSample('hinglish-whatsapp');
    let state = workspaceReducer(createInitialWorkspaceState(), {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: sample.rawText,
        analysis: sample.response.analysis,
        verificationMeta: sample.response.verificationMeta,
        source: sample.response.source,
        phaseBStatus: 'ok',
      },
    });

    state = workspaceReducer(state, {
      type: 'OVERRIDE_STATUS',
      payload: { target: 'field', id: state.analysis!.fields[0].id },
    });
    expect(state.analysis!.fields[0].origin).toBe('user_override');

    state = workspaceReducer(state, {
      type: 'OVERRIDE_STATUS',
      payload: { target: 'ambiguous', id: state.analysis!.ambiguousItems[0].id },
    });
    expect(state.analysis!.ambiguousItems[0].origin).toBe('user_override');

    state = workspaceReducer(state, {
      type: 'EDIT_FIELD',
      payload: { fieldId: state.analysis!.fields[0].id, value: '   ' },
    });
    expect(state.analysis!.fields[0].value).toBeNull();

    // Invalid optionId is a no-op
    const beforeInvalid = state.analysis!.questions[0];
    state = workspaceReducer(state, {
      type: 'RESOLVE_QUESTION',
      payload: { questionId: beforeInvalid.id, optionId: 'nonexistent-opt' },
    });
    expect(state.analysis!.questions[0].selectedOptionId).toBe(
      beforeInvalid.selectedOptionId,
    );

    state = workspaceReducer(state, {
      type: 'SET_PROJECT_TYPE',
      payload: { projectType: 'ui_ux_design' },
    });
    state = workspaceReducer(state, {
      type: 'SET_ACTIVE_ITEM',
      payload: { itemId: 'hw-fld-goal' },
    });
    state = workspaceReducer(state, {
      type: 'SET_ACTIVE_PANE',
      payload: { pane: 'questions' },
    });
    state = workspaceReducer(state, {
      type: 'SET_PII_ENABLED',
      payload: { enabled: false },
    });
    state = workspaceReducer(state, {
      type: 'SET_MASK_URLS',
      payload: { enabled: true },
    });
    state = workspaceReducer(state, {
      type: 'SET_MASK_NAMES',
      payload: { enabled: true },
    });
    state = workspaceReducer(state, {
      type: 'SET_SHOW_MASKED',
      payload: { showMasked: true },
    });
    expect(state.projectTypeOverride).toBe('ui_ux_design');
    expect(state.activeItemId).toBe('hw-fld-goal');
    expect(state.activePane).toBe('questions');
    expect(state.piiEnabled).toBe(false);
    expect(state.maskUrls).toBe(true);
    expect(state.maskNames).toBe(true);
    expect(state.showMasked).toBe(true);

    // LOAD_ANALYSIS resets showMasked back to false (LIB-7)
    state = workspaceReducer(state, {
      type: 'LOAD_ANALYSIS',
      payload: {
        rawText: sample.rawText,
        analysis: sample.response.analysis,
        verificationMeta: sample.response.verificationMeta,
        source: sample.response.source,
        phaseBStatus: 'ok',
      },
    });
    expect(state.showMasked).toBe(false);

    // MERGE_PHASE_B updates unresolved question and deduplicates incoming IDs (keeps first)
    const targetQId = state.analysis!.questions[0].id;
    state = workspaceReducer(state, {
      type: 'MERGE_PHASE_B',
      payload: {
        phaseBStatus: 'ok',
        questions: [
          {
            id: targetQId,
            rank: 1,
            prompt: 'Updated prompt',
            whyItMatters: 'Updated reason',
            linkedGapIds: [],
            options: [],
            selectedOptionId: null,
            resolvedValue: null,
          },
          {
            id: targetQId,
            rank: 1,
            prompt: 'Duplicate should be ignored',
            whyItMatters: 'Ignored',
            linkedGapIds: [],
            options: [],
            selectedOptionId: null,
            resolvedValue: null,
          },
        ],
      },
    });
    expect(
      state.analysis!.questions.find((q) => q.id === targetQId)?.prompt,
    ).toBe('Updated prompt');
  });

  it('persists, validates, handles quota/corruption, and clears sessionStorage with window stub', () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { sessionStorage: fakeStorage };

    try {
      const sample = mustGetSample('one-liner');
      const state = workspaceReducer(createInitialWorkspaceState(), {
        type: 'LOAD_ANALYSIS',
        payload: {
          rawText: sample.rawText,
          analysis: sample.response.analysis,
          verificationMeta: sample.response.verificationMeta,
          source: sample.response.source,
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
      expect(loadSessionState()).toEqual(state);

      // Corrupt JSON rejected
      fakeStorage.setItem('briefready.session.v1', '{bad json');
      expect(loadSessionState()).toBeNull();

      // Negative / inverted PII offsets rejected
      fakeStorage.setItem(
        'briefready.session.v1',
        JSON.stringify({
          ...state,
          piiEntries: [
            { ...state.piiEntries[0], origStart: -1, origEnd: 5 },
          ],
        }),
      );
      expect(loadSessionState()).toBeNull();

      fakeStorage.setItem(
        'briefready.session.v1',
        JSON.stringify({
          ...state,
          piiEntries: [
            { ...state.piiEntries[0], maskedStart: 10, maskedEnd: 2 },
          ],
        }),
      );
      expect(loadSessionState()).toBeNull();

      // >15k rawText rejected
      fakeStorage.setItem(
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
      (globalThis as { window?: unknown }).window = {
        sessionStorage: {
          ...fakeStorage,
          setItem: () => {
            throw new Error('QuotaExceededError');
          },
        },
      };
      expect(() => saveSessionState(state)).not.toThrow();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});
