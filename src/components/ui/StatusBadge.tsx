'use client';

import {
  CheckCircle,
  Lightning,
  Sparkle,
  UserCheck,
  WarningCircle,
  type IconProps,
} from '@phosphor-icons/react';
import type { ComponentType } from 'react';
import { BADGE_META, type BadgeVariant } from '@/lib/constants';

export interface StatusBadgeProps {
  variant: BadgeVariant;
  size?: 'sm' | 'md';
  appearance?: 'pill' | 'inline';
  className?: string;
}

interface VariantVisualConfig {
  Icon: ComponentType<IconProps>;
  weight: NonNullable<IconProps['weight']>;
  colorClasses: string;
  inlineColorClass: string;
}

/**
 * Static class mapping ensures Tailwind v4 detects every semantic token utility
 * at build time. `needs_review` ("Unverified") strictly uses muted ochre tokens.
 */
const VARIANT_VISUALS: Record<BadgeVariant, VariantVisualConfig> = {
  quote: {
    Icon: CheckCircle,
    weight: 'fill',
    colorClasses:
      'bg-badge-verified-bg text-badge-verified-fg border-badge-verified-border',
    inlineColorClass: 'text-badge-verified-fg',
  },
  user_override: {
    Icon: UserCheck,
    weight: 'bold',
    colorClasses:
      'bg-badge-override-bg text-badge-override-fg border-badge-override-border',
    inlineColorClass: 'text-badge-override-fg',
  },
  ai_suggestion: {
    Icon: Sparkle,
    weight: 'duotone',
    colorClasses: 'bg-badge-ai-bg text-badge-ai-fg border-badge-ai-border',
    inlineColorClass: 'text-badge-ai-fg',
  },
  needs_review: {
    Icon: WarningCircle,
    weight: 'bold',
    colorClasses:
      'bg-badge-unverified-bg text-badge-unverified-fg border-badge-unverified-border',
    inlineColorClass: 'text-badge-unverified-fg',
  },
  scope_clash: {
    Icon: Lightning,
    weight: 'fill',
    colorClasses:
      'bg-badge-clash-bg text-badge-clash-fg border-badge-clash-border',
    inlineColorClass: 'text-badge-clash-fg',
  },
};

export function StatusBadge({
  variant,
  size = 'sm',
  appearance = 'pill',
  className = '',
}: StatusBadgeProps) {
  const meta = BADGE_META[variant];
  const { Icon, weight, colorClasses, inlineColorClass } =
    VARIANT_VISUALS[variant];

  if (appearance === 'inline') {
    return (
      <span
        title={meta.description}
        className={`inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium leading-none ${inlineColorClass} ${className}`.trim()}
      >
        <Icon size={11} weight={weight} aria-hidden="true" className="shrink-0" />
        <span className="text-trim">{meta.label}</span>
      </span>
    );
  }

  const sizeClasses =
    size === 'md'
      ? 'px-2.5 py-1 text-xs gap-1.5'
      : 'px-2 py-0.5 text-[11px] gap-1 leading-tight';
  const iconSize = size === 'md' ? 14 : 12;

  return (
    <span
      title={meta.description}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-medium ${sizeClasses} ${colorClasses} ${className}`.trim()}
    >
      <Icon size={iconSize} weight={weight} aria-hidden="true" className="shrink-0" />
      <span className="text-trim">{meta.label}</span>
    </span>
  );
}
