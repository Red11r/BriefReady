/**
 * Deterministic quote verifier & render-run builder — pure TypeScript.
 *
 * Zero React imports, zero API keys, zero network calls.
 * Enforces the non-negotiable invariant: unverifiable quotes downgrade to
 * `needs_review` (`start: null, end: null`), never green.
 */
import type {
  AmbiguousItem,
  BriefAnalysis,
  BriefField,
  ChecklistItem,
  PhaseAExtraction,
  Span,
  SpanKind,
  VerificationMeta,
} from './contracts';

export type RenderHighlight = 'none' | 'verified' | 'ambiguous' | 'clash';

export interface RenderRun {
  start: number;
  end: number;
  highlight: RenderHighlight;
  spanIds: string[];
  linkedItemIds: string[];
}

export interface VerifyExtractionResult {
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
}

interface Interval {
  start: number;
  end: number;
}

interface NormalizedIndex {
  normalized: string;
  /** Original UTF-16 start index for each UTF-16 code unit in `normalized`. */
  normToOrigStart: number[];
  /** Original UTF-16 exclusive end index for each UTF-16 code unit in `normalized`. */
  normToOrigEnd: number[];
}

const HIGHLIGHT_RANK: Record<RenderHighlight, number> = {
  none: 0,
  verified: 1,
  ambiguous: 2,
  clash: 3,
};

const SPAN_KIND_TO_HIGHLIGHT: Record<SpanKind, RenderHighlight> = {
  fact: 'verified',
  ambiguous: 'ambiguous',
  clash: 'clash',
};

function isZeroWidthCodePoint(cp: number): boolean {
  return cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff;
}

function isWhitespaceCodePoint(cp: number): boolean {
  if (cp === 0x09 || cp === 0x0a || cp === 0x0b || cp === 0x0c || cp === 0x0d || cp === 0x20) {
    return true;
  }
  return /\s/.test(String.fromCodePoint(cp));
}

function mapPunctuation(cp: number): string | null {
  switch (cp) {
    case 0x2018: // ‘
    case 0x2019: // ’
      return "'";
    case 0x201c: // “
    case 0x201d: // ”
      return '"';
    case 0x2013: // –
    case 0x2014: // —
    case 0x2212: // −
      return '-';
    default:
      return null;
  }
}

/**
 * Normalize text while maintaining exact UTF-16 start/end offset maps back to
 * the original string.
 *
 * Normalizations applied:
 * - CRLF (`\r\n`) and CR (`\r`) → `\n` (then collapsed into whitespace `' '`)
 * - Smart quotes (`‘’` → `'`, `“”` → `"`)
 * - Unicode dashes (`–—−` → `-`)
 * - Strip zero-width characters (`\u200B`, `\u200C`, `\u200D`, `\uFEFF`)
 * - Collapse whitespace runs (`\s+` → `' '`)
 * - Unicode-safe code-point lowercase (handles surrogate pairs & expansions)
 */
function buildNormalizedIndex(text: string): NormalizedIndex {
  const normChars: string[] = [];
  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];

  let inWhitespace = false;
  let wsStart = 0;
  let wsEnd = 0;

  const flushWhitespace = () => {
    if (!inWhitespace) return;
    normChars.push(' ');
    normToOrigStart.push(wsStart);
    normToOrigEnd.push(wsEnd);
    inWhitespace = false;
  };

  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const charLen = cp > 0xffff ? 2 : 1;
    const nextI = i + charLen;

    // Handle CRLF as a single line-ending unit normalized to LF (whitespace)
    if (cp === 0x0d && text.charCodeAt(i + 1) === 0x0a) {
      if (!inWhitespace) {
        inWhitespace = true;
        wsStart = i;
      }
      wsEnd = i + 2;
      i += 2;
      continue;
    }

    if (isZeroWidthCodePoint(cp)) {
      if (inWhitespace) {
        wsEnd = nextI;
      }
      i = nextI;
      continue;
    }

    if (isWhitespaceCodePoint(cp)) {
      if (!inWhitespace) {
        inWhitespace = true;
        wsStart = i;
      }
      wsEnd = nextI;
      i = nextI;
      continue;
    }

    flushWhitespace();

    const mapped = mapPunctuation(cp);
    const out = mapped !== null ? mapped : text.slice(i, nextI).toLowerCase();

    for (let k = 0; k < out.length; k++) {
      normChars.push(out[k]);
      normToOrigStart.push(i);
      normToOrigEnd.push(nextI);
    }

    i = nextI;
  }

  flushWhitespace();

  return {
    normalized: normChars.join(''),
    normToOrigStart,
    normToOrigEnd,
  };
}

