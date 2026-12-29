/**
 * BriefReady shared constants — pure TypeScript, zero React imports.
 */

// Input & LLM routing caps
export const MAX_BRIEF_CHARS = 15_000;
export const OVERFLOW_CHARS_DEFAULT = 8_000;

// Timeout & latency budget (ms) — server worst case <= 21s inside 24s client abort
export const SERVER_BUDGET_MS = 21_000;
export const PHASE_A_BUDGET_MS = 13_000;
export const PHASE_A_PRIMARY_MS = 9_000;
export const PHASE_B_BUDGET_MS = 7_000;
export const PHASE_B_MIN_REMAINING_MS = 3_000;
export const CLIENT_ABORT_MS = 24_000;

// Project classification
export const PROJECT_TYPES = ['website', 'mobile_app', 'ui_ux_design'] as const;
export type ProjectTypeConstant = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<ProjectTypeConstant, string> = {
  website: 'Website',
  mobile_app: 'Mobile App',
  ui_ux_design: 'UI/UX Design',
};

// Provenance / origin enum
export const ORIGINS = [
  'quote',
  'user_override',
  'ai_suggestion',
  'needs_review',
] as const;
export type OriginConstant = (typeof ORIGINS)[number];

// All UI status badge variants (provenance + system state badges)
export const BADGE_VARIANTS = [
  'quote',
  'user_override',
  'ai_suggestion',
  'needs_review',
  'demo_fallback',
  'scope_clash',
] as const;
export type BadgeVariant = (typeof BADGE_VARIANTS)[number];

export interface BadgeMetaEntry {
  readonly label: string;
  readonly description: string;
  readonly bgToken: string;
  readonly fgToken: string;
  readonly borderToken: string;
}

export const BADGE_META: Record<BadgeVariant, BadgeMetaEntry> = {
  quote: {
    label: 'Verified',
    description: 'Matched directly to an exact or normalized quote in the brief.',
    bgToken: 'badge-verified-bg',
    fgToken: 'badge-verified-fg',
    borderToken: 'badge-verified-border',
  },
  user_override: {
    label: 'Confirmed by user',
    description: 'Manually edited or confirmed by you during review.',
    bgToken: 'badge-override-bg',
    fgToken: 'badge-override-fg',
    borderToken: 'badge-override-border',
  },
  ai_suggestion: {
    label: 'AI Suggestion',
    description: 'Suggested by the assistant and awaiting your confirmation.',
    bgToken: 'badge-ai-bg',
    fgToken: 'badge-ai-fg',
    borderToken: 'badge-ai-border',
  },
  needs_review: {
    label: 'Unverified',
    description: 'Quote could not be verified in the source text; excluded from Readiness.',
    bgToken: 'badge-unverified-bg',
    fgToken: 'badge-unverified-fg',
    borderToken: 'badge-unverified-border',
  },
  demo_fallback: {
    label: 'Demo fallback',
    description: 'Cached sample output shown instead of a live LLM call.',
    bgToken: 'badge-fallback-bg',
    fgToken: 'badge-fallback-fg',
    borderToken: 'badge-fallback-border',
  },
  scope_clash: {
    label: 'Scope-Clash',
    description: 'Conflicting budget, timeline, or scope claims detected in the brief.',
    bgToken: 'badge-clash-bg',
    fgToken: 'badge-clash-fg',
    borderToken: 'badge-clash-border',
  },
};
