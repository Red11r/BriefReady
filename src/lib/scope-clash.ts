/**
 * Deterministic Scope-Clash rule engine — pure TypeScript, zero React imports,
 * zero network calls.
 *
 * Detects transparent budget/timeline/scope/platform contradictions while
 * preserving verbatim raw claims (never silently reconciles or overwrites).
 */
import type {
  BriefAnalysis,
  BriefField,
  ChecklistItem,
  ConflictClaim,
  ConflictItem,
  ConflictType,
  Span,
} from './contracts';

export const CLASH_RULE_COUNT = 4;

export interface ScopeClashInput {
  analyzedText: string;
  spans: readonly Span[];
  fields: readonly BriefField[];
  checklist: readonly ChecklistItem[];
  existingConflicts?: readonly ConflictItem[];
}

export interface ScopeClashResult {
  conflicts: ConflictItem[];
  clashRuleCount: number;
}

type CurrencyCode = 'INR' | 'USD';

export type BudgetBoundKind = 'fixed' | 'range' | 'lower_bound';

interface ParsedBudget {
  currency: CurrencyCode;
  value: number;
  raw: string;
  start: number;
  end: number;
}

export interface BudgetGroup {
  currency: CurrencyCode;
  bound: BudgetBoundKind;
  min: number;
  max: number | null;
  raw: string;
  start: number;
  end: number;
  items: ParsedBudget[];
}

interface TextMatch {
  raw: string;
  start: number;
  end: number;
}

const INR_LOW_BUDGET_THRESHOLD = 50_000;
const USD_LOW_BUDGET_THRESHOLD = 1_000;
const INTERNAL_BUDGET_RATIO_THRESHOLD = 2;

const HIGH_SCOPE_PATTERNS: readonly RegExp[] = [
  /\b(?:clone|swiggy|zomato|uber|airbnb|marketplace|multi[\s-]?vendor)\b/gi,
  /\b(?:live|real[\s-]?time)\s+(?:gps\s+)?tracking\b/gi,
  /\bfood\s+delivery\b/gi,
];

const TIGHT_TIMELINE_PATTERNS: readonly RegExp[] = [
  /\b(?:(?:by|before|due)\s+(?:this\s+|next\s+)?|(?:this|next)\s+|(?:deadline|launch|live)\s+(?:is\s+|on\s+|by\s+)?)(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
  /\b(?:agle|iss?|is)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|hafte)\b/gi,
  /\b(?:today|tonight|tomorrow|this\s+week|kal\s+tak|aaj\s+(?:hi|tak))\b/gi,
  /\b(?:24|48|72)\s*(?:hours?|hrs?|h)\b/gi,
  /\b(?:1\s*(?:-|–|—|to)\s*[23]|[123])\s*(?:days?|din)\b/gi,
  /\b(?:couple|few)\s+of\s+days\b/gi,
  /\b(?:within\s+a\s+week|in\s+a\s+week|1\s*week|one\s+week|ek\s+hafta)\b/gi,
];

const PLATFORM_DEMAND_PATTERNS: readonly RegExp[] = [
  /\bmobile\s+apps?\b/gi,
  /\bnative\s+apps?\b/gi,
  /\bios\b/gi,
  /\bandroid\b/gi,
  /\bbackend\b/gi,
];

const CONSTRAINT_LIMIT_PATTERNS: readonly RegExp[] = [
  /\bno\s+coding\b/gi,
  /\bno\s+backend\b/gi,
  /\bstatic\s+(?:website|html|site)\s+only\b/gi,
  /\bfigma\s+only\b/gi,
  /\bonly\s+figma\b/gi,
  /\bdesigns?\s+only\b/gi,
  /\bno\s+development\b/gi,
  /\bprototype\s+only\b/gi,
];

const CURRENCY_AMOUNT_PATTERN =
  /(?:(₹|\$|\b(?:Rs\.?|INR|USD))\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|hazaars?|hazars?|k|L)?|(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|hazaars?|hazars?|k|L)?\s*(?:\+(?!\s*\d)\s*|\s+)(₹|\$|\b(?:Rs\.?|INR|USD))(?!\s*\d))(?![a-zA-Z0-9])/gi;

const BARE_AMOUNT_PATTERN =
  /(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|hazaars?|hazars?|k|L)?(?![a-zA-Z0-9])/gi;

const INLINE_LOWER_BOUND_PATTERN =
  /\+\s*(?:₹|\$|(?:rs\.?|inr|usd)\b)/i;