function overlapsAny(start: number, end: number, claimed: readonly Interval[]): boolean {
  for (let i = 0; i < claimed.length; i++) {
    const c = claimed[i];
    if (start < c.end && end > c.start) {
      return true;
    }
  }
  return false;
}

function sanitizeOffsetHint(hint: number | null): number | null {
  if (hint === null || !Number.isFinite(hint) || hint < 0) {
    return null;
  }
  return Math.floor(hint);
}

function pickBestCandidate(
  candidates: readonly Interval[],
  offsetHint: number | null,
  claimed: readonly Interval[],
): Interval | null {
  if (candidates.length === 0) return null;

  const free = candidates.filter((c) => !overlapsAny(c.start, c.end, claimed));
  const pool = free.length > 0 ? free : candidates;

  if (offsetHint === null) {
    return pool[0];
  }

  let best = pool[0];
  let bestDist = Math.abs(best.start - offsetHint);
  for (let i = 1; i < pool.length; i++) {
    const dist = Math.abs(pool[i].start - offsetHint);
    if (dist < bestDist) {
      best = pool[i];
      bestDist = dist;
    }
  }
  return best;
}

function findExactCandidates(haystack: string, needle: string): Interval[] {
  if (needle.trim().length === 0) return [];
  const results: Interval[] = [];
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    results.push({ start: idx, end: idx + needle.length });
    pos = idx + 1;
  }
  return results;
}

function findNormalizedMatch(
  index: NormalizedIndex,
  quote: string,
  offsetHint: number | null,
  claimed: readonly Interval[],
): Interval | null {
  const normQuote = buildNormalizedIndex(quote).normalized.trim();
  if (normQuote.length === 0) return null;

  const { normalized, normToOrigStart, normToOrigEnd } = index;
  const origCandidates: Interval[] = [];
  let pos = 0;
  while (pos <= normalized.length - normQuote.length) {
    const idx = normalized.indexOf(normQuote, pos);
    if (idx === -1) break;
    const endIdx = idx + normQuote.length - 1;
    const origStart = normToOrigStart[idx];
    const origEnd = normToOrigEnd[endIdx];
    if (origEnd > origStart) {
      origCandidates.push({ start: origStart, end: origEnd });
    }
    pos = idx + 1;
  }

  return pickBestCandidate(origCandidates, offsetHint, claimed);
}

/**
 * Deterministically verify every LLM-extracted quote span against `analyzedText`.
 *
 * Pass 1: exact `indexOf` match (closest to `offsetHint`, preferring non-overlapping).
 * Pass 2: normalized fallback with UTF-16 `normToOrig` offset projection.
 * Pass 3: unverifiable quotes downgrade to `verificationStatus: 'unverified'`
 *         with `start: null, end: null`, and backing items downgrade to
 *         `origin: 'needs_review'` (checklist `status: 'needs_review'`).
 */
