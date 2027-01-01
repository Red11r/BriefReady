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
export const PHASE_B_BUDGET_MS = 18_000;
export const PHASE_B_PRIMARY_MS = 9_000;
export const PHASE_B_FALLBACK_MS = 6_000;
export const PHASE_B_PRISM_RECHECK_RESERVE_MS = 8_000;
export const PHASE_B_MIN_REMAINING_MS = 3_000;
export const PHASE_B_CANDIDATE_OVERHEAD_MS = 250;
export const CLIENT_ABORT_MS = 34_000;

// Project classification
export const PROJECT_TYPES = ['website', 'mobile_app', 'ui_ux_design'] as const;
type ProjectTypeConstant = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<ProjectTypeConstant, string> = {
  website: 'Website',
  mobile_app: 'Mobile App',
  ui_ux_design: 'UI/UX Design',
};

// Core brief field keys & labels
export const FIELD_KEYS = [
  'goal',
  'audience',
  'platform',
  'deliverables',
  'budget',
  'timeline',
  'tech_stack',
  'constraints',
] as const;
type FieldKeyConstant = (typeof FIELD_KEYS)[number];

export const FIELD_LABELS: Record<FieldKeyConstant, string> = {
  goal: 'Goal',
  audience: 'Audience',
  platform: 'Platform',
  deliverables: 'Deliverables',
  budget: 'Budget',
  timeline: 'Timeline',
  tech_stack: 'Tech stack',
  constraints: 'Constraints',
};

const FIELD_KEY_SET = new Set<string>(FIELD_KEYS);

export function isFieldKey(value: string): value is FieldKeyConstant {
  return FIELD_KEY_SET.has(value);
}

export const CORE_FIELD_ORDER: ReadonlyArray<{
  key: FieldKeyConstant;
  label: string;
}> = FIELD_KEYS.map((key) => ({ key, label: FIELD_LABELS[key] }));

// Default clarifying question tags by kind
export const QUESTION_KIND_TAGS: Record<
  'missing' | 'ambiguous' | 'clash' | 'currency' | 'followup',
  string
> = {
  missing: 'Missing',
  ambiguous: 'Ambiguous',
  clash: 'Scope-Clash',
  currency: 'Currency',
  followup: 'Follow-up',
};

/** Normalize text for case- and whitespace-insensitive comparison. */
export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Return a unique ID by appending `-2`, `-3`, ... if `rawId` is already in `used`. */
export function makeUniqueId(rawId: string, used: Set<string>): string {
  const base = rawId.trim() || 'item';
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix++;
  }
  const unique = `${base}-${suffix}`;
  used.add(unique);
  return unique;
}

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