const INSTALLMENT_PREFIX_PATTERN =
  /\b(?:deposit|advance|milestone|down\s+payment|installment|booking)\s+(?:of\s+|is\s+|amount\s+)?$/i;
const INSTALLMENT_SUFFIX_PATTERN =
  /^\s*(?:deposit|advance|milestone|down\s+payment|installment|booking)\b/i;
const INSTALLMENT_KEYWORD_PATTERN =
  /\b(?:deposit|advance|milestone|down\s+payment|installment|booking|kick[\s-]?off)\b/i;

/**
 * Returns true when a budget snippet clearly refers to a deposit, advance,
 * or milestone installment rather than the total project budget.
 */
export function isInstallmentBudgetText(text: string): boolean {
  return INSTALLMENT_KEYWORD_PATTERN.test(text);
}

const LOWER_BOUND_SUFFIX_PATTERN =
  /^\s*(?:\+(?!\s*(?:₹|\$|\d|(?:rs\.?|inr|usd)\b))|(?:or\s+more|and\s+(?:above|up|higher)|onwards?|plus)\b)/i;
const LOWER_BOUND_PREFIX_PATTERN =
  /(?:>=?|≥|\b(?:above|over|more\s+than|at\s+least|min(?:imum)?(?:\s+of)?|starting\s+(?:at|from)?|greater\s+than|higher\s+than|from))\s*$/i;
const NEGATED_LOWER_BOUND_PREFIX_PATTERN =
  /\b(?:no|not|never)\s+(?:more|above|over|higher|greater)(?:\s+than)?\s*$/i;

const NEGATION_GAP_WORDS =
  '(?:a|an|the|launching|going|live|due|shipping|delivering|building|adding|including|needing|targeting|planning|swiggy|zomato|uber|airbnb|food|gps|mobile|native)';
const NEGATION_PREFIX_PATTERN = new RegExp(
  `(?:^|[\\s,;(])(?:no(?:\\s+need\\s+for)?|not|without|skip|exclude|excluding|never)(?:\\s+${NEGATION_GAP_WORDS}){0,2}\\s+$`,
  'i',
);

function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/[^\p{L}\p{N}₹$]+/gu, ' ')
    .trim();
}

function isNegated(text: string, matchStart: number): boolean {
  const prefix = text.slice(Math.max(0, matchStart - 28), matchStart);
  return NEGATION_PREFIX_PATTERN.test(prefix);
}

function findMatchingSpanId(claim: string, spans: readonly Span[]): string | null {
  const normClaim = normalizeForCompare(claim);
  if (!normClaim) return null;

  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const span of spans) {
    if (span.verificationStatus === 'unverified') continue;
    const normQuote = normalizeForCompare(span.quote);
    if (!normQuote) continue;

    if (normQuote === normClaim) {
      return span.id;
    }

    if (normQuote.includes(normClaim) || normClaim.includes(normQuote)) {
      const distance = Math.abs(normQuote.length - normClaim.length);
      if (distance < bestScore) {
        bestScore = distance;
        bestId = span.id;
      }
    }
  }

  return bestId;
}

function makeClaim(claim: string, spans: readonly Span[]): ConflictClaim {
  return {
    claim: claim.trim(),
    spanId: findMatchingSpanId(claim, spans),
  };
}

function buildSearchCorpus(input: ScopeClashInput): string {
  if (input.analyzedText.trim().length > 0) {
    return input.analyzedText;
  }
  const parts: string[] = [];
  for (const f of input.fields) {
    if (f.value) parts.push(f.value);
  }
  for (const c of input.checklist) {
    parts.push(c.label);
  }
  return parts.join('\n');
}

function findFirstMatch(
  text: string,
  patterns: readonly RegExp[],
  skipNegated = false,
): TextMatch | null {
  let earliest: TextMatch | null = null;
  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (skipNegated && isNegated(text, m.index)) {
        continue;
      }
      if (!earliest || m.index < earliest.start) {
        earliest = {
          raw: m[0].trim(),
          start: m.index,
          end: m.index + m[0].length,
        };
      }
      break;
    }
  }
  return earliest;
}

function hasNonNegatedMatch(text: string, pattern: RegExp): boolean {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (!isNegated(text, m.index)) {
      return true;
    }
  }
  return false;
}

