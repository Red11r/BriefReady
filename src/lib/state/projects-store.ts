/**
 * Pure multi-project workspace store & SSR-safe `sessionStorage` helpers.
 *
 * Lets a user manage multiple client briefs inside one browser session
 * (like chats/projects in an AI workspace), without a DB or URL leakage.
 * Keeps `workspace-reducer.ts` untouched for single-project analysis state.
 */
import { MAX_BRIEF_CHARS } from '@/lib/constants';
import { isRecord } from '@/lib/contracts';
import {
  clearSessionState,
  loadSessionState,
  parseWorkspaceState,
} from './session-storage';
import {
  createInitialWorkspaceState,
  workspaceReducer,
  type WorkspaceAction,
  type WorkspaceState,
} from './workspace-reducer';

export const PROJECTS_STORAGE_KEY = 'briefready.projects.v1';
const MAX_TITLE_LENGTH = 56;
const DEFAULT_PROJECT_TITLE = 'Untitled brief';

export interface ClientProject {
  id: string;
  title: string;
  titleCustomized: boolean;
  pinned: boolean;
  archived: boolean;
  draftText: string;
  createdAt: number;
  updatedAt: number;
  workspace: WorkspaceState;
}

export interface ProjectsState {
  projects: ClientProject[];
  activeProjectId: string;
  sidebarOpen: boolean;
}

export type ProjectsAction =
  | {
      type: 'CREATE_PROJECT';
      payload?: {
        id?: string;
        title?: string;
        titleCustomized?: boolean;
        draftText?: string;
        now?: number;
        reuseIfBlank?: boolean;
      };
    }
  | {
      type: 'SELECT_PROJECT';
      payload: { projectId: string };
    }
  | {
      type: 'RENAME_PROJECT';
      payload: { projectId: string; title: string; now?: number };
    }
  | {
      type: 'TOGGLE_PIN_PROJECT';
      payload: { projectId: string };
    }
  | {
      type: 'ARCHIVE_PROJECT';
      payload: { projectId: string; fallbackId?: string; now?: number };
    }
  | {
      type: 'UNARCHIVE_PROJECT';
      payload: { projectId: string; select?: boolean; now?: number };
    }
  | {
      type: 'DELETE_PROJECT';
      payload: { projectId: string; fallbackId?: string; now?: number };
    }
  | {
      type: 'SET_DRAFT_TEXT';
      payload: { projectId?: string; draftText: string; now?: number };
    }
  | {
      type: 'SET_SIDEBAR_OPEN';
      payload: { open: boolean };
    }
  | {
      type: 'WORKSPACE_ACTION';
      payload: {
        projectId?: string;
        action: WorkspaceAction;
        now?: number;
        titleHint?: string;
      };
    }
  | {
      type: 'SET_GLOBAL_PRIVACY';
      payload:
        | { key: 'piiEnabled'; enabled: boolean }
        | { key: 'maskUrls'; enabled: boolean }
        | { key: 'maskNames'; enabled: boolean };
    }
  | {
      type: 'HYDRATE';
      payload: { state: ProjectsState };
    }
  | {
      type: 'CLEAR_ALL';
      payload?: { id?: string; now?: number };
    };

let fallbackIdCounter = 0;

export function generateProjectId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `proj-${Date.now().toString(36)}-${fallbackIdCounter}`;
}

export function deriveProjectTitle(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s>*#\-•]+/, '').trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) return DEFAULT_PROJECT_TITLE;

  const first = lines[0].replace(/\s+/g, ' ');
  if (first.length <= MAX_TITLE_LENGTH) return first;

  const sliced = first.slice(0, MAX_TITLE_LENGTH);
  const lastSpace = sliced.lastIndexOf(' ');
  const clean = lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced;
  return `${clean.trimEnd()}…`;
}

