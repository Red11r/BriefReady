'use client';

import { useEffect, useRef, useState, type Dispatch } from 'react';
import type { ClientProject, ProjectsAction, WorkspaceAction } from '@/lib/state';
import { CLIENT_ABORT_MS, SERVER_BUDGET_MS } from '@/lib/constants';
import { prepareUpdate, readNumberedAnswers } from '@/lib/brief-draft';
import { mergeUpdate } from '@/lib/merge-update';
import { ApiErrorSchema, type BriefAnalysis } from '@/lib/contracts';
import { UpdateResponseSchema, type UpdateChange } from '@/lib/update-contracts';
import type { PiiEntry } from '@/lib/pii';

type Run = { controller: AbortController; revision: number };
type Refresh = (analysis: BriefAnalysis, revision: number, deadline: number) => Promise<void>;

export function useBriefUpdates(
  active: ClientProject,
  projects: ClientProject[],
  send: Dispatch<ProjectsAction>,
  refresh: Refresh,
  cancelRetry: (id: string) => void,
) {
  const runs = useRef(new Map<string, Run>());
  const [status, setStatus] = useState<Record<string, { pending: boolean; error?: string }>>(
    {},
  );
  const { id, workspace: state } = active;

  useEffect(() => {
    const current = runs.current;
    return () => {
      current.forEach((run) => run.controller.abort());
      current.clear();
    };
  }, []);

  useEffect(() => {
    for (const [projectId, run] of runs.current) {
      const project = projects.find((p) => p.id === projectId);
      if (project?.workspace.revision === run.revision) continue;
      run.controller.abort();
      runs.current.delete(projectId);
      setStatus((prev) => ({ ...prev, [projectId]: { pending: false } }));
    }
  }, [projects]);

  function dispatch(action: WorkspaceAction) {
    send({ type: 'WORKSPACE_ACTION', payload: { projectId: id, action } });
  }
  function cancel() {
    runs.current.get(id)?.controller.abort();
    runs.current.delete(id);
    setStatus((prev) => ({ ...prev, [id]: { pending: false } }));
  }

  async function submit(selectionsOnly = false) {
    const { analysis, revision, updateDraft } = state;
    if (!analysis || runs.current.has(id)) return;
    const { text, invalid } = readNumberedAnswers(updateDraft, analysis);
    if (
      text &&
      !selectionsOnly &&
      state.sources.at(-1)?.text === text &&
      !Object.keys(updateDraft.choices).length
    ) {
      setStatus((prev) => ({
        ...prev,
        [id]: { pending: false, error: 'This message is already in the brief.' },
      }));
      return;
    }
    const controller = new AbortController();
    const deadline = Date.now() + SERVER_BUDGET_MS;
    const timer = setTimeout(() => controller.abort(), CLIENT_ABORT_MS);
    runs.current.set(id, { controller, revision });
    cancelRetry(id);
    setStatus((prev) => ({ ...prev, [id]: { pending: true } }));
    let error: string | undefined;
    try {
      let changes: UpdateChange[] = [];
      let entries: PiiEntry[] = [];
      if (text && !selectionsOnly) {
        const { body, piiEntries, ids } = prepareUpdate(
          analysis,
          text,
          {
            maskEmails: state.piiEnabled,
            maskPhones: state.piiEnabled,
            maskUrls: state.piiEnabled && state.maskUrls,
            maskNames: state.piiEnabled && state.maskNames,
          },
          state.projectTypeOverride ?? analysis.detectedProjectType,
        );
        entries = piiEntries;
        const response = await fetch('/api/update', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const data: unknown = await response.json();
        if (!response.ok) {
          error = ApiErrorSchema.safeParse(data).data?.error ?? 'Update failed. Please retry.';
          return;
        }
        changes = UpdateResponseSchema.parse(data).changes.map((change) => ({
          ...change,
          targets: change.targets.flatMap((ref) => ids.get(ref) ?? []),
        }));
        if (!changes.length) {
          error =
            'No clear update found. Add a little more detail or save your selections separately.';
          return;
        }
      }
      if (controller.signal.aborted) throw new Error('Cancelled');
      const result = mergeUpdate(state, {
        changes,
        entries,
        selectionsOnly,
        now: new Date().toISOString(),
      });
      if (!result) {
        error = invalid.length
          ? 'Could not safely match ' + invalid.join(', ') + '. Select the answers directly.'
          : 'No new decisions found. Your draft is still here.';
        return;
      }
      dispatch({ type: 'COMMIT_UPDATE', result, revision });
      void refresh(result.analysis, revision + 1, deadline);
    } catch {
      error = controller.signal.aborted
        ? 'Update timed out. Your draft is saved.'
        : 'Update failed. Your draft is saved. Try again.';
    } finally {
      clearTimeout(timer);
      if (runs.current.get(id)?.controller === controller) {
        runs.current.delete(id);
        setStatus((prev) => ({ ...prev, [id]: { pending: false, error } }));
      }
    }
  }

  return {
    ...status[id],
    submit,
    cancel,
    clearError() {
      if (status[id]?.error) setStatus((prev) => ({ ...prev, [id]: { pending: false } }));
    },
    undo() {
      cancel();
      cancelRetry(id);
      dispatch({ type: 'UNDO_UPDATE' });
    },
  };
}