function isInstallmentBudget(text: string, budget: ParsedBudget): boolean {
  const prefix = text.slice(Math.max(0, budget.start - 24), budget.start);
  const suffix = text.slice(budget.end, Math.min(text.length, budget.end + 24));
  return INSTALLMENT_PREFIX_PATTERN.test(prefix) || INSTALLMENT_SUFFIX_PATTERN.test(suffix);
}

function findHighScopeClaim(text: string): TextMatch | null {
  const direct = findFirstMatch(text, HIGH_SCOPE_PATTERNS, true);
  if (direct) return direct;

  // Composite high-scope check: admin panel + (payment OR both iOS & Android)
  const adminMatch = findFirstMatch(text, [/\badmin\s+panel\b/gi], true);
  if (adminMatch) {
    const hasPayment = hasNonNegatedMatch(
      text,
      /\b(?:payments?|razorpay|stripe|checkout)\b/gi,
    );
    const hasBothMobile =
      hasNonNegatedMatch(text, /\bios\b/gi) &&
      hasNonNegatedMatch(text, /\bandroid\b/gi);
    if (hasPayment || hasBothMobile) {
      return adminMatch;
    }
  }

  return null;
}

function parseMultiplier(unit: string | undefined): number {
  if (!unit) return 1;
  const lower = unit.toLowerCase();
  if (lower === 'k' || lower.startsWith('hazaar') || lower.startsWith('hazar')) return 1_000;
  if (lower === 'l' || lower.startsWith('lakh') || lower.startsWith('lac')) return 100_000;
  if (lower === 'cr' || lower.startsWith('crore')) return 10_000_000;
  return 1;
}