export function isProjectBlank(project: ClientProject): boolean {
  return (
    project.draftText.trim().length === 0 &&
    project.workspace.rawText.trim().length === 0 &&
    project.workspace.analysis === null &&
    !project.titleCustomized
  );
}

export function hasProjectContent(project: ClientProject): boolean {
  return !isProjectBlank(project);
}

export function createClientProject(options?: {
  id?: string;
  title?: string;
  titleCustomized?: boolean;
  pinned?: boolean;
  archived?: boolean;
  draftText?: string;
  now?: number;
  workspace?: WorkspaceState;
}): ClientProject {
  const now = options?.now ?? Date.now();
  const draftText = options?.draftText ?? '';
  const workspace = options?.workspace ?? createInitialWorkspaceState();
  const titleCustomized = options?.titleCustomized ?? false;
  const title =
    options?.title !== undefined && options.title.trim().length > 0
      ? options.title.trim().slice(0, MAX_TITLE_LENGTH)
      : deriveProjectTitle(draftText || workspace.rawText);

  return {
    id: options?.id ?? generateProjectId(),
    title,
    titleCustomized,
    pinned: options?.pinned ?? false,
    archived: options?.archived ?? false,
    draftText,
    createdAt: now,
    updatedAt: now,
    workspace,
  };
}

export function createInitialProjectsState(options?: {
  id?: string;
  now?: number;
}): ProjectsState {
  const first = createClientProject({
    id: options?.id ?? 'initial',
    now: options?.now ?? 0,
  });
  return {
    projects: [first],
    activeProjectId: first.id,
    sidebarOpen: true,
  };
}

export function getActiveProject(state: ProjectsState): ClientProject {
  return (
    state.projects.find((p) => p.id === state.activeProjectId) ??
    state.projects[0]
  );
}

function getPrivacyTemplate(state: ProjectsState): Pick<
  WorkspaceState,
  'piiEnabled' | 'maskUrls' | 'maskNames'
> {
  const active = getActiveProject(state);
  return {
    piiEnabled: active?.workspace.piiEnabled ?? true,
    maskUrls: active?.workspace.maskUrls ?? false,
    maskNames: active?.workspace.maskNames ?? false,
  };
}

function createFreshProject(
  state: ProjectsState,
  options?: {
    id?: string;
    title?: string;
    titleCustomized?: boolean;
    draftText?: string;
    now?: number;
    inheritPrivacy?: boolean;
  },
): ClientProject {
  const inheritPrivacy = options?.inheritPrivacy ?? true;
  return createClientProject({
    id: options?.id ?? generateProjectId(),
    title: options?.title,
    titleCustomized: options?.titleCustomized ?? false,
    draftText: options?.draftText ?? '',
    now: options?.now ?? Date.now(),
    workspace: inheritPrivacy
      ? {
          ...createInitialWorkspaceState(),
          ...getPrivacyTemplate(state),
        }
      : createInitialWorkspaceState(),
  });
}