export function verifyExtraction(
  extraction: PhaseAExtraction,
  analyzedText: string,
): VerifyExtractionResult {
  const t0 = performance.now();

  const usedSpanIds = new Set<string>();
  const resolvedSpans: Span[] = extraction.spans.map((span) => {
    let uniqueId = span.id;
    if (usedSpanIds.has(uniqueId)) {
      let suffix = 2;
      while (usedSpanIds.has(`${span.id}-${suffix}`)) {
        suffix++;
      }
      uniqueId = `${span.id}-${suffix}`;
    }
    usedSpanIds.add(uniqueId);
    return {
      id: uniqueId,
      quote: span.quote,
      start: null,
      end: null,
      offsetHint: sanitizeOffsetHint(span.offsetHint),
      kind: span.kind,
      linkedItemIds: [...span.linkedItemIds],
      verificationStatus: 'unverified',
    };
  });

  const claimed: Interval[] = [];
  const unmatchedIndices: number[] = [];

  // Pass 1: exact matches first so fuzzy matches never steal exact offsets
  for (let i = 0; i < resolvedSpans.length; i++) {
    const span = resolvedSpans[i];
    const exactCandidates = findExactCandidates(analyzedText, span.quote);
    const chosen = pickBestCandidate(exactCandidates, span.offsetHint, claimed);
    if (chosen !== null) {
      span.start = chosen.start;
      span.end = chosen.end;
      span.verificationStatus = 'exact';
      claimed.push(chosen);
    } else {
      unmatchedIndices.push(i);
    }
  }

  // Pass 2: normalized fallback only if any spans remain unmatched
  if (unmatchedIndices.length > 0) {
    const normIndex = buildNormalizedIndex(analyzedText);
    for (const idx of unmatchedIndices) {
      const span = resolvedSpans[idx];
      const chosen = findNormalizedMatch(normIndex, span.quote, span.offsetHint, claimed);
      if (chosen !== null) {
        span.start = chosen.start;
        span.end = chosen.end;
        span.verificationStatus = 'normalized';
        claimed.push(chosen);
      }
    }
  }

  // Build verified span lookup
  const verifiedSpanIds = new Set<string>();
  let exactCount = 0;
  let normalizedCount = 0;
  let unverifiedCount = 0;
  for (const span of resolvedSpans) {
    if (span.verificationStatus === 'exact') {
      exactCount++;
      verifiedSpanIds.add(span.id);
    } else if (span.verificationStatus === 'normalized') {
      normalizedCount++;
      verifiedSpanIds.add(span.id);
    } else {
      unverifiedCount++;
    }
  }

  const downgradedSet = new Set<string>();

  const hasAllVerifiedSpans = (spanIds: readonly string[]): boolean =>
    spanIds.length > 0 && spanIds.every((id) => verifiedSpanIds.has(id));

  // Propagate downgrade invariant to fields
  const fields: BriefField[] = extraction.fields.map((field) => {
    const spanIds = [...field.spanIds];
    const currencyConfirmed =
      typeof field.currencyConfirmed === 'boolean'
        ? field.currencyConfirmed
        : undefined;
    const hasEmptyValue = field.value === null || field.value.trim().length === 0;
    if (field.origin === 'quote' && (!hasAllVerifiedSpans(spanIds) || hasEmptyValue)) {
      downgradedSet.add(field.id);
      return {
        ...field,
        origin: 'needs_review',
        spanIds,
        currencyConfirmed,
      };
    }
    return {
      ...field,
      spanIds,
      currencyConfirmed,
    };
  });

  // Propagate downgrade invariant to checklist items
  const checklist: ChecklistItem[] = extraction.checklist.map((item) => {
    const spanIds = [...item.spanIds];
    if (item.origin === 'quote' && !hasAllVerifiedSpans(spanIds)) {
      downgradedSet.add(item.id);
      return {
        ...item,
        origin: 'needs_review',
        status: 'needs_review',
        spanIds,
      };
    }
    // Never allow a needs_review item to carry confirmed status
    if (item.origin === 'needs_review' && item.status === 'confirmed') {
      return {
        ...item,
        status: 'needs_review',
        spanIds,
      };
    }
    // Never allow an unconfirmed ai_suggestion to carry confirmed status
    if (item.origin === 'ai_suggestion' && item.status === 'confirmed') {
      return {
        ...item,
        status: 'tbc',
        spanIds,
      };
    }
    return {
      ...item,
      spanIds,
    };
  });

  // Map ambiguous items; require verified backing span for `quote` origin
  const ambiguousItems: AmbiguousItem[] = extraction.ambiguousItems.map((item) => {
    if (item.spanId !== null && verifiedSpanIds.has(item.spanId)) {
      return {
        ...item,
        origin: 'quote',
      };
    }
    downgradedSet.add(item.id);
    return {
      ...item,
      origin: 'needs_review',
    };
  });

  const missingItems = extraction.missingItems.map((item) => ({ ...item }));
  const conflicts = extraction.conflicts.map((conflict) => ({
    ...conflict,
    rawClaims: conflict.rawClaims.map((claim) => ({
      ...claim,
      spanId:
        claim.spanId !== null && verifiedSpanIds.has(claim.spanId)
          ? claim.spanId
          : null,
    })),
  }));

  const durationMs = Math.max(0, performance.now() - t0);

  return {
    analysis: {
      isProjectRequest: extraction.isProjectRequest,
      detectedProjectType: extraction.detectedProjectType,
      spans: resolvedSpans,
      ambiguousItems,
      missingItems,
      fields,
      checklist,
      questions: [],
      conflicts,
    },
    verificationMeta: {
      totalSpans: resolvedSpans.length,
      exactCount,
      normalizedCount,
      unverifiedCount,
      downgradedItemIds: Array.from(downgradedSet),
      durationMs,
      clashRuleCount: 0,
    },
  };
}

