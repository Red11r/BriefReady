/**
 * BriefReady shared constants — pure TypeScript, zero React imports.
 */

// Input & LLM routing caps
export const MAX_BRIEF_CHARS = 15_000;
export const MAX_PII_COUNT = Math.floor(MAX_BRIEF_CHARS / 5);
export const MAX_PII_PLACEHOLDER_EXPANSION = 10;
export const MAX_MASKED_BRIEF_CHARS =
  MAX_BRIEF_CHARS + MAX_PII_COUNT * MAX_PII_PLACEHOLDER_EXPANSION;

/** Non-global pattern matching masked PII placeholder tokens (`[EMAIL_1]`, etc.). */
export const PII_PLACEHOLDER_PATTERN = /\[(?:EMAIL|PHONE|URL|NAME)_\d+\]/;

/** Count masked PII placeholder tokens in `text`. */
export function countPiiPlaceholders(text: string): number {
  const re = new RegExp(PII_PLACEHOLDER_PATTERN.source, 'g');
  return text.match(re)?.length ?? 0;
}

// Timeout & latency budget (ms) — server worst case <= 30s inside 34s client abort (Vercel maxDuration = 60s)
export const SERVER_BUDGET_MS = 30_000;
export const PHASE_A_BUDGET_MS = 22_000;
export const PHASE_A_PRIMARY_MS = 10_000;
export const PHASE_A_SARVAM_FALLBACK_MS = 5_000;
export const UPDATE_EXTRACTION_BUDGET_MS = 18_000;
export const PRISM_TIMEOUT_MS = 1_500;
export const PHASE_B_BUDGET_MS = 8_000;
export const PHASE_B_PRIMARY_MS = 4_000;
export const PHASE_B_MIN_REMAINING_MS = 3_000;
export const CLIENT_ABORT_MS = 34_000;

// Project classification
export const PROJECT_TYPES = ['website', 'mobile_app', 'ui_ux_design'] as const;
type ProjectTypeConstant = (typeof PROJECT_TYPES)[number];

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

// All UI status badge variants (provenance + system state badges)
const BADGE_VARIANTS = [
  'quote',
  'user_override',
  'ai_suggestion',
  'needs_review',
  'scope_clash',
] as const;
export type BadgeVariant = (typeof BADGE_VARIANTS)[number];

export interface BadgeMetaEntry {
  readonly label: string;
  readonly description: string;
}

export const BADGE_META: Record<BadgeVariant, BadgeMetaEntry> = {
  quote: {
    label: 'Verified',
    description: 'Matched directly to an exact or normalized quote in the brief.',
  },
  user_override: {
    label: 'Confirmed by user',
    description: 'Manually edited or confirmed by you during review.',
  },
  ai_suggestion: {
    label: 'AI Suggestion',
    description: 'Suggested by the assistant and awaiting your confirmation.',
  },
  needs_review: {
    label: 'Unverified',
    description: 'Quote could not be verified in the source text; excluded from Readiness.',
  },
  scope_clash: {
    label: 'Scope-Clash',
    description: 'Conflicting budget, timeline, or scope claims detected in the brief.',
  },
};
