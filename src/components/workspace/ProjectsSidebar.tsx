'use client';

import {
  Archive,
  ArrowCounterClockwise,
  DotsThree,
  GearSix,
  PencilSimple,
  Plus,
  PushPin,
  PushPinSlash,
  SidebarSimple,
  Trash,
  X,
} from '@phosphor-icons/react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { SettingsPopover } from '@/components/header/SettingsPopover';
import { PROJECT_TYPE_LABELS } from '@/lib/constants';
import { computeReadiness } from '@/lib/readiness';
import { hasProjectContent, type ClientProject } from '@/lib/state';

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
  onTogglePinProject: (projectId: string) => void;
  onArchiveProject: (projectId: string) => void;
  onUnarchiveProject: (projectId: string, select?: boolean) => void;
  onDeleteProject: (projectId: string) => void;
}

type RingState =
  | { kind: 'score'; score: number }
  | { kind: 'draft' }
  | { kind: 'non_project' };

interface ProjectMeta {
  text: string;
  ring: RingState;
}

const RING_RADIUS = 13.25;
const RING_STROKE = 2.75;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const ARCHIVE_TOAST_MS = 5000;

function getProjectMeta(project: ClientProject): ProjectMeta {
  const { analysis, projectTypeOverride, source } = project.workspace;

  if (analysis) {
    if (!analysis.isProjectRequest) {
      return {
        text: 'Not a project brief',
        ring: { kind: 'non_project' },
      };
    }

    const effectiveType = projectTypeOverride ?? analysis.detectedProjectType;
    const readiness = computeReadiness(analysis, effectiveType);
    const ring: RingState = { kind: 'score', score: readiness.score };

    if (effectiveType) {
      return { text: PROJECT_TYPE_LABELS[effectiveType], ring };
    }
    if (source === 'fallback') {
      return { text: 'Manual brief', ring };
    }
    return { text: 'Analyzed', ring };
  }

  const trimmedLen = project.draftText.trim().length;
  if (trimmedLen === 0) {
    return { text: 'Empty draft', ring: { kind: 'draft' } };
  }
  return { text: 'Draft', ring: { kind: 'draft' } };
}

function ReadinessRing({ ring }: { ring: RingState }) {
  if (ring.kind === 'draft') {
    return (
      <span
        aria-label="Not analyzed yet"
        title="Not analyzed yet"
        className="relative inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center"
      >
        <svg
          width={30}
          height={30}
          viewBox="0 0 32 32"
          aria-hidden="true"
          className="text-line-strong"
        >
          <circle
            cx={16}
            cy={16}
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeDasharray="3.2 3.2"
          />
        </svg>
      </span>
    );
  }

  if (ring.kind === 'non_project') {
    return (
      <span
        aria-label="Not a project brief"
        title="Not a project brief"
        className="relative inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center"
      >
        <svg
          width={30}
          height={30}
          viewBox="0 0 32 32"
          aria-hidden="true"
          className="text-line-strong"
        >
          <circle
            cx={16}
            cy={16}
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeOpacity={0.7}
          />
        </svg>
        <span
          aria-hidden="true"
          className="absolute text-[10px] font-medium leading-none text-ink-subtle"
        >
          —
        </span>
      </span>
    );
  }

  const clamped = Math.max(0, Math.min(100, Math.round(ring.score)));
  const dashOffset =
    RING_CIRCUMFERENCE - (clamped / 100) * RING_CIRCUMFERENCE;
  const arcColorClass =
    clamped >= 75
      ? 'text-badge-verified-fg'
      : clamped >= 40
        ? 'text-badge-unverified-fg'
        : 'text-badge-clash-fg';

  return (
    <span
      role="progressbar"
      aria-label="Brief readiness"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-valuetext={`${clamped}% ready`}
      title={`${clamped}% ready`}
      className="relative inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center"
    >
      <svg
        width={30}
        height={30}
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="-rotate-90"
      >
        <circle
          cx={16}
          cy={16}
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth={RING_STROKE}
          strokeOpacity={0.65}
          className="text-line-strong"
        />
        <circle
          cx={16}
          cy={16}
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          className={`readiness-ring-arc ${arcColorClass}`}
        />
      </svg>
      <span
        aria-hidden="true"
        className={`text-trim absolute font-sans font-semibold leading-none text-ink ${
          clamped === 100 ? 'text-[8.5px] tracking-[-0.02em]' : 'text-[9.5px]'
        }`}
      >
        {clamped}
      </span>
    </span>
  );
}

/**
 * Light-dismiss fallback for browsers without `<dialog closedby="any">`.
 * Requires both pointerdown and pointerup outside the dialog box so text
 * selection drags ending on the backdrop never accidentally close it.
 */
