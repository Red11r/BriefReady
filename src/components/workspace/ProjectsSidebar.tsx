'use client';

import {
  Check,
  GearSix,
  PencilSimple,
  Plus,
  SidebarSimple,
  Trash,
  X,
} from '@phosphor-icons/react';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { SettingsPopover } from '@/components/header/SettingsPopover';
import { PROJECT_TYPE_LABELS } from '@/lib/constants';
import { computeReadiness } from '@/lib/readiness';
import type { ClientProject } from '@/lib/state';

export interface ProjectsSidebarProps {
  projects: readonly ClientProject[];
  activeProjectId: string;
  desktopOpen: boolean;
  mobileOpen: boolean;
  piiEnabled: boolean;
  maskUrls: boolean;
  onTogglePii: (enabled: boolean) => void;
  onToggleMaskUrls: (enabled: boolean) => void;
  onClearSession?: () => void;
  onOpenDesktop: () => void;
  onCloseDesktop: () => void;
  onCloseMobile: () => void;
  onCreateProject: () => void;
  onSelectProject: (projectId: string) => void;
  onRenameProject: (projectId: string, title: string) => void;
  onDeleteProject: (projectId: string) => void;
}

function SidebarSettingsButton({
  expanded,
  piiEnabled,
  maskUrls,
  onTogglePii,
  onToggleMaskUrls,
  onClearSession,
}: {
  expanded: boolean;
  piiEnabled: boolean;
  maskUrls: boolean;
  onTogglePii: (enabled: boolean) => void;
  onToggleMaskUrls: (enabled: boolean) => void;
  onClearSession?: () => void;
}) {
  const rawId = useId();
  const popoverId = `sidebar-settings-${rawId.replace(/:/g, '')}`;
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={expanded ? undefined : 'Settings'}
        title={expanded ? undefined : 'Settings'}
        popoverTarget={popoverId}
        className="flex h-9 w-full items-center overflow-hidden rounded-lg text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        {/* Fixed 36x36 icon box keeps the gear completely stationary during open/close */}
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center">
          <GearSix
            size={17}
            weight={open ? 'fill' : 'regular'}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-200 ease-[var(--ease-out)]"
            style={{
              transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
            }}
          />
        </span>
        <span
          aria-hidden={!expanded}
          className={`desktop-sidebar-layer whitespace-nowrap pr-2.5 ${
            expanded ? 'opacity-100 delay-[60ms]' : 'opacity-0'
          }`}
        >
          Settings
        </span>
      </button>

      <SettingsPopover
        id={popoverId}
        popoverRef={popoverRef}
        placement="sidebar"
        piiEnabled={piiEnabled}
        onTogglePii={onTogglePii}
        maskUrls={maskUrls}
        onToggleMaskUrls={onToggleMaskUrls}
        onClearSession={onClearSession}
        onOpenChange={setOpen}
      />
    </>
  );
}

function formatProjectMeta(project: ClientProject): string {
  const { analysis, projectTypeOverride, source } = project.workspace;

  if (analysis) {
    if (!analysis.isProjectRequest) return 'Not a project brief';
    const effectiveType = projectTypeOverride ?? analysis.detectedProjectType;
    const readiness = computeReadiness(analysis, effectiveType);
    if (analysis.conflicts.length > 0) {
      const clashWord = analysis.conflicts.length === 1 ? 'clash' : 'clashes';
      return `${analysis.conflicts.length} ${clashWord} · ${readiness.score}% ready`;
    }
    if (source === 'fallback') {
      return `Manual brief · ${readiness.score}% ready`;
    }
    if (effectiveType) {
      return `${PROJECT_TYPE_LABELS[effectiveType]} · ${readiness.score}% ready`;
    }
    return `Analyzed · ${readiness.score}% ready`;
  }

  const trimmedLen = project.draftText.trim().length;
  if (trimmedLen === 0) return 'Empty draft';
  return `Draft · ${project.draftText.length.toLocaleString('en-US')} chars`;
}

