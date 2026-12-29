export {
  INITIAL_WORKSPACE_STATE,
  createInitialWorkspaceState,
  workspaceReducer,
  type OverrideTarget,
  type WorkspaceAction,
  type WorkspacePaneId,
  type WorkspaceState,
} from './workspace-reducer';

export {
  SESSION_STORAGE_KEY,
  clearSessionState,
  loadSessionState,
  parseWorkspaceState,
  saveSessionState,
} from './session-storage';

export {
  PROJECTS_STORAGE_KEY,
  clearProjectsState,
  createClientProject,
  createInitialProjectsState,
  deriveProjectTitle,
  generateProjectId,
  getActiveProject,
  hasProjectContent,
  isProjectBlank,
  loadProjectsState,
  projectsReducer,
  saveProjectsState,
  type ClientProject,
  type ProjectsAction,
  type ProjectsState,
} from './projects-store';
