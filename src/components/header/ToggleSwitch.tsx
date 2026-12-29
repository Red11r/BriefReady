'use client';

import type { ReactNode } from 'react';

export interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  label: string;
  checkedIcon?: ReactNode;
  uncheckedIcon?: ReactNode;
  onChange: (next: boolean) => void;
}

export function ToggleSwitch({
  id,
  checked,
  disabled = false,
  label,
  checkedIcon,
  uncheckedIcon,
  onChange,
}: ToggleSwitchProps) {
  const hasIcons = Boolean(checkedIcon || uncheckedIcon);

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`toggle-switch relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40 ${
        checked
          ? 'border-accent bg-accent'
          : 'border-line-strong bg-surface-muted'
      }`}
    >
      <span
        style={{
          transform: `translateX(${checked ? 20 : 0}px)`,
        }}
        className={`toggle-thumb pointer-events-none flex h-5 w-5 items-center justify-center rounded-full shadow-xs ${
          checked ? 'bg-accent-fg text-accent' : 'bg-ink text-void'
        }`}
      >
        {hasIcons ? (
          <span
            aria-hidden="true"
            className="flex items-center justify-center transition-transform duration-180 ease-[var(--ease-out)]"
            style={{
              transform: checked ? 'rotate(0deg)' : 'rotate(-30deg)',
            }}
          >
            {checked ? checkedIcon : uncheckedIcon}
          </span>
        ) : null}
      </span>
    </button>
  );
}