function extractBudgets(
  text: string,
  options?: { allowBare?: boolean },
): ParsedBudget[] {
  const results: ParsedBudget[] = [];
  const regex = new RegExp(CURRENCY_AMOUNT_PATTERN.source, CURRENCY_AMOUNT_PATTERN.flags);
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    const symbol = m[1] ?? m[6];
    const numStr = (m[2] ?? m[4]).replace(/,/g, '');
    const unit = m[3] ?? m[5];
    const base = Number.parseFloat(numStr);
    if (!Number.isFinite(base) || base <= 0) continue;

    const currency: CurrencyCode =
      symbol.startsWith('$') || symbol.toUpperCase().startsWith('USD') ? 'USD' : 'INR';
    const value = base * parseMultiplier(unit);
    const raw = m[0].trim();

    results.push({
      currency,
      value,
      raw,
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  if (results.length > 0 || !options?.allowBare) {
    return results;
  }

  const bareRegex = new RegExp(BARE_AMOUNT_PATTERN.source, BARE_AMOUNT_PATTERN.flags);
  while ((m = bareRegex.exec(text)) !== null) {
    const numStr = m[1].replace(/,/g, '');
    const unit = m[2];
    const base = Number.parseFloat(numStr);
    if (!Number.isFinite(base) || base <= 0) continue;

    results.push({
      currency: 'INR',
      value: base * parseMultiplier(unit),
      raw: m[0].trim(),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  return results;
}

function isRangePair(text: string, first: ParsedBudget, second: ParsedBudget): boolean {
  if (first.currency !== second.currency) return false;
  const between = text.slice(first.end, second.start);
  if (/^\s*(?:-|–|—|~|to|up\s*to|upto)\s*$/i.test(between)) {
    return true;
  }
  if (/^\s*and\s*$/i.test(between)) {
    const before = text.slice(Math.max(0, first.start - 20), first.start);
    if (/\bbetween\s+$/i.test(before)) {
      return true;
    }
  }
  return false;
}

function parseBudgetGroups(
  text: string,
  options?: { allowBare?: boolean },
): BudgetGroup[] {
  const budgets = extractBudgets(text, options);
  const rawGroups: ParsedBudget[][] = [];
  for (const b of budgets) {
    const prevGroup = rawGroups[rawGroups.length - 1];
    if (prevGroup && isRangePair(text, prevGroup[prevGroup.length - 1], b)) {
      prevGroup.push(b);
    } else {
      rawGroups.push([b]);
    }
  }

  return rawGroups.map((items) => {
    const first = items[0];
    const last = items[items.length - 1];
    if (items.length > 1) {
      const values = items.map((item) => item.value);
      return {
        currency: first.currency,
        bound: 'range' as const,
        min: Math.min(...values),
        max: Math.max(...values),
        raw: text.slice(first.start, last.end).trim(),
        start: first.start,
        end: last.end,
        items,
      };
    }

    const prefix = text.slice(Math.max(0, first.start - 32), first.start);
    const suffix = text.slice(first.end, Math.min(text.length, first.end + 24));
    const hasInlinePlus = INLINE_LOWER_BOUND_PATTERN.test(first.raw);
    const suffixMatch = LOWER_BOUND_SUFFIX_PATTERN.exec(suffix);
    const prefixMatch =
      !NEGATED_LOWER_BOUND_PREFIX_PATTERN.test(prefix)
        ? LOWER_BOUND_PREFIX_PATTERN.exec(prefix)
        : null;

    if (hasInlinePlus || suffixMatch || prefixMatch) {
      const start = prefixMatch
        ? Math.max(0, first.start - prefixMatch[0].length)
        : first.start;
      const end = suffixMatch ? first.end + suffixMatch[0].length : first.end;
      return {
        currency: first.currency,
        bound: 'lower_bound' as const,
        min: first.value,
        max: null,
        raw: text.slice(start, end).trim(),
        start,
        end,
        items,
      };
    }

    return {
      currency: first.currency,
      bound: 'fixed' as const,
      min: first.value,
      max: first.value,
      raw: first.raw,
      start: first.start,
      end: first.end,
      items,
    };
  });
}

/**
 * Returns true when a budget field expresses an open-ended lower bound
 * (e.g. "₹15,000+", "₹ 15,000+", "15,000+ INR", "15000+", "above ₹15,000")
 * with no upper ceiling.
 */
export function hasOpenEndedBudget(value: string | null | undefined): boolean {
  if (!value || value.trim().length === 0) return false;
  const groups = parseBudgetGroups(value, { allowBare: true }).filter(
    (g) => !g.items.some((b) => isInstallmentBudget(value, b)),
  );
  if (groups.length === 0) return false;
  return (
    groups.some((g) => g.bound === 'lower_bound') &&
    !groups.some((g) => g.bound === 'fixed' || g.bound === 'range')
  );
}

function isLowBudget(budget: ParsedBudget): boolean {
  const threshold =
    budget.currency === 'INR' ? INR_LOW_BUDGET_THRESHOLD : USD_LOW_BUDGET_THRESHOLD;
  return budget.value < threshold;
}

function isBudgetGroupContradicting(
  a: BudgetGroup,
  b: BudgetGroup,
): boolean {
  if (a.currency !== b.currency) return false;
  if (a.bound === 'lower_bound' && b.bound === 'lower_bound') {
    return false;
  }
  if (a.bound === 'lower_bound' && b.max !== null) {
    return b.max < a.min;
  }
  if (b.bound === 'lower_bound' && a.max !== null) {
    return a.max < b.min;
  }
  const aVal = a.items[a.items.length - 1].value;
  const bVal = b.items[0].value;
  const min = Math.min(aVal, bVal);
  const max = Math.max(aVal, bVal);
  return min > 0 && max / min >= INTERNAL_BUDGET_RATIO_THRESHOLD;
}

function hasCompatibleBudgetSignature(a: string, b: string): boolean {
  const groupsA = parseBudgetGroups(a);
  const groupsB = parseBudgetGroups(b);
  if (groupsA.length === 0 && groupsB.length === 0) return true;
  if (groupsA.length !== groupsB.length || groupsA.length === 0) return false;
  return groupsA.every((ga, idx) => {
    const gb = groupsB[idx];
    return (
      ga.currency === gb.currency &&
      ga.bound === gb.bound &&
      ga.min === gb.min &&
      ga.max === gb.max
    );
  });
}

function claimsOverlap(a: string, b: string): boolean {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  // For currency claims, require matching parsed amounts and bound kinds so
  // "₹15,000 fixed" never falsely matches "₹10,000 fixed" or "₹15,000+".
  const hasBudgetA = parseBudgetGroups(a).length > 0;
  const hasBudgetB = parseBudgetGroups(b).length > 0;
  if (hasBudgetA && hasBudgetB) {
    return hasCompatibleBudgetSignature(a, b);
  }

  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 4 && longer.includes(shorter)) {
    return true;
  }

  // Fallback token overlap for slightly differently sliced quotes (e.g., "by Friday" vs "live in production by this Friday")
  const tokensA = new Set(na.split(' ').filter((t) => t.length >= 3));
  const tokensB = new Set(nb.split(' ').filter((t) => t.length >= 3));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++;
  }
  const minSize = Math.min(tokensA.size, tokensB.size);
  return shared >= 1 && shared / minSize >= 0.5;
}

/**
 * Claim-based equivalence check for conflict deduplication and identity preservation.
 * Requires matching conflict type and overlapping claims (all claims for Rule 4
 * internal budget contradictions or when `requireAllClaims` is true).
 */
export function conflictsMatch(
  existing: ConflictItem,
  candidate: ConflictItem,
  options?: { requireAllClaims?: boolean },
): boolean {
  if (existing.type !== candidate.type) return false;
  if (candidate.rawClaims.length === 0 || existing.rawClaims.length === 0) {
    return false;
  }
  let overlappingClaims = 0;
  for (const cClaim of candidate.rawClaims) {
    if (existing.rawClaims.some((eClaim) => claimsOverlap(cClaim.claim, eClaim.claim))) {
      overlappingClaims++;
    }
  }
  const requireAll =
    options?.requireAllClaims ||
    candidate.id.startsWith('rule-cf-budget-internal') ||
    existing.id.startsWith('rule-cf-budget-internal') ||
    (candidate.rawClaims.length >= 2 && existing.rawClaims.length >= 2);
  return requireAll
    ? overlappingClaims >= candidate.rawClaims.length
    : overlappingClaims > 0;
}

/**
 * Conservative direct-match check for checklist exclusion vs a conflict claim.
 * Avoids dropping a multi-feature conflict just because one excluded sub-feature
 * appears inside a long quoted sentence bundling several other deliverables.
 */
function claimDirectlyMatchesLabel(claim: string, label: string): boolean {
  const nc = normalizeForCompare(claim);
  const nl = normalizeForCompare(label);
  if (!nc || !nl) return false;
  if (nc === nl) return true;

  const shorter = Math.min(nc.length, nl.length);
  const longer = Math.max(nc.length, nl.length);
  if ((nc.includes(nl) || nl.includes(nc)) && shorter / longer >= 0.6) {
    return true;
  }

  const claimTokens = new Set(nc.split(' ').filter((t) => t.length >= 3));
  const labelTokens = new Set(nl.split(' ').filter((t) => t.length >= 3));
  if (claimTokens.size === 0 || labelTokens.size === 0) return false;
  let shared = 0;
  for (const t of claimTokens) {
    if (labelTokens.has(t)) shared++;
  }
  return shared / claimTokens.size >= 0.6 && shared / labelTokens.size >= 0.5;
}

function isDuplicateConflict(
  candidate: ConflictItem,
  existing: readonly ConflictItem[],
): boolean {
  return existing.some((item) => conflictsMatch(item, candidate));
}

function nextUniqueConflictId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    usedIds.add(baseId);
    return baseId;
  }
  let counter = 2;
  while (usedIds.has(`${baseId}-${counter}`)) {
    counter++;
  }
  const id = `${baseId}-${counter}`;
  usedIds.add(id);
  return id;
}

function addIfUnique(
  candidate: ConflictItem,
  out: ConflictItem[],
  usedIds: Set<string>,
): void {
  if (isDuplicateConflict(candidate, out)) return;
  out.push({
    ...candidate,
    id: nextUniqueConflictId(candidate.id, usedIds),
  });
}

function makeConflict(
  id: string,
  type: ConflictType,
  title: string,
  summary: string,
  rawClaims: ConflictClaim[],
  severity: ConflictItem['severity'],
): ConflictItem {
  return { id, type, title, summary, rawClaims, severity };
}

/**
 * Evaluate deterministic Scope-Clash rules against the analyzed text and
 * extracted context. Always preserves verbatim raw claims and deduplicates
 * against `existingConflicts`.
 */
export function detectScopeClashes(input: ScopeClashInput): ScopeClashResult {
  const existing = input.existingConflicts ?? [];
  const conflicts: ConflictItem[] = [...existing];
  const usedIds = new Set<string>(existing.map((c) => c.id));

  const corpus = buildSearchCorpus(input);
  const budgetGroups = parseBudgetGroups(corpus);
  const highScope = findHighScopeClaim(corpus);

  // Rule 1: Low fixed/capped budget vs high-complexity scope.
  // Open-ended lower bounds (e.g. "₹15,000+") are NOT treated as fixed low budgets.
  if (highScope) {
    const lowGroup = budgetGroups.find(
      (group) =>
        group.bound !== 'lower_bound' &&
        group.items.every(isLowBudget) &&
        !group.items.some((b) => isInstallmentBudget(corpus, b)),
    );
    if (lowGroup) {
      const budgetClaimText = lowGroup.raw;
      addIfUnique(
        makeConflict(
          'rule-cf-budget-scope',
          'budget_vs_scope',
          'Budget vs. Scope Clash',
          `Budget (${budgetClaimText}) is too low for high-complexity scope (${highScope.raw}). Confirm whether to narrow scope or adjust budget.`,
          [
            makeClaim(highScope.raw, input.spans),
            makeClaim(budgetClaimText, input.spans),
          ],
          'blocker',
        ),
        conflicts,
        usedIds,
      );
    }
  }

  // Rule 2: Tight timeline vs high-complexity scope
  if (highScope) {
    const tightTimeline = findFirstMatch(corpus, TIGHT_TIMELINE_PATTERNS, true);
    if (tightTimeline) {
      addIfUnique(
        makeConflict(
          'rule-cf-timeline-scope',
          'timeline_vs_scope',
          'Timeline vs. Scope Clash',
          `Requested timeline (${tightTimeline.raw}) conflicts with high-complexity scope (${highScope.raw}). Confirm MVP demo vs phased launch.`,
          [
            makeClaim(highScope.raw, input.spans),
            makeClaim(tightTimeline.raw, input.spans),
          ],
          'blocker',
        ),
        conflicts,
        usedIds,
      );
    }
  }

  // Rule 3: Platform vs constraint contradiction
  const platformMatch = findFirstMatch(corpus, PLATFORM_DEMAND_PATTERNS, true);
  const constraintMatch = findFirstMatch(corpus, CONSTRAINT_LIMIT_PATTERNS, false);
  if (platformMatch && constraintMatch) {
    addIfUnique(
      makeConflict(
        'rule-cf-platform-constraint',
        'platform_vs_constraint',
        'Platform vs. Constraint Clash',
        `Brief requests "${platformMatch.raw}" while stating "${constraintMatch.raw}". Clarify whether this is a clickable design/static prototype or a live build.`,
        [
          makeClaim(platformMatch.raw, input.spans),
          makeClaim(constraintMatch.raw, input.spans),
        ],
        'blocker',
      ),
      conflicts,
      usedIds,
    );
  }

  // Rule 4: Internal budget contradiction (non-range same-currency budgets differing by >= 2x,
  // or a fixed/capped budget strictly below a stated lower bound; capped at 3 pairs)
  const MAX_INTERNAL_BUDGET_CLASHES = 3;
  let internalBudgetClashes = 0;
  for (
    let i = 0;
    i < budgetGroups.length && internalBudgetClashes < MAX_INTERNAL_BUDGET_CLASHES;
    i++
  ) {
    if (budgetGroups[i].items.some((b) => isInstallmentBudget(corpus, b))) continue;
    for (
      let j = i + 1;
      j < budgetGroups.length && internalBudgetClashes < MAX_INTERNAL_BUDGET_CLASHES;
      j++
    ) {
      if (budgetGroups[j].items.some((b) => isInstallmentBudget(corpus, b))) continue;
      if (isBudgetGroupContradicting(budgetGroups[i], budgetGroups[j])) {
        const a = budgetGroups[i];
        const b = budgetGroups[j];
        const prevLen = conflicts.length;
        addIfUnique(
          makeConflict(
            'rule-cf-budget-internal',
            'budget_vs_scope',
            'Conflicting Budget Figures',
            `Brief mentions two incompatible ${a.currency} budget amounts (${a.raw} and ${b.raw}). Confirm which figure is active before quoting.`,
            [makeClaim(a.raw, input.spans), makeClaim(b.raw, input.spans)],
            'blocker',
          ),
          conflicts,
          usedIds,
        );
        if (conflicts.length > prevLen) {
          internalBudgetClashes += 1;
        }
      }
    }
  }

  return {
    conflicts,
    clashRuleCount: CLASH_RULE_COUNT,
  };
}

export interface RecheckClashesOptions {
  dismissedGapIds?: readonly string[];
  settledGapIds?: readonly string[];
}

function collectSettledGapIds(a: BriefAnalysis): string[] {
  const ids: string[] = [];
  for (const q of a.questions) {
    if (q.dismissed || q.responseStatus === 'needs_confirmation') continue;
    const isResolved =
      q.responseStatus === 'answered_option'
        ? q.selectedOptionId !== null &&
          q.options.some((opt) => opt.id === q.selectedOptionId)
        : q.responseStatus === 'answered_custom'
          ? Boolean(q.clientResponse?.trim() || q.resolvedValue?.trim())
          : q.selectedOptionId !== null;
    if (!isResolved) continue;
    ids.push(...(q.settledGapIds ?? q.linkedGapIds));
  }
  return ids;
}

/** Re-evaluate current commitments only. Historical messages may contain superseded amounts. */
export function recheckClashes(
  a: BriefAnalysis,
  changed: ReadonlySet<string>,
  options?: RecheckClashesOptions,
) {
  const fields = a.fields.filter(
    (f) => (f.origin === 'user_override' || f.origin === 'quote') && f.value,
  );
  const checklist = a.checklist.filter(
    (c) => c.status === 'confirmed' && !c.excluded,
  );
  const scopeChanged =
    changed.has('goal') || changed.has('deliverables') || changed.has('checklist');
  const coreScopeChanged = changed.has('goal') || changed.has('deliverables');
  const excludedChecklist = a.checklist.filter((item) => item.excluded);
  const referencesExcludedChecklist = (c: ConflictItem) =>
    excludedChecklist.some((item) =>
      c.rawClaims.some((rc) => claimDirectlyMatchesLabel(rc.claim, item.label)),
    );

  const keptConflicts: ConflictItem[] = [];
  const droppedConflicts: ConflictItem[] = [];
  for (const c of a.conflicts) {
    const isRuleConflict = c.id.startsWith('rule-cf-');
    let keep = true;
    switch (c.type) {
      case 'budget_vs_scope': {
        const isInternal = c.id.startsWith('rule-cf-budget-internal');
        if (changed.has('budget')) {
          keep = false;
        } else if (isInternal) {
          keep = true;
        } else if (isRuleConflict) {
          keep = !scopeChanged;
        } else {
          // Keep AI-detected conflicts on unrelated checklist additions/edits;
          // only re-evaluate if goal/deliverables changed or a cited item was excluded.
          keep = !coreScopeChanged && !referencesExcludedChecklist(c);
        }
        break;
      }
      case 'timeline_vs_scope':
        if (changed.has('timeline')) {
          keep = false;
        } else if (isRuleConflict) {
          keep = !scopeChanged;
        } else {
          keep = !coreScopeChanged && !referencesExcludedChecklist(c);
        }
        break;
      case 'platform_vs_constraint':
        keep = !changed.has('platform') && !changed.has('constraints');
        break;
      default:
        keep = true;
    }
    if (keep) {
      keptConflicts.push(c);
    } else {
      droppedConflicts.push(c);
    }
  }

  const detected = detectScopeClashes({
    analyzedText: '',
    fields,
    checklist,
    spans: a.spans,
    existingConflicts: keptConflicts,
  }).conflicts;

  if (droppedConflicts.length === 0 && detected.length === keptConflicts.length) {
    return detected;
  }

  const suppressedIds = new Set<string>([
    ...(options?.dismissedGapIds ?? []),
    ...(options?.settledGapIds ?? collectSettledGapIds(a)),
  ]);
  const keptIds = new Set(keptConflicts.map((c) => c.id));
  const usedIds = new Set<string>([...keptIds, ...suppressedIds]);

  return detected.map((cf) => {
    if (keptIds.has(cf.id)) return cf;

    // Preserve the prior conflict ID when the re-detected issue matches the
    // exact same claims (e.g., currency confirmation "₹15,000" -> "₹15,000 (INR)"
    // or an unrelated scope tweak).
    const matchingPrior = droppedConflicts.find((prior) =>
      conflictsMatch(prior, cf, { requireAllClaims: true }),
    );
    if (matchingPrior) {
      keptIds.add(matchingPrior.id);
      return { ...cf, id: matchingPrior.id };
    }

    // Genuinely new or reopened conflict (e.g., "₹15,000+" -> "₹15,000 fixed",
    // or "₹15,000 fixed" -> "₹10,000 fixed"): never reuse a settled/dismissed ID.
    if (suppressedIds.has(cf.id)) {
      const freshId = nextUniqueConflictId(cf.id, usedIds);
      keptIds.add(freshId);
      return { ...cf, id: freshId };
    }

    usedIds.add(cf.id);
    keptIds.add(cf.id);
    return cf;
  });
}