export function projectsReducer(
  state: ProjectsState,
  action: ProjectsAction,
): ProjectsState {
  switch (action.type) {
    case 'HYDRATE':
      return action.payload.state;

    case 'SET_SIDEBAR_OPEN':
      if (state.sidebarOpen === action.payload.open) return state;
      return { ...state, sidebarOpen: action.payload.open };

    case 'SELECT_PROJECT': {
      const { projectId } = action.payload;
      if (state.activeProjectId === projectId) return state;
      if (!state.projects.some((p) => p.id === projectId)) return state;
      return { ...state, activeProjectId: projectId };
    }

    case 'CREATE_PROJECT': {
      const payload = action.payload ?? {};
      const reuseIfBlank = payload.reuseIfBlank ?? true;
      const incomingDraft = payload.draftText ?? '';
      const active = getActiveProject(state);

      if (
        reuseIfBlank &&
        incomingDraft.length === 0 &&
        !payload.titleCustomized &&
        !payload.title
      ) {
        if (active && !active.archived && isProjectBlank(active)) {
          return state;
        }
        const existingBlank = state.projects.find(
          (p) => !p.archived && isProjectBlank(p),
        );
        if (existingBlank) {
          return {
            ...state,
            activeProjectId: existingBlank.id,
          };
        }
      }

      const nextProject = createFreshProject(state, {
        id: payload.id,
        title: payload.title,
        titleCustomized: payload.titleCustomized,
        draftText: incomingDraft,
        now: payload.now,
      });

      return {
        ...state,
        projects: [nextProject, ...state.projects],
        activeProjectId: nextProject.id,
      };
    }

    case 'RENAME_PROJECT': {
      const { projectId, now = Date.now() } = action.payload;
      const trimmed = action.payload.title.trim().slice(0, MAX_TITLE_LENGTH);
      let changed = false;

      const projects = state.projects.map((project) => {
        if (project.id !== projectId) return project;
        changed = true;
        if (trimmed.length === 0) {
          return {
            ...project,
            title: deriveProjectTitle(
              project.draftText || project.workspace.rawText,
            ),
            titleCustomized: false,
            updatedAt: now,
          };
        }
        return {
          ...project,
          title: trimmed,
          titleCustomized: true,
          updatedAt: now,
        };
      });

      return changed ? { ...state, projects } : state;
    }

    case 'TOGGLE_PIN_PROJECT': {
      const { projectId } = action.payload;
      let changed = false;
      const projects = state.projects.map((project) => {
        if (project.id !== projectId || project.archived) return project;
        changed = true;
        return { ...project, pinned: !project.pinned };
      });
      return changed ? { ...state, projects } : state;
    }

    case 'ARCHIVE_PROJECT': {
      const { projectId, fallbackId, now = Date.now() } = action.payload;
      const target = state.projects.find((p) => p.id === projectId);
      if (!target || target.archived) return state;

      const updatedProjects = state.projects.map((project) =>
        project.id === projectId
          ? { ...project, archived: true, pinned: false, updatedAt: now }
          : project,
      );

      if (state.activeProjectId !== projectId) {
        return { ...state, projects: updatedProjects };
      }

      const activeRemaining = updatedProjects.filter((p) => !p.archived);
      if (activeRemaining.length === 0) {
        const fresh = createFreshProject(state, { id: fallbackId, now });
        return {
          ...state,
          projects: [fresh, ...updatedProjects],
          activeProjectId: fresh.id,
        };
      }

      const nextActive = [...activeRemaining].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
      )[0];
      return {
        ...state,
        projects: updatedProjects,
        activeProjectId: nextActive.id,
      };
    }

    case 'UNARCHIVE_PROJECT': {
      const { projectId, select = false, now = Date.now() } = action.payload;
      const target = state.projects.find((p) => p.id === projectId);
      if (!target || !target.archived) return state;

      const projects = state.projects.map((project) =>
        project.id === projectId
          ? { ...project, archived: false, updatedAt: now }
          : project,
      );
      return {
        ...state,
        projects,
        activeProjectId: select ? projectId : state.activeProjectId,
      };
    }

    case 'DELETE_PROJECT': {
      const { projectId, fallbackId, now = Date.now() } = action.payload;
      const remaining = state.projects.filter((p) => p.id !== projectId);
      if (remaining.length === state.projects.length) return state;

      // Deleting an inactive project leaves the user on whatever they're currently viewing
      if (state.activeProjectId !== projectId) {
        return {
          ...state,
          projects: remaining,
        };
      }

      // Deleting the active project opens a fresh blank project instead of jumping to another brief
      const existingBlank = remaining.find(
        (p) => !p.archived && isProjectBlank(p),
      );
      if (existingBlank) {
        return {
          ...state,
          projects: remaining,
          activeProjectId: existingBlank.id,
        };
      }

      const fresh = createFreshProject(state, { id: fallbackId, now });
      return {
        ...state,
        projects: [fresh, ...remaining],
        activeProjectId: fresh.id,
      };
    }

    case 'SET_DRAFT_TEXT': {
      const targetId = action.payload.projectId ?? state.activeProjectId;
      const { draftText, now = Date.now() } = action.payload;
      let changed = false;

      const projects = state.projects.map((project) => {
        if (project.id !== targetId) return project;
        if (project.draftText === draftText) return project;
        changed = true;
        return {
          ...project,
          draftText,
          title: project.titleCustomized
            ? project.title
            : deriveProjectTitle(draftText || project.workspace.rawText),
          updatedAt: now,
        };
      });

      return changed ? { ...state, projects } : state;
    }

    case 'SET_GLOBAL_PRIVACY': {
      const { key, enabled } = action.payload;
      let changed = false;

      const projects = state.projects.map((project) => {
        if (project.workspace[key] === enabled) return project;
        changed = true;
        return {
          ...project,
          workspace: {
            ...project.workspace,
            [key]: enabled,
          },
        };
      });

      return changed ? { ...state, projects } : state;
    }

    case 'WORKSPACE_ACTION': {
      const targetId = action.payload.projectId ?? state.activeProjectId;
      const wsAction = action.payload.action;
      const now = action.payload.now ?? Date.now();

      if (
        wsAction.type === 'SET_PII_ENABLED' ||
        wsAction.type === 'SET_MASK_URLS' ||
        wsAction.type === 'SET_MASK_NAMES'
      ) {
        const key =
          wsAction.type === 'SET_PII_ENABLED'
            ? 'piiEnabled'
            : wsAction.type === 'SET_MASK_URLS'
              ? 'maskUrls'
              : 'maskNames';
        return projectsReducer(state, {
          type: 'SET_GLOBAL_PRIVACY',
          payload: { key, enabled: wsAction.payload.enabled },
        });
      }

      if (wsAction.type === 'CLEAR_SESSION') {
        return projectsReducer(state, { type: 'CLEAR_ALL', payload: { now } });
      }

      let changed = false;
      const isContentMutation =
        wsAction.type === 'LOAD_ANALYSIS' ||
        wsAction.type === 'COMMIT_UPDATE' ||
        wsAction.type === 'RESOLVE_PENDING_CONFLICT' ||
        wsAction.type === 'UNDO_UPDATE' ||
        wsAction.type === 'EDIT_FIELD' ||
        wsAction.type === 'OVERRIDE_STATUS' ||
        wsAction.type === 'EDIT_QUESTION' ||
        wsAction.type === 'ADD_QUESTION' ||
        wsAction.type === 'TOGGLE_DISMISS_QUESTION' ||
        wsAction.type === 'MERGE_PHASE_B' ||
        wsAction.type === 'RESET_TO_PASTE';

      const projects = state.projects.map((project) => {
        if (project.id !== targetId) return project;
        const nextWorkspace = workspaceReducer(project.workspace, wsAction);
        if (nextWorkspace === project.workspace) return project;
        changed = true;

        let nextDraftText = project.draftText;
        let nextTitle = project.title;
        let nextTitleCustomized = project.titleCustomized;

        const normalizedTitleHint =
          action.payload.titleHint !== undefined
            ? action.payload.titleHint.trim().slice(0, MAX_TITLE_LENGTH)
            : undefined;

        if (wsAction.type === 'LOAD_ANALYSIS') {
          nextDraftText = wsAction.payload.rawText;
          if (!project.titleCustomized) {
            nextTitle =
              normalizedTitleHint ??
              deriveProjectTitle(wsAction.payload.rawText);
          }
        } else if (wsAction.type === 'RESET_TO_PASTE') {
          nextDraftText = '';
          if (!project.titleCustomized) {
            nextTitle = normalizedTitleHint ?? DEFAULT_PROJECT_TITLE;
          }
        } else if (
          !project.titleCustomized &&
          normalizedTitleHint !== undefined
        ) {
          nextTitle = normalizedTitleHint;
        }

        if (nextTitle.trim().length === 0) {
          nextTitle = DEFAULT_PROJECT_TITLE;
          nextTitleCustomized = false;
        }

        return {
          ...project,
          workspace: nextWorkspace,
          draftText: nextDraftText,
          title: nextTitle,
          titleCustomized: nextTitleCustomized,
          updatedAt: isContentMutation ? now : project.updatedAt,
        };
      });

      return changed ? { ...state, projects } : state;
    }

    case 'CLEAR_ALL': {
      // Reset privacy flags to safe defaults (`piiEnabled: true`, matching `workspaceReducer`).
      const fresh = createFreshProject(state, {
        id: action.payload?.id,
        now: action.payload?.now,
        inheritPrivacy: false,
      });
      return {
        projects: [fresh],
        activeProjectId: fresh.id,
        sidebarOpen: state.sidebarOpen,
      };
    }
  }
}

function isFiniteTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseClientProject(raw: unknown): ClientProject | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (typeof raw.title !== 'string') return null;
  if (typeof raw.titleCustomized !== 'boolean') return null;
  if (typeof raw.draftText !== 'string' || raw.draftText.length > MAX_BRIEF_CHARS) {
    return null;
  }
  if (!isFiniteTimestamp(raw.createdAt) || !isFiniteTimestamp(raw.updatedAt)) {
    return null;
  }
  const workspace = parseWorkspaceState(raw.workspace);
  if (!workspace) return null;

  return {
    id: raw.id,
    title: raw.title.trim().slice(0, MAX_TITLE_LENGTH) || DEFAULT_PROJECT_TITLE,
    titleCustomized: raw.titleCustomized,
    pinned: raw.pinned === true,
    archived: raw.archived === true,
    draftText: raw.draftText,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    workspace,
  };
}

function parseProjectsState(raw: unknown): ProjectsState | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.projects) || raw.projects.length === 0) return null;
  if (typeof raw.activeProjectId !== 'string') return null;

  const projects: ClientProject[] = [];
  const seenIds = new Set<string>();
  for (const item of raw.projects) {
    const parsed = parseClientProject(item);
    if (!parsed || seenIds.has(parsed.id)) return null;
    seenIds.add(parsed.id);
    projects.push(parsed);
  }

  const activeProjectId = seenIds.has(raw.activeProjectId)
    ? raw.activeProjectId
    : projects[0].id;
  const sidebarOpen =
    typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : true;

  return { projects, activeProjectId, sidebarOpen };
}

/**
 * Load multi-project session state from `sessionStorage`.
 * Migrates legacy single-session `briefready.session.v1` seamlessly if present.
 */
export function loadProjectsState(): ProjectsState | null {
  if (typeof window === 'undefined') return null;
  try {
    const serialized = window.sessionStorage.getItem(PROJECTS_STORAGE_KEY);
    if (serialized) {
      const parsed: unknown = JSON.parse(serialized);
      return parseProjectsState(parsed);
    }

    const legacy = loadSessionState();
    if (legacy) {
      const migrated = createClientProject({
        id: generateProjectId(),
        draftText: legacy.rawText,
        workspace: legacy,
        now: Date.now(),
      });
      return {
        projects: [migrated],
        activeProjectId: migrated.id,
        sidebarOpen: true,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveProjectsState(state: ProjectsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Retry without undo snapshots if sessionStorage quota is tight.
    try {
      window.sessionStorage.setItem(
        PROJECTS_STORAGE_KEY,
        JSON.stringify(state, (key, value) => (key === 'undo' ? undefined : value)),
      );
    } catch {
      // Ignore storage quota or private-mode security errors
    }
  }
}

export function clearProjectsState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PROJECTS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  clearSessionState();
}
