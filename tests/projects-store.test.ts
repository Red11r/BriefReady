import { describe, expect, it } from 'vitest';
import { getSampleById } from '@/lib/samples';
import {
  PROJECTS_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  clearProjectsState,
  createInitialProjectsState,
  createInitialWorkspaceState,
  deriveProjectTitle,
  getActiveProject,
  loadProjectsState,
  projectsReducer,
  saveProjectsState,
  saveSessionState,
  workspaceReducer,
} from '@/lib/state';

function mustGetSample(id: string) {
  const sample = getSampleById(id);
  if (!sample) throw new Error(`Missing sample: ${id}`);
  return sample;
}

describe('projects-store & multi-project persistence', () => {
  it('derives concise titles from first meaningful line', () => {
    expect(deriveProjectTitle('')).toBe('Untitled brief');
    expect(deriveProjectTitle('   \n\n  ')).toBe('Untitled brief');
    expect(deriveProjectTitle('  - Need a sneaker store with Razorpay\nmore')).toBe(
      'Need a sneaker store with Razorpay',
    );
    const longLine =
      'We need a complete multi-vendor B2B marketplace with live inventory sync and ERP integration';
    const derived = deriveProjectTitle(longLine);
    expect(derived.length).toBeLessThanOrEqual(57);
    expect(derived.endsWith('…')).toBe(true);
  });

  it('creates, switches, renames, and preserves multiple client projects', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 100 });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Client A sneaker shop brief', now: 101 },
    });
    expect(getActiveProject(state).title).toBe('Client A sneaker shop brief');

    // Creating a second project keeps the first project intact
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p2', now: 200 },
    });
    expect(state.projects).toHaveLength(2);
    expect(state.activeProjectId).toBe('p2');

    // Calling CREATE_PROJECT again while p2 is blank reuses p2 instead of spamming rows
    const reused = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p3', now: 250 },
    });
    expect(reused.projects).toHaveLength(2);
    expect(reused.activeProjectId).toBe('p2');

    // Rename p2 explicitly, then draft edits do NOT overwrite custom title
    state = projectsReducer(state, {
      type: 'RENAME_PROJECT',
      payload: { projectId: 'p2', title: 'Acme — Redesign', now: 260 },
    });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Completely different opening line', now: 270 },
    });
    expect(getActiveProject(state).title).toBe('Acme — Redesign');
    expect(getActiveProject(state).titleCustomized).toBe(true);

    // Switch back to p1 — its draft is completely preserved
    state = projectsReducer(state, {
      type: 'SELECT_PROJECT',
      payload: { projectId: 'p1' },
    });
    expect(getActiveProject(state).draftText).toBe('Client A sneaker shop brief');
  });

  it('keeps privacy toggles synced globally across all projects', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p2', now: 2, reuseIfBlank: false },
    });
    state = projectsReducer(state, {
      type: 'WORKSPACE_ACTION',
      payload: {
        action: { type: 'SET_PII_ENABLED', payload: { enabled: false } },
      },
    });
    expect(state.projects.every((p) => p.workspace.piiEnabled === false)).toBe(
      true,
    );

    // New projects inherit the global privacy toggle
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p3', now: 3, reuseIfBlank: false },
    });
    expect(getActiveProject(state).workspace.piiEnabled).toBe(false);
  });

  it('handles deleting active and last remaining project cleanly', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Keep me', now: 10 },
    });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p2', draftText: 'Delete me', now: 20 },
    });
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'p2', now: 30 },
    });
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).toBe('p1');

    // Deleting last project creates a fresh blank project instead of empty array
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'p1', fallbackId: 'fresh', now: 40 },
    });
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).toBe('fresh');
    expect(getActiveProject(state).draftText).toBe('');
  });

  it('persists projects, migrates legacy session v1, and rejects corrupt data', () => {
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
      const legacyWs = workspaceReducer(createInitialWorkspaceState(), {
        type: 'LOAD_ANALYSIS',
        payload: {
          rawText: sample.rawText,
          analysis: sample.response.analysis,
          verificationMeta: sample.response.verificationMeta,
          source: sample.response.source,
          phaseBStatus: 'ok',
        },
      });

      // Migrate legacy v1 session automatically when v1 projects key is absent
      saveSessionState(legacyWs);
      expect(store.has(SESSION_STORAGE_KEY)).toBe(true);
      const migrated = loadProjectsState();
      expect(migrated).not.toBeNull();
      expect(migrated?.projects).toHaveLength(1);
      expect(migrated?.projects[0].workspace.rawText).toBe(sample.rawText);

      // Save and reload full multi-project state
      const state = projectsReducer(migrated!, {
        type: 'CREATE_PROJECT',
        payload: { id: 'p2', draftText: 'Second client brief', now: 500 },
      });
      saveProjectsState(state);
      expect(loadProjectsState()).toEqual(state);

      // Reject corrupt JSON / duplicate IDs / over-cap draftText
      fakeStorage.setItem(PROJECTS_STORAGE_KEY, '{nope');
      expect(loadProjectsState()).toBeNull();

      fakeStorage.setItem(
        PROJECTS_STORAGE_KEY,
        JSON.stringify({
          ...state,
          projects: [state.projects[0], { ...state.projects[0] }],
        }),
      );
      expect(loadProjectsState()).toBeNull();

      fakeStorage.setItem(
        PROJECTS_STORAGE_KEY,
        JSON.stringify({
          ...state,
          projects: [{ ...state.projects[0], draftText: 'x'.repeat(15_001) }],
        }),
      );
      expect(loadProjectsState()).toBeNull();

      clearProjectsState();
      expect(store.size).toBe(0);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});
