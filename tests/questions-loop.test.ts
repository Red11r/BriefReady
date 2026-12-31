import { describe, expect, it } from 'vitest';
import { applyUpdate } from '@/lib/apply-update';
import { prepareUpdate } from '@/lib/brief-draft';
import { formatWhatsAppFollowUp } from '@/lib/copy-templates';
import { computeKnowledgeGraphSummary, serializeBriefExport } from '@/lib/graph';
import { computeReadiness, isQuestionResolved } from '@/lib/readiness';
import { getSampleFixtureById as getSampleById } from './fixtures/samples';
import { verifyUpdateChanges } from '@/lib/server/update';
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

describe('Round 2 editable questions & unified context updates', () => {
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

  it('answers questions via verified text update, updates Readiness, export, copy, and graph summary', () => {
    let state = loadSampleState('hinglish-whatsapp');
    const q1 = state.analysis!.questions[0];
    const baseline = computeReadiness(state.analysis!);

    const text = 'Budget is ₹40k max';
    const draft = workspaceReducer(state, { type: 'SET_UPDATE_TEXT', text });
    const prepared = prepareUpdate(
      state.analysis!,
      text,
      { maskEmails: true, maskPhones: true },
      null,
    );
    const verified = verifyUpdateChanges(prepared.body, {
      changes: [
        {
          kind: 'field',
          field: 'budget',
          value: '₹40k max',
          quote: 'Budget is ₹40k max',
          targets: ['r0'],
          correction: false,
        },
      ],
    });
    const result = applyUpdate(draft, {
      changes: verified.changes.map((c) => ({
        ...c,
        targets: c.targets.flatMap((t) => prepared.ids.get(t) ?? []),
      })),
      needsReview: verified.needsReview,
      newMissing: verified.newMissing,
      entries: prepared.piiEntries,
      selectionsOnly: false,
      now: '2026-12-31T10:00:00.000Z',
    })!;
    state = workspaceReducer(draft, {
      type: 'COMMIT_UPDATE',
      result,
      revision: draft.revision,
    });

    const answeredQ = state.analysis!.questions.find((q) => q.id === q1.id)!;
    expect(answeredQ.answerOrigin).toBe('quote');
    expect(answeredQ.resolvedValue).toBe('₹40k max');
    expect(isQuestionResolved(answeredQ)).toBe(true);
    expect(computeReadiness(state.analysis!).score).toBeGreaterThan(baseline.score);

    const budgetField = state.analysis!.fields.find((f) => f.key === 'budget');
    expect(budgetField?.origin).toBe('quote');
    expect(budgetField?.value).toBe('₹40k max');

    const exported = serializeBriefExport({
      analysis: state.analysis!,
      verificationMeta: state.verificationMeta!,
      source: state.source!,
      projectType: 'website',
      readinessScore: computeReadiness(state.analysis!).score,
      exportedAt: '2026-12-31T10:00:00.000Z',
    });
    expect(exported.openQuestionIds).not.toContain(q1.id);

    const wa = formatWhatsAppFollowUp(state.analysis!.questions);
    expect(wa).not.toContain(q1.prompt);

    const summary = computeKnowledgeGraphSummary(state.analysis!);
    expect(summary.totalNodes).toBeGreaterThan(0);
    expect(summary.totalEdges).toBeGreaterThan(0);
    expect(summary.answeredQuestions).toBe(1);
  });
});
