'use client';

import { NotePencil } from '@phosphor-icons/react';

export interface FallbackBadgeProps {
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function FallbackBadge({
  label,
  size = 'sm',
  className = '',
}: FallbackBadgeProps) {
  const sizeClasses =
    size === 'md'
      ? 'px-2.5 py-0.5 text-[11px] gap-1'
      : 'px-2 py-0.5 text-[11px] gap-1';
  const iconSize = size === 'md' ? 12 : 11;

  return (
    <span
      title="Manual brief or fallback workspace — not live LLM output"
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-badge-fallback-border bg-badge-fallback-bg font-medium leading-tight text-badge-fallback-fg ${sizeClasses} ${className}`.trim()}
    >
      <NotePencil
        size={iconSize}
        weight="bold"
        aria-hidden="true"
        className="shrink-0"
      />
      <span>{label}</span>
    </span>
  );
}
