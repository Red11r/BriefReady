import { describe, expect, it } from 'vitest';
import type { BriefAnalysis } from '@/lib/contracts';
import { computeReadiness } from '@/lib/readiness';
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
});
