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

interface ParsedBudget {
  currency: CurrencyCode;
  value: number;
  raw: string;
  start: number;
  end: number;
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
  /(₹|\$|\b(?:Rs\.?|INR|USD)\s*)(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|hazaars?|hazars?|k|L)?(?![a-zA-Z0-9])/gi;

const INSTALLMENT_PREFIX_PATTERN =
  /\b(?:deposit|advance|milestone|down\s+payment|installment|booking)\s+(?:of\s+|is\s+|amount\s+)?$/i;
const INSTALLMENT_SUFFIX_PATTERN =
  /^\s*(?:deposit|advance|milestone|down\s+payment|installment|booking)\b/i;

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

function extractBudgets(text: string): ParsedBudget[] {
  const results: ParsedBudget[] = [];
  const regex = new RegExp(CURRENCY_AMOUNT_PATTERN.source, CURRENCY_AMOUNT_PATTERN.flags);
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    const symbol = m[1];
    const numStr = m[2].replace(/,/g, '');
    const unit = m[3];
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

function isLowBudget(budget: ParsedBudget): boolean {
  const threshold =
    budget.currency === 'INR' ? INR_LOW_BUDGET_THRESHOLD : USD_LOW_BUDGET_THRESHOLD;
  return budget.value < threshold;
}

function claimsOverlap(a: string, b: string): boolean {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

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

function isDuplicateConflict(
  candidate: ConflictItem,
  existing: readonly ConflictItem[],
): boolean {
  const isInternalBudgetCandidate = candidate.id.startsWith('rule-cf-budget-internal');
  for (const item of existing) {
    if (item.type !== candidate.type) continue;
    let overlappingClaims = 0;
    for (const cClaim of candidate.rawClaims) {
      if (item.rawClaims.some((eClaim) => claimsOverlap(cClaim.claim, eClaim.claim))) {
        overlappingClaims++;
      }
    }
    // For Rule 4 internal budget contradictions, only deduplicate when the
    // existing conflict already references BOTH conflicting amounts.
    if (isInternalBudgetCandidate) {
      if (overlappingClaims >= candidate.rawClaims.length) {
        return true;
      }
      continue;
    }
    if (overlappingClaims > 0) {
      return true;
    }
  }
  return false;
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
  const budgets = extractBudgets(corpus);
  const highScope = findHighScopeClaim(corpus);

  // Build effective budget ranges so a range like "₹25k–₹80k" uses its upper bound for Rule 1.
  const rangeGroups: ParsedBudget[][] = [];
  for (const b of budgets) {
    const prevGroup = rangeGroups[rangeGroups.length - 1];
    if (prevGroup && isRangePair(corpus, prevGroup[prevGroup.length - 1], b)) {
      prevGroup.push(b);
    } else {
      rangeGroups.push([b]);
    }
  }

  // Rule 1: Low budget vs high-complexity scope
  if (highScope) {
    const lowGroup = rangeGroups.find(
      (group) =>
        group.every(isLowBudget) &&
        !group.some((b) => isInstallmentBudget(corpus, b)),
    );
    if (lowGroup) {
      const first = lowGroup[0];
      const last = lowGroup[lowGroup.length - 1];
      const budgetClaimText =
        lowGroup.length > 1 ? corpus.slice(first.start, last.end).trim() : first.raw;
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

  // Rule 4: Internal budget contradiction (non-range same-currency budgets differing by >= 2x; capped at 3 pairs)
  const MAX_INTERNAL_BUDGET_CLASHES = 3;
  let internalBudgetClashes = 0;
  for (
    let i = 0;
    i < rangeGroups.length && internalBudgetClashes < MAX_INTERNAL_BUDGET_CLASHES;
    i++
  ) {
    if (rangeGroups[i].some((b) => isInstallmentBudget(corpus, b))) continue;
    for (
      let j = i + 1;
      j < rangeGroups.length && internalBudgetClashes < MAX_INTERNAL_BUDGET_CLASHES;
      j++
    ) {
      if (rangeGroups[j].some((b) => isInstallmentBudget(corpus, b))) continue;
      const a = rangeGroups[i][rangeGroups[i].length - 1];
      const b = rangeGroups[j][0];
      if (a.currency !== b.currency) continue;
      const min = Math.min(a.value, b.value);
      const max = Math.max(a.value, b.value);
      if (min > 0 && max / min >= INTERNAL_BUDGET_RATIO_THRESHOLD) {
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

/** Re-evaluate current commitments only. Historical messages may contain superseded amounts. */
export function recheckClashes(a: BriefAnalysis, changed: ReadonlySet<string>) {
  const fields = a.fields.filter(f => (f.origin === 'user_override' || f.origin === 'quote') && f.value);
  const checklist = a.checklist.filter(c => c.status === 'confirmed' && !c.excluded);
  const scopeChanged = changed.has('goal') || changed.has('deliverables') || changed.has('checklist');
  const existingConflicts = a.conflicts.filter(c => {
    switch (c.type) {
      case 'budget_vs_scope':
        return !changed.has('budget') && !(scopeChanged && c.id === 'rule-cf-budget-scope');
      case 'timeline_vs_scope':
        return !changed.has('timeline') && !(scopeChanged && c.id === 'rule-cf-timeline-scope');
      case 'platform_vs_constraint':
        return !changed.has('platform') && !changed.has('constraints');
      default:
        return true;
    }
  });
  return detectScopeClashes({ analyzedText: '', fields, checklist, spans: a.spans, existingConflicts }).conflicts;
}
