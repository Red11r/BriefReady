export {
  createInitialWorkspaceState,
  workspaceReducer,
  type WorkspaceAction,
  type WorkspaceState,
  type WorkspaceUndoSnapshot,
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