function useDialogLightDismiss(
  dialogRef: RefObject<HTMLDialogElement | null>,
  enabled: boolean,
  onDismiss: () => void,
) {
  useEffect(() => {
    if (!enabled) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        onDismiss();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dialogRef, enabled, onDismiss]);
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

function SidebarArchivedButton({
  expanded,
  active,
  onClick,
}: {
  expanded: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={expanded ? undefined : 'Archived projects'}
      title={expanded ? undefined : 'Archived projects'}
      className={`flex h-9 w-full items-center overflow-hidden rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
        active
          ? 'bg-surface text-ink'
          : 'text-ink-muted hover:bg-surface hover:text-ink'
      }`}
    >
      <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center">
        <Archive
          size={16}
          weight="regular"
          aria-hidden="true"
          className={`absolute shrink-0 transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
            active ? 'opacity-0' : 'opacity-100'
          }`}
        />
        <Archive
          size={16}
          weight="fill"
          aria-hidden="true"
          className={`absolute shrink-0 transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
            active ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </span>
      <span
        aria-hidden={!expanded}
        className={`desktop-sidebar-layer whitespace-nowrap pr-2.5 ${
          expanded ? 'opacity-100 delay-[60ms]' : 'opacity-0'
        }`}
      >
        Archived
      </span>
    </button>
  );
}

function ProjectActionsMenu({
  project,
  isActiveRow,
  onRequestPin,
  onRequestRename,
  onRequestArchive,
  onRequestDelete,
}: {
  project: ClientProject;
  isActiveRow: boolean;
  onRequestPin: () => void;
  onRequestRename: () => void;
  onRequestArchive: () => void;
  onRequestDelete: () => void;
}) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const triggerId = `project-menu-btn-${safeId}`;
  const popoverId = `project-menu-${safeId}`;
  const anchorName = `--project-anchor-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enterModeRef = useRef<'none' | 'first' | 'last'>('none');
  const pointerDownRef = useRef(false);

  const [open, setOpen] = useState(false);

  const hideMenu = useCallback(() => {
    const el = popoverRef.current;
    if (el && el.matches(':popover-open')) {
      el.hidePopover();
    }
  }, []);

  // Only install explicit ARIA menu roles when native focusgroup is unsupported
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    if ('focusGroup' in HTMLElement.prototype) return;

    group.setAttribute('role', 'menu');
    const items = group.querySelectorAll('button');
    items.forEach((btn) => {
      btn.setAttribute('role', 'menuitem');
    });
  }, []);

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === 'open';
      setOpen(nextOpen);

      if (!nextOpen) {
        enterModeRef.current = 'none';
        return;
      }

      if (enterModeRef.current !== 'none') {
        const mode = enterModeRef.current;
        enterModeRef.current = 'none';
        window.requestAnimationFrame(() => {
          const valid = itemRefs.current.filter(
            (item): item is HTMLButtonElement => item !== null,
          );
          if (valid.length === 0) return;
          const target = mode === 'last' ? valid[valid.length - 1] : valid[0];
          target.focus({ preventScroll: true });
        });
      }
    };

    popover.addEventListener('toggle', handleToggle);
    return () => popover.removeEventListener('toggle', handleToggle);
  }, []);

  // Fallback fixed placement for engines without CSS Anchor Positioning
  useEffect(() => {
    if (!open) return;
    if (CSS.supports('position-area', 'block-end')) return;
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;

    const triggerRect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 8;

    let top = triggerRect.bottom + 4;
    if (top + popRect.height > window.innerHeight - margin) {
      top = Math.max(margin, triggerRect.top - popRect.height - 4);
    }

    let left = triggerRect.right - popRect.width;
    left = Math.max(
      margin,
      Math.min(left, window.innerWidth - popRect.width - margin),
    );

    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }, [open]);

  function handleTriggerPointerDown() {
    pointerDownRef.current = true;
    enterModeRef.current = 'none';
  }

  function handleTriggerClick() {
    if (!pointerDownRef.current && !open) {
      enterModeRef.current = 'first';
    }
    pointerDownRef.current = false;
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const targetMode = event.key === 'ArrowUp' ? 'last' : 'first';
      if (open) {
        const valid = itemRefs.current.filter(
          (item): item is HTMLButtonElement => item !== null,
        );
        if (valid.length === 0) return;
        const target =
          targetMode === 'last' ? valid[valid.length - 1] : valid[0];
        target.focus({ preventScroll: true });
      } else {
        enterModeRef.current = targetMode;
        popoverRef.current?.showPopover();
      }
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(
      (item): item is HTMLButtonElement => item !== null,
    );
    if (items.length === 0) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hideMenu();
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }

    if (event.key === 'Tab') {
      hideMenu();
      return;
    }

    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }

    const currentIdx = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let nextIdx = 0;
    if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = items.length - 1;
    } else if (event.key === 'ArrowDown') {
      nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
    } else {
      nextIdx =
        currentIdx < 0
          ? items.length - 1
          : (currentIdx - 1 + items.length) % items.length;
    }

    event.preventDefault();
    event.stopPropagation();
    items[nextIdx].focus({ preventScroll: true });
  }

  function runAction(fn: () => void) {
    hideMenu();
    fn();
  }

  const actions = [
    {
      label: project.pinned ? 'Unpin' : 'Pin',
      Icon: project.pinned ? PushPinSlash : PushPin,
      destructive: false,
      onClick: onRequestPin,
    },
    {
      label: 'Rename',
      Icon: PencilSimple,
      destructive: false,
      onClick: onRequestRename,
    },
    {
      label: 'Archive',
      Icon: Archive,
      destructive: false,
      onClick: onRequestArchive,
    },
  ] as const;

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        popoverTarget={popoverId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`More actions for ${project.title}`}
        title="More actions"
        onPointerDown={handleTriggerPointerDown}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        style={{ anchorName } as CSSProperties}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150 hover:bg-ink/8 hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ink ${
          open
            ? 'bg-ink/8 text-ink opacity-100'
            : isActiveRow
              ? 'text-ink-muted opacity-100'
              : 'text-ink-subtle opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100'
        }`}
      >
        <DotsThree size={16} weight="bold" aria-hidden="true" />
      </button>

      {/* Immediately after trigger so browsers never attach implicit aria-details */}
      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        style={{ positionAnchor: anchorName } as CSSProperties}
        className="project-menu-popover min-w-[11rem] rounded-xl border border-line bg-surface-elevated p-1 text-ink shadow-xl"
      >
        <div
          ref={groupRef}
          aria-labelledby={triggerId}
          onKeyDown={handleMenuKeyDown}
          {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
          className="flex flex-col"
        >
          {actions.map((action, index) => {
            const Icon = action.Icon;
            return (
              <button
                key={action.label}
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                onClick={() => runAction(action.onClick)}
                onPointerMove={(e) => {
                  if (document.activeElement !== e.currentTarget) {
                    e.currentTarget.focus({ preventScroll: true });
                  }
                }}
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-ink-muted transition-colors duration-100 hover:bg-surface-muted hover:text-ink focus:bg-surface-muted focus:text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
              >
                <Icon size={14} aria-hidden="true" className="shrink-0" />
                <span className="whitespace-nowrap">{action.label}</span>
              </button>
            );
          })}

          <hr aria-hidden="true" className="my-1 border-line" />

          <button
            ref={(node) => {
              itemRefs.current[actions.length] = node;
            }}
            type="button"
            onClick={() => runAction(onRequestDelete)}
            onPointerMove={(e) => {
              if (document.activeElement !== e.currentTarget) {
                e.currentTarget.focus({ preventScroll: true });
              }
            }}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-badge-clash-fg transition-colors duration-100 hover:bg-badge-clash-bg focus:bg-badge-clash-bg focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-badge-clash-fg"
          >
            <Trash size={14} aria-hidden="true" className="shrink-0" />
            <span className="whitespace-nowrap">Delete</span>
          </button>
        </div>
      </div>
    </>
  );
}

function ProjectItemsList({
  projects,
  activeProjectId,
  metaById,
  onSelectProject,
  onTogglePinProject,
  onRequestRename,
  onRequestArchive,
  onRequestDelete,
}: {
  projects: readonly ClientProject[];
  activeProjectId: string;
  metaById: ReadonlyMap<string, ProjectMeta>;
  onSelectProject: (projectId: string) => void;
  onTogglePinProject: (projectId: string) => void;
  onRequestRename: (project: ClientProject) => void;
  onRequestArchive: (project: ClientProject) => void;
  onRequestDelete: (project: ClientProject) => void;
}) {
  const pinnedProjects = useMemo(
    () => projects.filter((p) => p.pinned),
    [projects],
  );
  const regularProjects = useMemo(
    () => projects.filter((p) => !p.pinned),
    [projects],
  );

  function renderRow(project: ClientProject) {
    const isActive = project.id === activeProjectId;
    const meta = metaById.get(project.id) ?? {
      text: 'Empty draft',
      ring: { kind: 'draft' as const },
    };

    return (
      <li
        key={project.id}
        data-pet-perch={isActive ? 'card' : undefined}
        className={`group relative rounded-lg transition-colors ${
          isActive
            ? 'bg-surface text-ink'
            : 'text-ink-muted hover:bg-surface/55 hover:text-ink'
        }`}
      >
        {/* 30px ring gets equal 10px padding on all sides (pl-2.5, gap-2.5, and centered in ~50px row) */}
        <div className="flex items-center gap-1.5 pl-2.5 pr-2">
          <button
            type="button"
            onClick={() => onSelectProject(project.id)}
            aria-current={isActive ? 'page' : undefined}
            title={project.title}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
          >
            <ReadinessRing ring={meta.ring} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1">
                {project.pinned && (
                  <PushPin
                    size={11}
                    weight="fill"
                    aria-hidden="true"
                    className="shrink-0 text-ink-subtle"
                  />
                )}
                <span
                  className={`block truncate text-[13px] leading-snug ${
                    isActive ? 'font-semibold text-ink' : 'font-medium'
                  }`}
                >
                  {project.title}
                </span>
              </span>
              <span className="mt-0.5 block truncate text-[11px] leading-tight text-ink-subtle">
                {meta.text}
              </span>
            </span>
          </button>

          <ProjectActionsMenu
            project={project}
            isActiveRow={isActive}
            onRequestPin={() => onTogglePinProject(project.id)}
            onRequestRename={() => onRequestRename(project)}
            onRequestArchive={() => onRequestArchive(project)}
            onRequestDelete={() => onRequestDelete(project)}
          />
        </div>
      </li>
    );
  }

  return (
    <nav
      aria-label="Client projects"
      className="projects-nav h-full min-h-0 flex-1 overflow-y-auto overscroll-none p-2.5"
    >
      {pinnedProjects.length > 0 && (
        <div className="mb-2.5">
          <p className="px-2.5 pb-1.5 text-[11px] font-medium text-ink-subtle">
            Pinned
          </p>
          <ul className="space-y-1">{pinnedProjects.map(renderRow)}</ul>
        </div>
      )}

      <div>
        <p className="px-2.5 pb-1.5 text-[11px] font-medium text-ink-subtle">
          Projects
        </p>
        {regularProjects.length > 0 ? (
          <ul className="space-y-1">{regularProjects.map(renderRow)}</ul>
        ) : pinnedProjects.length > 0 ? (
          <p className="px-2.5 py-1 text-xs text-ink-subtle">
            All active projects are pinned.
          </p>
        ) : (
          <p className="px-2.5 py-1 text-xs text-ink-subtle">
            No projects yet.
          </p>
        )}
      </div>
    </nav>
  );
}

function RenameProjectDialog({
  project,
  onClose,
  onSave,
}: {
  project: ClientProject | null;
  onClose: () => void;
  onSave: (projectId: string, title: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState('');
  const titleId = useId();
  const canSave = draft.trim().length > 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (project) {
      setDraft(project.title);
      if (!dialog.open) {
        dialog.showModal();
      }
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [project]);

  useDialogLightDismiss(dialogRef, Boolean(project), onClose);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !canSave) return;
    onSave(project.id, draft);
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="project-modal m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line-strong bg-surface-elevated p-5 text-ink shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <h1
          id={titleId}
          className="font-display text-lg font-medium tracking-[-0.02em] text-ink"
        >
          Rename project
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close rename dialog"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
        >
          <X size={15} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor={`${titleId}-input`}
            className="block text-xs font-medium text-ink-muted"
          >
            Project name
          </label>
          <input
            ref={inputRef}
            id={`${titleId}-input`}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={56}
            placeholder="Untitled brief"
            className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
          />
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-line px-3.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

function DeleteProjectDialog({
  project,
  onClose,
  onConfirm,
}: {
  project: ClientProject | null;
  onClose: () => void;
  onConfirm: (projectId: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (project) {
      if (!dialog.open) {
        dialog.showModal();
      }
      window.requestAnimationFrame(() => {
        cancelBtnRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [project]);

  useDialogLightDismiss(dialogRef, Boolean(project), onClose);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="project-modal m-auto w-[min(25rem,calc(100vw-2rem))] rounded-2xl border border-line-strong bg-surface-elevated p-5 text-ink shadow-2xl"
    >
      <h1
        id={titleId}
        className="font-display text-lg font-medium tracking-[-0.02em] text-ink"
      >
        Delete project?
      </h1>
      <p id={descId} className="mt-2 break-words text-[13px] leading-relaxed text-ink-muted">
        {project ? (
          <>
            <span className="font-medium text-ink">
              &ldquo;{project.title}&rdquo;
            </span>{' '}
            will be permanently removed from this browser session.
          </>
        ) : (
          'This project will be permanently removed from this browser session.'
        )}
      </p>

      <div className="mt-5 flex items-center justify-end gap-2">
        <button
          ref={cancelBtnRef}
          type="button"
          onClick={onClose}
          autoFocus
          className="inline-flex h-9 items-center justify-center rounded-lg border border-line px-3.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            if (!project) return;
            onConfirm(project.id);
            onClose();
          }}
          className="inline-flex h-9 items-center justify-center rounded-lg border border-badge-clash-border bg-badge-clash-bg px-4 text-xs font-semibold text-badge-clash-fg transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-clash-fg"
        >
          Delete
        </button>
      </div>
    </dialog>
  );
}

function ArchivedActionsMenu({
  project,
  isActiveRow,
  onRestore,
  onDelete,
}: {
  project: ClientProject;
  isActiveRow: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const triggerId = `archived-menu-btn-${safeId}`;
  const popoverId = `archived-menu-${safeId}`;
  const anchorName = `--archived-anchor-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enterModeRef = useRef<'none' | 'first' | 'last'>('none');
  const pointerDownRef = useRef(false);
  const [open, setOpen] = useState(false);

  const hideMenu = useCallback(() => {
    const el = popoverRef.current;
    if (el && el.matches(':popover-open')) {
      el.hidePopover();
    }
  }, []);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    if ('focusGroup' in HTMLElement.prototype) return;

    group.setAttribute('role', 'menu');
    group.querySelectorAll('button').forEach((btn) => {
      btn.setAttribute('role', 'menuitem');
    });
  }, []);

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === 'open';
      setOpen(nextOpen);
      if (!nextOpen) {
        enterModeRef.current = 'none';
        return;
      }
      if (enterModeRef.current !== 'none') {
        const mode = enterModeRef.current;
        enterModeRef.current = 'none';
        window.requestAnimationFrame(() => {
          const valid = itemRefs.current.filter(
            (item): item is HTMLButtonElement => item !== null,
          );
          if (valid.length === 0) return;
          (mode === 'last' ? valid[valid.length - 1] : valid[0]).focus({
            preventScroll: true,
          });
        });
      }
    };

    popover.addEventListener('toggle', handleToggle);
    return () => popover.removeEventListener('toggle', handleToggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (CSS.supports('position-area', 'block-end')) return;
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;

    const triggerRect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 8;

    let top = triggerRect.bottom + 4;
    if (top + popRect.height > window.innerHeight - margin) {
      top = Math.max(margin, triggerRect.top - popRect.height - 4);
    }

    let left = triggerRect.right - popRect.width;
    left = Math.max(
      margin,
      Math.min(left, window.innerWidth - popRect.width - margin),
    );

    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
  }, [open]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(
      (item): item is HTMLButtonElement => item !== null,
    );
    if (items.length === 0) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hideMenu();
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }

    if (event.key === 'Tab') {
      hideMenu();
      return;
    }

    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

    const currentIdx = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const nextIdx =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? currentIdx < 0
              ? 0
              : (currentIdx + 1) % items.length
            : currentIdx < 0
              ? items.length - 1
              : (currentIdx - 1 + items.length) % items.length;

    event.preventDefault();
    event.stopPropagation();
    items[nextIdx].focus({ preventScroll: true });
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        popoverTarget={popoverId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`More actions for ${project.title}`}
        title="More actions"
        onPointerDown={() => {
          pointerDownRef.current = true;
          enterModeRef.current = 'none';
        }}
        onClick={() => {
          if (!pointerDownRef.current && !open) {
            enterModeRef.current = 'first';
          }
          pointerDownRef.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const targetMode = event.key === 'ArrowUp' ? 'last' : 'first';
            if (open) {
              const valid = itemRefs.current.filter(
                (item): item is HTMLButtonElement => item !== null,
              );
              if (valid.length === 0) return;
              (targetMode === 'last'
                ? valid[valid.length - 1]
                : valid[0]
              ).focus({ preventScroll: true });
            } else {
              enterModeRef.current = targetMode;
              popoverRef.current?.showPopover();
            }
          }
        }}
        style={{ anchorName } as CSSProperties}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150 hover:bg-ink/8 hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ink ${
          open
            ? 'bg-ink/8 text-ink opacity-100'
            : isActiveRow
              ? 'text-ink-muted opacity-100'
              : 'text-ink-subtle opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100'
        }`}
      >
        <DotsThree size={16} weight="bold" aria-hidden="true" />
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        style={{ positionAnchor: anchorName } as CSSProperties}
        className="project-menu-popover min-w-[11rem] rounded-xl border border-line bg-surface-elevated p-1 text-ink shadow-xl"
      >
        <div
          ref={groupRef}
          aria-labelledby={triggerId}
          onKeyDown={handleMenuKeyDown}
          {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
          className="flex flex-col"
        >
          <button
            ref={(node) => {
              itemRefs.current[0] = node;
            }}
            type="button"
            onClick={() => {
              hideMenu();
              onRestore();
            }}
            onPointerMove={(e) => {
              if (document.activeElement !== e.currentTarget) {
                e.currentTarget.focus({ preventScroll: true });
              }
            }}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-ink-muted transition-colors duration-100 hover:bg-surface-muted hover:text-ink focus:bg-surface-muted focus:text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
          >
            <ArrowCounterClockwise
              size={14}
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="whitespace-nowrap">Restore</span>
          </button>

          <hr aria-hidden="true" className="my-1 border-line" />

          <button
            ref={(node) => {
              itemRefs.current[1] = node;
            }}
            type="button"
            onClick={() => {
              hideMenu();
              onDelete();
            }}
            onPointerMove={(e) => {
              if (document.activeElement !== e.currentTarget) {
                e.currentTarget.focus({ preventScroll: true });
              }
            }}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium text-badge-clash-fg transition-colors duration-100 hover:bg-badge-clash-bg focus:bg-badge-clash-bg focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-badge-clash-fg"
          >
            <Trash size={14} aria-hidden="true" className="shrink-0" />
            <span className="whitespace-nowrap">Delete</span>
          </button>
        </div>
      </div>
    </>
  );
}

function ArchivedItemsList({
  projects,
  activeProjectId,
  metaById,
  onBack,
  onSelectProject,
  onRestoreProject,
  onRequestDelete,
}: {
  projects: readonly ClientProject[];
  activeProjectId: string;
  metaById: ReadonlyMap<string, ProjectMeta>;
  onBack: () => void;
  onSelectProject: (projectId: string) => void;
  onRestoreProject: (projectId: string) => void;
  onRequestDelete: (project: ClientProject) => void;
}) {
  return (
    <nav
      aria-label="Archived projects"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onBack();
        }
      }}
      className="projects-nav h-full min-h-0 flex-1 overflow-y-auto overscroll-none p-2.5"
    >
      <p className="px-2.5 pb-1.5 text-[11px] font-medium text-ink-subtle">
        Archived
      </p>

      {projects.length === 0 ? (
        <p className="px-2.5 py-1 text-xs text-ink-subtle">
          No archived projects.
        </p>
      ) : (
        <ul className="space-y-1">
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            const meta = metaById.get(project.id) ?? {
              text: 'Empty draft',
              ring: { kind: 'draft' as const },
            };
            return (
              <li
                key={project.id}
                data-pet-perch={isActive ? 'card' : undefined}
                className={`group relative rounded-lg transition-colors ${
                  isActive
                    ? 'bg-surface text-ink'
                    : 'text-ink-muted hover:bg-surface/55 hover:text-ink'
                }`}
              >
                <div className="flex items-center gap-1.5 pl-2.5 pr-2">
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={project.title}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
                  >
                    <ReadinessRing ring={meta.ring} />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-[13px] leading-snug ${
                          isActive ? 'font-semibold text-ink' : 'font-medium'
                        }`}
                      >
                        {project.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] leading-tight text-ink-subtle">
                        {meta.text}
                      </span>
                    </span>
                  </button>

                  <ArchivedActionsMenu
                    project={project}
                    isActiveRow={isActive}
                    onRestore={() => onRestoreProject(project.id)}
                    onDelete={() => onRequestDelete(project)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

function SidebarSwipeViews({
  showArchived,
  activeProjects,
  archivedProjects,
  activeProjectId,
  metaById,
  onSelectProject,
  onTogglePinProject,
  onRequestRename,
  onRequestArchive,
  onRequestDelete,
  onBackFromArchived,
  onSelectArchivedProject,
  onRestoreArchivedProject,
}: {
  showArchived: boolean;
  activeProjects: readonly ClientProject[];
  archivedProjects: readonly ClientProject[];
  activeProjectId: string;
  metaById: ReadonlyMap<string, ProjectMeta>;
  onSelectProject: (projectId: string) => void;
  onTogglePinProject: (projectId: string) => void;
  onRequestRename: (project: ClientProject) => void;
  onRequestArchive: (project: ClientProject) => void;
  onRequestDelete: (project: ClientProject) => void;
  onBackFromArchived: () => void;
  onSelectArchivedProject: (projectId: string) => void;
  onRestoreArchivedProject: (projectId: string) => void;
}) {
  const mainPanelRef = useRef<HTMLDivElement | null>(null);
  const archivedPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mainPanelRef.current) {
      mainPanelRef.current.inert = showArchived;
    }
    if (archivedPanelRef.current) {
      archivedPanelRef.current.inert = !showArchived;
    }
  }, [showArchived]);

  return (
    <div className="h-full w-full overflow-hidden">
      <div
        data-view={showArchived ? 'archived' : 'projects'}
        className="sidebar-swipe-track"
      >
        <div
          ref={mainPanelRef}
          aria-hidden={showArchived}
          className={`sidebar-swipe-panel ${
            showArchived ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <ProjectItemsList
            projects={activeProjects}
            activeProjectId={activeProjectId}
            metaById={metaById}
            onSelectProject={onSelectProject}
            onTogglePinProject={onTogglePinProject}
            onRequestRename={onRequestRename}
            onRequestArchive={onRequestArchive}
            onRequestDelete={onRequestDelete}
          />
        </div>

        <div
          ref={archivedPanelRef}
          aria-hidden={!showArchived}
          className={`sidebar-swipe-panel ${
            showArchived ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <ArchivedItemsList
            projects={archivedProjects}
            activeProjectId={activeProjectId}
            metaById={metaById}
            onBack={onBackFromArchived}
            onSelectProject={onSelectArchivedProject}
            onRestoreProject={onRestoreArchivedProject}
            onRequestDelete={onRequestDelete}
          />
        </div>
      </div>
    </div>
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
  onTogglePinProject,
  onArchiveProject,
  onUnarchiveProject,
  onDeleteProject,
}: ProjectsSidebarProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const expandedListRef = useRef<HTMLDivElement | null>(null);
  const expandedHeaderRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [renamingProject, setRenamingProject] = useState<ClientProject | null>(
    null,
  );
  const [deletingProject, setDeletingProject] = useState<ClientProject | null>(
    null,
  );
  const [showArchived, setShowArchived] = useState(false);
  const [archiveToast, setArchiveToast] = useState<{
    projectId: string;
    title: string;
    wasActive: boolean;
  } | null>(null);

  const metaById = useMemo(() => {
    const map = new Map<string, ProjectMeta>();
    for (const project of projects) {
      map.set(project.id, getProjectMeta(project));
    }
    return map;
  }, [projects]);

  const activeProjects = useMemo(
    () =>
      projects.filter(
        (p) => !p.archived && (hasProjectContent(p) || p.pinned),
      ),
    [projects],
  );
  const archivedProjects = useMemo(
    () => projects.filter((p) => p.archived),
    [projects],
  );

  // Slide back to main projects list automatically when the last archived brief is gone
  useEffect(() => {
    if (showArchived && archivedProjects.length === 0) {
      setShowArchived(false);
    }
  }, [showArchived, archivedProjects.length]);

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

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setArchiveToast(null);
  }, []);

  const handleRequestArchive = useCallback(
    (project: ClientProject) => {
      const wasActive = project.id === activeProjectId;
      onArchiveProject(project.id);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setArchiveToast({
        projectId: project.id,
        title: project.title,
        wasActive,
      });
      toastTimerRef.current = setTimeout(() => {
        setArchiveToast(null);
        toastTimerRef.current = null;
      }, ARCHIVE_TOAST_MS);
    },
    [activeProjectId, onArchiveProject],
  );

  const handleUndoArchive = useCallback(() => {
    if (!archiveToast) return;
    onUnarchiveProject(archiveToast.projectId, archiveToast.wasActive);
    dismissToast();
  }, [archiveToast, dismissToast, onUnarchiveProject]);

  const handleConfirmDelete = useCallback(
    (projectId: string) => {
      onDeleteProject(projectId);
      if (archiveToast?.projectId === projectId) {
        dismissToast();
      }
    },
    [archiveToast, dismissToast, onDeleteProject],
  );

  return (
    <>
      {/* Desktop animated sidebar: icon, plus, archived, and gear remain stationary at exact x=28px */}
      <aside
        data-open={desktopOpen ? 'true' : 'false'}
        aria-label="Workspace navigation"
        className="desktop-sidebar relative hidden h-full shrink-0 flex-col overflow-hidden border-r border-line bg-surface-muted/45 lg:flex"
      >
        {/* Top row: calc(16.5rem - 1px) matches border-r content box so right edges never clip */}
        <div className="flex h-14 w-[calc(16.5rem-1px)] shrink-0 items-center justify-between gap-2 border-b border-line px-2.5">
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
                draggable={false}
                className="rail-logo pointer-events-none shrink-0 select-none"
              />
              <SidebarSimple
                size={18}
                aria-hidden="true"
                className="rail-sidebar-icon pointer-events-none absolute text-ink"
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
        <div className="shrink-0 px-2.5 pt-2.5">
          <button
            type="button"
            data-pet-perch="cta"
            onClick={() => {
              setShowArchived(false);
              onCreateProject();
            }}
            aria-label={desktopOpen ? undefined : 'New project'}
            title={desktopOpen ? undefined : 'New project'}
            className="flex h-9 w-full items-center overflow-hidden rounded-lg bg-surface/80 text-[13px] font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-surface hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center">
              <Plus size={15} weight="bold" aria-hidden="true" />
            </span>
            <span
              aria-hidden={!desktopOpen}
              className={`desktop-sidebar-layer whitespace-nowrap pr-2.5 ${
                desktopOpen ? 'opacity-100 delay-[60ms]' : 'opacity-0'
              }`}
            >
              New project
            </span>
          </button>
        </div>

        {/* Scrollable projects list: fixed width matching content box so rows never reflow while sliding */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref={expandedListRef}
            aria-hidden={!desktopOpen}
            className={`desktop-sidebar-layer h-full w-[calc(16.5rem-1px)] ${
              desktopOpen
                ? 'opacity-100 delay-[60ms]'
                : 'pointer-events-none opacity-0'
            }`}
          >
            <SidebarSwipeViews
              showArchived={showArchived}
              activeProjects={activeProjects}
              archivedProjects={archivedProjects}
              activeProjectId={activeProjectId}
              metaById={metaById}
              onSelectProject={onSelectProject}
              onTogglePinProject={onTogglePinProject}
              onRequestRename={setRenamingProject}
              onRequestArchive={handleRequestArchive}
              onRequestDelete={setDeletingProject}
              onBackFromArchived={() => setShowArchived(false)}
              onSelectArchivedProject={onSelectProject}
              onRestoreArchivedProject={(projectId) => {
                onUnarchiveProject(projectId, false);
              }}
            />
          </div>
        </div>

        {/* Archived projects entry docked cleanly above Settings when non-empty */}
        {archivedProjects.length > 0 && (
          <div className="shrink-0 px-2.5 pb-2.5">
            <SidebarArchivedButton
              expanded={desktopOpen}
              active={showArchived}
              onClick={() => {
                if (!desktopOpen) {
                  onOpenDesktop();
                  setShowArchived(true);
                } else {
                  setShowArchived((prev) => !prev);
                }
              }}
            />
          </div>
        )}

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
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-2.5">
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
                  draggable={false}
                  className="rail-logo pointer-events-none shrink-0 select-none"
                />
                <SidebarSimple
                  size={18}
                  aria-hidden="true"
                  className="rail-sidebar-icon pointer-events-none absolute text-ink"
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

          <div className="shrink-0 px-2.5 pt-2.5">
            <button
              type="button"
              onClick={() => {
                setShowArchived(false);
                onCreateProject();
                onCloseMobile();
              }}
              className="flex h-9 w-full items-center rounded-lg bg-surface/80 text-[13px] font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-surface hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center">
                <Plus size={15} weight="bold" aria-hidden="true" />
              </span>
              <span className="whitespace-nowrap pr-2.5">New project</span>
            </button>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden">
            <SidebarSwipeViews
              showArchived={showArchived}
              activeProjects={activeProjects}
              archivedProjects={archivedProjects}
              activeProjectId={activeProjectId}
              metaById={metaById}
              onSelectProject={(projectId) => {
                onSelectProject(projectId);
                onCloseMobile();
              }}
              onTogglePinProject={onTogglePinProject}
              onRequestRename={setRenamingProject}
              onRequestArchive={handleRequestArchive}
              onRequestDelete={setDeletingProject}
              onBackFromArchived={() => setShowArchived(false)}
              onSelectArchivedProject={(projectId) => {
                onSelectProject(projectId);
                onCloseMobile();
              }}
              onRestoreArchivedProject={(projectId) => {
                onUnarchiveProject(projectId, false);
              }}
            />
          </div>

          {archivedProjects.length > 0 && (
            <div className="shrink-0 px-2.5 pb-2.5">
              <SidebarArchivedButton
                expanded
                active={showArchived}
                onClick={() => setShowArchived((prev) => !prev)}
              />
            </div>
          )}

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

      {/* Modals rendered once at root of sidebar for clean top-layer stacking */}
      <RenameProjectDialog
        project={renamingProject}
        onClose={() => setRenamingProject(null)}
        onSave={onRenameProject}
      />

      <DeleteProjectDialog
        project={deletingProject}
        onClose={() => setDeletingProject(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Non-blocking undo toast on archive */}
      {archiveToast && (
        <div
          role="status"
          aria-live="polite"
          className="sidebar-toast fixed bottom-5 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-line-strong bg-surface-elevated px-3.5 py-2.5 text-xs text-ink shadow-xl"
        >
          <span className="truncate">
            Archived{' '}
            <span className="font-semibold">&ldquo;{archiveToast.title}&rdquo;</span>
          </span>
          <button
            type="button"
            onClick={handleUndoArchive}
            className="shrink-0 font-semibold text-ink underline decoration-line-strong underline-offset-2 transition-colors hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-subtle transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
          >
            <X size={12} weight="bold" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