function ProjectItemsList({
  projects,
  activeProjectId,
  onSelectProject,
  onRenameProject,
  onDeleteProject,
}: {
  projects: readonly ClientProject[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onRenameProject: (projectId: string, title: string) => void;
  onDeleteProject: (projectId: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const metaById = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) {
      map.set(project.id, formatProjectMeta(project));
    }
    return map;
  }, [projects]);

  useEffect(() => {
    if (editingId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingId]);

  function startRename(project: ClientProject) {
    setConfirmDeleteId(null);
    setEditingId(project.id);
    setEditingTitle(project.title);
  }

  function commitRename() {
    if (!editingId) return;
    onRenameProject(editingId, editingTitle);
    setEditingId(null);
    setEditingTitle('');
  }

  function cancelRename() {
    setEditingId(null);
    setEditingTitle('');
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelRename();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      commitRename();
    }
  }

  return (
    <nav
      aria-label="Client projects"
      className="h-full min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2.5"
    >
      <p className="px-2 pb-1.5 text-[11px] font-medium text-ink-subtle">
        Projects
      </p>

      <ul className="space-y-0.5">
        {projects.map((project) => {
          const isActive = project.id === activeProjectId;
          const isEditing = editingId === project.id;
          const isConfirmingDelete = confirmDeleteId === project.id;
          const meta = metaById.get(project.id) ?? 'Empty draft';

          if (isEditing) {
            return (
              <li
                key={project.id}
                className="flex items-center gap-1 rounded-lg bg-surface px-2 py-1.5"
              >
                <input
                  ref={renameInputRef}
                  type="text"
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onKeyDown={handleRenameKeyDown}
                  onBlur={commitRename}
                  maxLength={56}
                  aria-label="Project title"
                  className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[13px] font-medium text-ink focus:outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitRename}
                  aria-label="Save project title"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <Check size={13} weight="bold" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cancelRename}
                  aria-label="Cancel rename"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <X size={13} weight="bold" aria-hidden="true" />
                </button>
              </li>
            );
          }

          return (
            <li
              key={project.id}
              className={`group relative rounded-lg transition-colors ${
                isActive
                  ? 'bg-surface text-ink'
                  : 'text-ink-muted hover:bg-surface/55 hover:text-ink'
              }`}
            >
              {isConfirmingDelete ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2.5">
                  <span className="truncate text-xs font-medium text-badge-clash-fg">
                    Delete project?
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onDeleteProject(project.id);
                      }}
                      className="rounded-md bg-badge-clash-bg px-2 py-1 text-[11px] font-semibold text-badge-clash-fg transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-badge-clash-fg"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-1 pr-1">
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
                  >
                    <span
                      className={`block truncate text-[13px] leading-snug ${
                        isActive ? 'font-semibold text-ink' : 'font-medium'
                      }`}
                    >
                      {project.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] tabular-nums text-ink-subtle">
                      {meta}
                    </span>
                  </button>

                  <div
                    className={`flex shrink-0 items-center gap-0.5 pt-1.5 transition-opacity ${
                      isActive
                        ? 'opacity-80 group-hover:opacity-100'
                        : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => startRename(project)}
                      aria-label={`Rename ${project.title}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-subtle transition-colors hover:bg-surface-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                    >
                      <PencilSimple size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(project.id)}
                      aria-label={`Delete ${project.title}`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-subtle transition-colors hover:bg-badge-clash-bg hover:text-badge-clash-fg focus-visible:outline-2 focus-visible:outline-badge-clash-fg"
                    >
                      <Trash size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function ProjectsSidebar({
  projects,
  activeProjectId,
  desktopOpen,
  mobileOpen,
  piiEnabled,
  maskUrls,
  onTogglePii,
  onToggleMaskUrls,
  onClearSession,
  onOpenDesktop,
  onCloseDesktop,
  onCloseMobile,
  onCreateProject,
  onSelectProject,
  onRenameProject,
  onDeleteProject,
}: ProjectsSidebarProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const expandedListRef = useRef<HTMLDivElement | null>(null);
  const expandedHeaderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (mobileOpen && !dialog.open) {
      dialog.showModal();
    } else if (!mobileOpen && dialog.open) {
      dialog.close();
    }
  }, [mobileOpen]);

  // Keep collapsed hidden sections non-interactive for keyboard & screen readers
  useEffect(() => {
    if (expandedListRef.current) {
      expandedListRef.current.inert = !desktopOpen;
    }
    if (expandedHeaderRef.current) {
      expandedHeaderRef.current.inert = !desktopOpen;
    }
  }, [desktopOpen]);

  return (
    <>
      {/* Desktop animated sidebar: icon, plus, and gear remain stationary at exact x=28px */}
      <aside
        data-open={desktopOpen ? 'true' : 'false'}
        aria-label="Workspace navigation"
        className="desktop-sidebar relative hidden h-full shrink-0 flex-col overflow-hidden border-r border-line bg-surface-muted/45 lg:flex"
      >
        {/* Top row: fixed 264px prevents flex squeezing while <aside> clips cleanly */}
        <div className="flex h-14 w-[264px] shrink-0 items-center justify-between gap-2 border-b border-line pl-2.5 pr-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={desktopOpen ? onCloseDesktop : onOpenDesktop}
              aria-label={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
              title={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
              className="rail-expand-btn relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <img
                src="/icon.svg"
                alt=""
                width={26}
                height={26}
                className="rail-logo shrink-0"
              />
              <SidebarSimple
                size={18}
                aria-hidden="true"
                className="rail-sidebar-icon absolute text-ink"
              />
            </button>

            <div
              ref={expandedHeaderRef}
              aria-hidden={!desktopOpen}
              className={`desktop-sidebar-layer flex items-center ${
                desktopOpen
                  ? 'opacity-100 delay-[60ms]'
                  : 'pointer-events-none opacity-0'
              }`}
            >
              <Link
                href="/"
                className="inline-flex shrink-0 items-center rounded-md px-1 py-1 transition-colors hover:text-ink/80 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="whitespace-nowrap font-display text-[1.1875rem] font-medium leading-normal tracking-[-0.025em] text-ink">
                  BriefReady
                </span>
              </Link>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseDesktop}
            tabIndex={desktopOpen ? 0 : -1}
            aria-hidden={!desktopOpen}
            aria-label="Close sidebar"
            title="Close sidebar"
            className={`desktop-sidebar-layer inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              desktopOpen
                ? 'opacity-100 delay-[60ms]'
                : 'pointer-events-none opacity-0'
            }`}
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {/* New project row: fixed 36x36 plus icon (ring-inset takes 0px so x=28px stays exact) */}
        <div className="shrink-0 px-2.5 pb-1 pt-3">
          <button
            type="button"
            data-pet-perch="cta"
            onClick={onCreateProject}
            aria-label={desktopOpen ? undefined : 'New project'}
            title={desktopOpen ? undefined : 'New project'}
            className="flex h-9 w-full items-center overflow-hidden rounded-lg bg-surface/80 text-[13px] font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-surface hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center">
              <Plus size={15} weight="bold" aria-hidden="true" />
            </span>
            <span
              aria-hidden={!desktopOpen}
              className={`desktop-sidebar-layer whitespace-nowrap pr-3 ${
                desktopOpen ? 'opacity-100 delay-[60ms]' : 'opacity-0'
              }`}
            >
              New project
            </span>
          </button>
        </div>

        {/* Scrollable projects list: fixed 264px width so rows never reflow while sliding */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref={expandedListRef}
            aria-hidden={!desktopOpen}
            className={`desktop-sidebar-layer h-full w-[264px] ${
              desktopOpen
                ? 'opacity-100 delay-[60ms]'
                : 'pointer-events-none opacity-0'
            }`}
          >
            <ProjectItemsList
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={onSelectProject}
              onRenameProject={onRenameProject}
              onDeleteProject={onDeleteProject}
            />
          </div>
        </div>

        {/* Bottom row: fixed h-14 matches top ribbon & main bottom bar exactly */}
        <div
          data-pet-perch="bar-side"
          className="flex h-14 shrink-0 items-center border-t border-line px-2.5"
        >
          <SidebarSettingsButton
            expanded={desktopOpen}
            piiEnabled={piiEnabled}
            maskUrls={maskUrls}
            onTogglePii={onTogglePii}
            onToggleMaskUrls={onToggleMaskUrls}
            onClearSession={onClearSession}
          />
        </div>
      </aside>

      {/* Mobile slide-over <dialog> drawer */}
      <dialog
        ref={dialogRef}
        aria-label="Workspace navigation"
        onCancel={(event) => {
          event.preventDefault();
          onCloseMobile();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            onCloseMobile();
          }
        }}
        className="projects-drawer my-0 ml-0 mr-auto h-dvh max-h-dvh w-[min(19rem,84vw)] border-r border-line-strong bg-surface-muted p-0 text-ink shadow-2xl lg:hidden"
      >
        <div className="flex h-full min-h-0 flex-col bg-surface-muted/45 text-ink">
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line pl-2.5 pr-3">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation drawer"
                className="rail-expand-btn relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <img
                  src="/icon.svg"
                  alt=""
                  width={26}
                  height={26}
                  className="rail-logo shrink-0"
                />
                <SidebarSimple
                  size={18}
                  aria-hidden="true"
                  className="rail-sidebar-icon absolute text-ink"
                />
              </button>

              <Link
                href="/"
                className="inline-flex shrink-0 items-center rounded-md px-1 py-1 transition-colors hover:text-ink/80 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="whitespace-nowrap font-display text-[1.1875rem] font-medium leading-normal tracking-[-0.025em] text-ink">
                  BriefReady
                </span>
              </Link>
            </div>

            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation drawer"
              autoFocus
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <X size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>

          <div className="shrink-0 px-2.5 pb-1 pt-3">
            <button
              type="button"
              onClick={() => {
                onCreateProject();
                onCloseMobile();
              }}
              className="flex h-9 w-full items-center rounded-lg bg-surface/80 text-[13px] font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-surface hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <Plus size={15} weight="bold" aria-hidden="true" />
              </span>
              <span className="whitespace-nowrap pr-3">New project</span>
            </button>
          </div>

          <ProjectItemsList
            projects={projects}
            activeProjectId={activeProjectId}
            onSelectProject={(projectId) => {
              onSelectProject(projectId);
              onCloseMobile();
            }}
            onRenameProject={onRenameProject}
            onDeleteProject={onDeleteProject}
          />

          <div className="flex h-14 shrink-0 items-center border-t border-line px-2.5">
            <SidebarSettingsButton
              expanded
              piiEnabled={piiEnabled}
              maskUrls={maskUrls}
              onTogglePii={onTogglePii}
              onToggleMaskUrls={onToggleMaskUrls}
              onClearSession={onClearSession}
            />
          </div>
        </div>
      </dialog>
    </>
  );
}
