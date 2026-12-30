import { describe, expect, it } from 'vitest';
import { formatWhatsAppFollowUp } from '@/lib/copy-templates';
import { computeKnowledgeGraphSummary, serializeBriefExport } from '@/lib/graph';
import { computeReadiness, isQuestionResolved } from '@/lib/readiness';
import { getSampleById } from '@/lib/samples';
import { createInitialWorkspaceState, workspaceReducer } from '@/lib/state';

function loadSampleState(id: string) {
  const sample = getSampleById(id)!;
  return workspaceReducer(createInitialWorkspaceState(), {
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
}

describe('Round 2 editable questions & client responses', () => {
  it('supports editing, adding, and soft-dismissing questions without losing them on MERGE_PHASE_B', () => {
    let state = loadSampleState('hinglish-whatsapp');
    const q1 = state.analysis!.questions[0];

    state = workspaceReducer(state, {
      type: 'EDIT_QUESTION',
      payload: {
        questionId: q1.id,
        prompt: 'Edited budget question',
        whyItMatters: 'Updated scoping reason',
      },
    });
    expect(state.analysis!.questions[0].origin).toBe('user_override');
    expect(state.analysis!.questions[0].prompt).toBe('Edited budget question');

    state = workspaceReducer(state, {
      type: 'ADD_QUESTION',
      payload: {
        id: 'custom-q-1',
        prompt: 'Do you already own a domain?',
        whyItMatters: 'Affects launch checklist',
        linkedGapIds: [],
      },
    });
    expect(state.analysis!.questions.some((q) => q.id === 'custom-q-1')).toBe(true);

    const q2 = state.analysis!.questions[1];
    state = workspaceReducer(state, {
      type: 'TOGGLE_DISMISS_QUESTION',
      payload: { questionId: q2.id, dismissed: true },
    });

    // MERGE_PHASE_B must preserve edited, dismissed, and duplicate-gap questions
    state = workspaceReducer(state, {
      type: 'MERGE_PHASE_B',
      payload: {
        phaseBStatus: 'ok',
        questions: [
          {
            ...q1,
            prompt: 'Should NOT overwrite edited question',
            selectedOptionId: null,
            resolvedValue: null,
          },
          {
            ...q1,
            id: 'fresh-dup-id',
            prompt: 'Duplicate for same gap should be skipped',
            selectedOptionId: null,
            resolvedValue: null,
          },
          {
            ...q2,
            prompt: 'Should NOT resurrect dismissed question',
            selectedOptionId: null,
            resolvedValue: null,
          },
        ],
      },
    });

    expect(state.analysis!.questions.find((q) => q.id === q1.id)?.prompt).toBe(
      'Edited budget question',
    );
    expect(state.analysis!.questions.some((q) => q.id === 'fresh-dup-id')).toBe(false);
    expect(state.analysis!.questions.find((q) => q.id === q2.id)?.dismissed).toBe(true);

    const wa = formatWhatsAppFollowUp(state.analysis!.questions);
    expect(wa).toContain('Do you already own a domain?');
    expect(wa).not.toContain(q2.prompt);
  });

  it('requires explicit confirmation for client replies and preserves custom answers in export & Readiness', () => {
    let state = loadSampleState('hinglish-whatsapp');
    const q1 = state.analysis!.questions[0];
    const baseline = computeReadiness(state.analysis!);

    // Pasting a reply starts in needs_confirmation — MUST NOT boost Readiness
    state = workspaceReducer(state, {
      type: 'SET_CLIENT_RESPONSE',
      payload: {
        questionId: q1.id,
        response: '₹40k max, 50% upfront after Figma preview',
      },
    });
    const pendingQ = state.analysis!.questions.find((q) => q.id === q1.id)!;
    expect(pendingQ.responseStatus).toBe('needs_confirmation');
    expect(isQuestionResolved(pendingQ)).toBe(false);
    expect(computeReadiness(state.analysis!).score).toBe(baseline.score);

    // Explicit confirm promotes to answered_custom and reduces blocker penalty
    state = workspaceReducer(state, {
      type: 'CONFIRM_CLIENT_RESPONSE',
      payload: {
        questionId: q1.id,
        nowIso: '2026-12-30T14:00:00.000Z',
      },
    });
    const confirmedQ = state.analysis!.questions.find((q) => q.id === q1.id)!;
    expect(confirmedQ.responseStatus).toBe('answered_custom');
    expect(isQuestionResolved(confirmedQ)).toBe(true);
    expect(computeReadiness(state.analysis!).score).toBeGreaterThan(baseline.score);

    // brief.json preserves custom clientResponse and resolvedValue even with selectedOptionId: null
    const exported = serializeBriefExport({
      analysis: state.analysis!,
      verificationMeta: state.verificationMeta!,
      source: state.source!,
      projectType: 'website',
      readinessScore: computeReadiness(state.analysis!).score,
      exportedAt: '2026-12-30T14:00:00.000Z',
    });
    const exportedQ = exported.questions.find((q) => q.id === q1.id)!;
    expect(exportedQ.selectedOptionId).toBeNull();
    expect(exportedQ.clientResponse).toBe('₹40k max, 50% upfront after Figma preview');
    expect(exportedQ.resolvedValue).toBe('₹40k max, 50% upfront after Figma preview');
    expect(exportedQ.responseStatus).toBe('answered_custom');
    expect(exported.openQuestionIds).not.toContain(q1.id);

    // WA copy omits confirmed custom reply
    const wa = formatWhatsAppFollowUp(state.analysis!.questions);
    expect(wa).not.toContain(q1.prompt);

    // Explicit APPLY_RESPONSE_TO_FIELD creates budget field tagged user_override
    state = workspaceReducer(state, {
      type: 'APPLY_RESPONSE_TO_FIELD',
      payload: {
        questionId: q1.id,
        fieldKey: 'budget',
        fieldLabel: 'Budget',
        value: '₹40k max, 50% upfront',
      },
    });
    const budgetField = state.analysis!.fields.find((f) => f.key === 'budget');
    expect(budgetField?.origin).toBe('user_override');
    expect(budgetField?.value).toBe('₹40k max, 50% upfront');

    // Knowledge graph summary reflects real live node & edge counts
    const summary = computeKnowledgeGraphSummary(state.analysis!);
    expect(summary.totalNodes).toBeGreaterThan(0);
    expect(summary.totalEdges).toBeGreaterThan(0);
    expect(summary.answeredQuestions).toBe(1);
  });
});
