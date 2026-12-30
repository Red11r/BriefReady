'use client';

import {
  CaretDown,
  Check,
  DeviceMobile,
  Globe,
  Sparkle,
  Swatches,
  type IconProps,
} from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from 'react';
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from '@/lib/constants';
import type { ProjectType } from '@/lib/contracts';

export interface ProjectTypeSelectProps {
  id: string;
  value: ProjectType | null;
  onChange: (projectType: ProjectType | null) => void;
  detectedProjectType?: ProjectType | null;
  placement?: 'up' | 'down';
  variant?: 'default' | 'ghost';
}

interface OptionMeta {
  value: ProjectType | null;
  label: string;
  Icon: ComponentType<IconProps>;
}

const TYPE_ICONS: Record<ProjectType, ComponentType<IconProps>> = {
  website: Globe,
  mobile_app: DeviceMobile,
  ui_ux_design: Swatches,
};

export function ProjectTypeSelect({
  id,
  value,
  onChange,
  detectedProjectType = null,
  placement = 'down',
  variant = 'default',
}: ProjectTypeSelectProps) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const popoverId = `type-menu-${safeId}`;
  const anchorName = `--type-anchor-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);

  const options: readonly OptionMeta[] = useMemo(
    () => [
      {
        value: null,
        label: detectedProjectType
          ? `Auto-detect (${PROJECT_TYPE_LABELS[detectedProjectType]})`
          : 'Auto-detect',
        Icon: Sparkle,
      },
      ...PROJECT_TYPES.map((pt) => ({
        value: pt,
        label: PROJECT_TYPE_LABELS[pt],
        Icon: TYPE_ICONS[pt],
      })),
    ],
    [detectedProjectType],
  );

  const selectedOption =
    options.find((opt) => opt.value === value) ?? options[0];
  const SelectedIcon = selectedOption.Icon;
  const triggerLabel =
    variant === 'ghost' && value === null
      ? detectedProjectType
        ? PROJECT_TYPE_LABELS[detectedProjectType]
        : 'Auto-detect'
      : selectedOption.label;
  const triggerTitle =
    variant === 'ghost' && value === null && detectedProjectType
      ? `Auto-detected: ${PROJECT_TYPE_LABELS[detectedProjectType]}`
      : undefined;

  const hideMenu = useCallback(() => {
    const el = popoverRef.current;
    if (el && el.matches(':popover-open')) {
      el.hidePopover();
    }
  }, []);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === 'open';
      setOpen(nextOpen);
      if (nextOpen) {
        const selectedIdx = Math.max(
          0,
          options.findIndex((opt) => opt.value === value),
        );
        window.requestAnimationFrame(() => {
          optionRefs.current[selectedIdx]?.focus();
        });
      }
    };

    el.addEventListener('toggle', handleToggle);
    return () => {
      el.removeEventListener('toggle', handleToggle);
    };
  }, [options, value]);

  // Fallback fixed placement for browsers without CSS anchor positioning.
  useEffect(() => {
    if (!open) return;
    if (CSS.supports('position-area', 'block-end')) return;
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    const rect = trigger.getBoundingClientRect();
    popover.style.left = `${rect.left}px`;
    if (placement === 'up') {
      popover.style.top = 'auto';
      popover.style.bottom = `${window.innerHeight - rect.top + 8}px`;
    } else {
      popover.style.bottom = 'auto';
      popover.style.top = `${rect.bottom + 8}px`;
    }
  }, [open, placement]);

  function handleSelect(nextValue: ProjectType | null) {
    onChange(nextValue);
    hideMenu();
    triggerRef.current?.focus();
  }

  function handleOptionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIndex = (index + 1) % options.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex = (index - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = options.length - 1;
    } else if (event.key === 'Escape') {
      event.preventDefault();
      hideMenu();
      triggerRef.current?.focus();
      return;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    optionRefs.current[nextIndex]?.focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        popoverTarget={popoverId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={variant === 'ghost' ? `Project type: ${triggerLabel}` : undefined}
        title={triggerTitle}
        style={{ anchorName } as React.CSSProperties}
        className={
          variant === 'ghost'
            ? `inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-[background-color,color] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                open
                  ? 'bg-ink/[0.06] text-ink'
                  : 'bg-transparent text-ink-muted hover:bg-ink/[0.05] hover:text-ink'
              }`
            : `inline-flex h-9 shrink-0 items-center justify-between gap-2.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium text-ink transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                open
                  ? 'border-line-strong bg-surface-elevated'
                  : 'border-line bg-surface hover:border-line-strong'
              }`
        }
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <SelectedIcon
            size={variant === 'ghost' ? 13 : 14}
            weight="regular"
            aria-hidden="true"
            className="shrink-0 text-ink-subtle"
          />
          <span className="text-trim whitespace-nowrap leading-none">
            {triggerLabel}
          </span>
        </span>
        <CaretDown
          size={variant === 'ghost' ? 11 : 13}
          weight="bold"
          aria-hidden="true"
          className={`shrink-0 text-ink-subtle transition-[rotate,color] duration-200 ease-[var(--ease-out)] ${
            open ? 'rotate-180 text-ink-muted' : ''
          }`}
        />
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        role="listbox"
        aria-label="Project type"
        style={{ positionAnchor: anchorName } as React.CSSProperties}
        className={`type-menu-popover ${
          placement === 'up' ? 'type-menu-popover-up' : ''
        } min-w-[11.5rem] rounded-xl border border-line bg-surface-elevated p-1 text-ink shadow-xl`}
      >
        {options.map((opt, index) => {
          const isSelected = opt.value === value;
          const Icon = opt.Icon;
          return (
            <button
              key={opt.value ?? 'auto'}
              ref={(node) => {
                optionRefs.current[index] = node;
              }}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => handleSelect(opt.value)}
              onKeyDown={(e) => handleOptionKeyDown(e, index)}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                isSelected
                  ? 'bg-ink/6 font-semibold text-ink'
                  : 'font-normal text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <Icon
                  size={14}
                  aria-hidden="true"
                  className={isSelected ? 'shrink-0 text-ink' : 'shrink-0 text-ink-subtle'}
                />
                <span className="whitespace-nowrap">{opt.label}</span>
              </span>
              {isSelected && (
                <Check
                  size={13}
                  weight="bold"
                  aria-hidden="true"
                  className="shrink-0 text-ink"
                />
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
