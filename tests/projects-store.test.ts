import { describe, expect, it } from 'vitest';
import { getSampleFixtureById as getSampleById } from './fixtures/samples';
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

  it('reuses an existing blank project from anywhere instead of accumulating empties', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Client A brief', now: 2 },
    });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'blank-1', now: 3 },
    });
    expect(state.projects).toHaveLength(2);
    expect(state.activeProjectId).toBe('blank-1');

    // Switch back to p1 and click New project again → reuses blank-1
    state = projectsReducer(state, {
      type: 'SELECT_PROJECT',
      payload: { projectId: 'p1' },
    });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'blank-2', now: 4 },
    });
    expect(state.projects).toHaveLength(2);
    expect(state.activeProjectId).toBe('blank-1');
  });

  it('opens a fresh blank project on active delete and preserves active on inactive delete', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Keep me', now: 10 },
    });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p2', draftText: 'Delete me', now: 20 },
    });

    // Deleting active project p2 opens a fresh blank project rather than jumping to p1
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'p2', fallbackId: 'after-delete', now: 30 },
    });
    expect(state.projects).toHaveLength(2);
    expect(state.activeProjectId).toBe('after-delete');
    expect(getActiveProject(state).draftText).toBe('');
    expect(state.projects.some((p) => p.id === 'p1')).toBe(true);

    // Deleting inactive project p1 leaves the user on the active blank project
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'p1', now: 35 },
    });
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).toBe('after-delete');

    // Deleting last project creates a fresh blank project instead of empty array
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'after-delete', fallbackId: 'fresh', now: 40 },
    });
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).toBe('fresh');
    expect(getActiveProject(state).draftText).toBe('');
  });

  it('pins, unpins, archives, restores, and handles archiving last active project', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'SET_DRAFT_TEXT',
      payload: { draftText: 'Alpha brief', now: 2 },
    });
    state = projectsReducer(state, {
      type: 'CREATE_PROJECT',
      payload: { id: 'p2', draftText: 'Beta brief', now: 3 },
    });

    // Pin p2
    state = projectsReducer(state, {
      type: 'TOGGLE_PIN_PROJECT',
      payload: { projectId: 'p2' },
    });
    expect(state.projects.find((p) => p.id === 'p2')?.pinned).toBe(true);

    // Archive active pinned project p2 → unpins p2 and switches active to p1
    state = projectsReducer(state, {
      type: 'ARCHIVE_PROJECT',
      payload: { projectId: 'p2', now: 10 },
    });
    const archivedP2 = state.projects.find((p) => p.id === 'p2');
    expect(archivedP2?.archived).toBe(true);
    expect(archivedP2?.pinned).toBe(false);
    expect(state.activeProjectId).toBe('p1');

    // Pinning an archived project is a no-op
    const unchanged = projectsReducer(state, {
      type: 'TOGGLE_PIN_PROJECT',
      payload: { projectId: 'p2' },
    });
    expect(unchanged).toBe(state);

    // Archive last remaining active project p1 → spawns fresh blank active project
    state = projectsReducer(state, {
      type: 'ARCHIVE_PROJECT',
      payload: { projectId: 'p1', fallbackId: 'fresh-active', now: 20 },
    });
    expect(state.activeProjectId).toBe('fresh-active');
    expect(getActiveProject(state).archived).toBe(false);
    expect(getActiveProject(state).draftText).toBe('');

    // Unarchive p2 with select=true
    state = projectsReducer(state, {
      type: 'UNARCHIVE_PROJECT',
      payload: { projectId: 'p2', select: true, now: 30 },
    });
    expect(state.projects.find((p) => p.id === 'p2')?.archived).toBe(false);
    expect(state.activeProjectId).toBe('p2');

    // Deleting active when only archived projects remain creates a fresh active project
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'fresh-active', now: 35 },
    });
    state = projectsReducer(state, {
      type: 'DELETE_PROJECT',
      payload: { projectId: 'p2', fallbackId: 'replacement', now: 40 },
    });
    expect(state.activeProjectId).toBe('replacement');
    expect(getActiveProject(state).archived).toBe(false);
    expect(state.projects.find((p) => p.id === 'p1')?.archived).toBe(true);
  });

  it('defaults missing pinned/archived flags when loading older stored projects', () => {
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
      const legacyProject = {
        id: 'legacy-1',
        title: 'Old Brief',
        titleCustomized: false,
        draftText: 'Saved before pin/archive',
        createdAt: 100,
        updatedAt: 200,
        workspace: createInitialWorkspaceState(),
      };
      fakeStorage.setItem(
        PROJECTS_STORAGE_KEY,
        JSON.stringify({
          projects: [legacyProject],
          activeProjectId: 'legacy-1',
          sidebarOpen: true,
        }),
      );
      const loaded = loadProjectsState();
      expect(loaded?.projects[0].pinned).toBe(false);
      expect(loaded?.projects[0].archived).toBe(false);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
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

  it('resets privacy flags to safe defaults on CLEAR_ALL and truncates titleHint (LIB-3, LIB-6)', () => {
    let state = createInitialProjectsState({ id: 'p1', now: 1 });
    state = projectsReducer(state, {
      type: 'SET_GLOBAL_PRIVACY',
      payload: { key: 'piiEnabled', enabled: false },
    });
    state = projectsReducer(state, {
      type: 'SET_GLOBAL_PRIVACY',
      payload: { key: 'maskUrls', enabled: true },
    });
    expect(getActiveProject(state).workspace.piiEnabled).toBe(false);
    expect(getActiveProject(state).workspace.maskUrls).toBe(true);

    state = projectsReducer(state, {
      type: 'CLEAR_ALL',
      payload: { id: 'after-clear', now: 10 },
    });
    expect(getActiveProject(state).workspace.piiEnabled).toBe(true);
    expect(getActiveProject(state).workspace.maskUrls).toBe(false);
    expect(getActiveProject(state).workspace.maskNames).toBe(false);

    const sample = mustGetSample('one-liner');
    const longTitle = 'A'.repeat(80);
    state = projectsReducer(state, {
      type: 'WORKSPACE_ACTION',
      payload: {
        titleHint: `  ${longTitle}  `,
        action: {
          type: 'LOAD_ANALYSIS',
          payload: {
            rawText: sample.rawText,
            analysis: sample.response.analysis,
            verificationMeta: sample.response.verificationMeta,
            source: sample.response.source,
            phaseBStatus: 'ok',
          },
        },
      },
    });
    expect(getActiveProject(state).title).toBe('A'.repeat(56));
  });
});