/**
 * Split `[0, textLength)` into sorted, disjoint, contiguous render runs.
 * Highest severity wins (`clash` > `ambiguous` > `verified` > `none`).
 * Unverified spans (`verificationStatus === 'unverified'` or null offsets)
 * NEVER enter render runs.
 */
export function buildRenderRuns(textLength: number, spans: readonly Span[]): RenderRun[] {
  if (textLength <= 0) {
    return [];
  }

  interface ActiveSpan {
    start: number;
    end: number;
    id: string;
    highlight: RenderHighlight;
    linkedItemIds: string[];
  }

  const active: ActiveSpan[] = [];
  const boundarySet = new Set<number>([0, textLength]);

  for (const span of spans) {
    if (
      span.verificationStatus === 'unverified' ||
      span.start === null ||
      span.end === null
    ) {
      continue;
    }
    const start = Math.max(0, Math.min(textLength, span.start));
    const end = Math.max(0, Math.min(textLength, span.end));
    if (end <= start) continue;

    active.push({
      start,
      end,
      id: span.id,
      highlight: SPAN_KIND_TO_HIGHLIGHT[span.kind],
      linkedItemIds: span.linkedItemIds,
    });
    boundarySet.add(start);
    boundarySet.add(end);
  }

  if (active.length === 0) {
    return [
      {
        start: 0,
        end: textLength,
        highlight: 'none',
        spanIds: [],
        linkedItemIds: [],
      },
    ];
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  const runs: RenderRun[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const segStart = boundaries[i];
    const segEnd = boundaries[i + 1];
    if (segEnd <= segStart) continue;

    let highlight: RenderHighlight = 'none';
    const spanIdSet = new Set<string>();
    const linkedItemIdSet = new Set<string>();

    for (let j = 0; j < active.length; j++) {
      const s = active[j];
      if (s.start <= segStart && s.end >= segEnd) {
        if (HIGHLIGHT_RANK[s.highlight] > HIGHLIGHT_RANK[highlight]) {
          highlight = s.highlight;
        }
        spanIdSet.add(s.id);
        for (const itemId of s.linkedItemIds) {
          linkedItemIdSet.add(itemId);
        }
      }
    }

    runs.push({
      start: segStart,
      end: segEnd,
      highlight,
      spanIds: Array.from(spanIdSet),
      linkedItemIds: Array.from(linkedItemIdSet),
    });
  }

  return runs;
}
