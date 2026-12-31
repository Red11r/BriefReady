/**
 * Client-side PII masking & reversible offset remapping — pure TypeScript.
 *
 * Runs strictly in the browser before `fetch('/api/analyze')`.
 * Zero React imports, zero API keys, zero network calls.
 *
 * Priority order (non-overlapping):
 *   1. email (default ON)
 *   2. strict phone (+country / 10-digit; skips budgets, dates, versions) (default ON)
 *   3. URL (opt-in — URLs can carry scope context) (default OFF)
 *   4. salutation-only name heuristic (opt-in) (default OFF)
 *
 * All offsets are UTF-16 code-unit indices matching JS `String.prototype.slice`,
 * so emojis / surrogate pairs remap without drift.
 */
import { PII_PLACEHOLDER_PATTERN } from './constants';
import type { BriefAnalysis, Span } from './contracts';

export type PiiKind = 'email' | 'phone' | 'url' | 'name';

export interface PiiEntry {
  id: string;
  kind: PiiKind;
  placeholder: string;
  original: string;
  origStart: number;
  origEnd: number;
  maskedStart: number;
  maskedEnd: number;
}

export interface MaskPiiOptions {
  maskEmails?: boolean;
  maskPhones?: boolean;
  maskUrls?: boolean;
  maskNames?: boolean;
  existingEntries?: readonly PiiEntry[];
}

export interface MaskPiiCounts {
  email: number;
  phone: number;
  url: number;
  name: number;
  total: number;
}

export interface MaskPiiResult {
  maskedText: string;
  piiEntries: PiiEntry[];
  counts: MaskPiiCounts;
}

interface CandidateMatch {
  kind: PiiKind;
  origStart: number;
  origEnd: number;
  original: string;
}

const PLACEHOLDER_PREFIX: Record<PiiKind, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  url: 'URL',
  name: 'NAME',
};

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g;

const PHONE_CANDIDATE_REGEX =
  /(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)|\d{1,5})(?:[\s.-]?\d{2,5}){1,4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]\d{4}|\d{5}[\s-]\d{5}|\d{3}[\s.-]\d{3}[\s.-]\d{4}|\d{4}[\s-]\d{3}[\s-]\d{3}|\d{10})/g;

const URL_REGEX = /(?:https?:\/\/[^\s<>"')\]}]+|www\.[^\s<>"')\]}]+)/gi;

const GREETING_NAME_REGEX =
  /\b(?:Hi|Hello|Hey|Dear|Namaste)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)(?=[,!\n:])/g;

const SIGNOFF_NAME_REGEX =
  /\b(?:Thanks|Thank\s+you|Regards|Best\s+regards|Warm\s+regards|Cheers|Best|Sincerely)[ \t]*,[ \t]*(?:\r?\n[ \t]*)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)(?=[ \t]*(?:[,.\r\n]|$))/g;

const NON_NAME_WORDS = new Set([
  'team',
  'all',
  'everyone',
  'guys',
  'folks',
  'sir',
  'madam',
  'client',
  'partner',
  'there',
  'admin',
  'support',
  'friends',
  'bhai',
  'bro',
  'again',
  'advance',
  'lot',
  'much',
  'regards',
  'devs',
  'designers',
]);

const CURRENCY_PREFIX_REGEX = /(?:[₹$€£¥]|\b(?:rs\.?|inr|usd|eur|gbp))\s*$/i;
const CURRENCY_SUFFIX_REGEX =
  /^(?:\/-|\s*(?:k|lakh|lac|cr|crore|inr|usd|eur|gbp|rs\.?)\b)/i;
const NON_PHONE_PREFIX_REGEX =
  /\b(?:order|id|sku|invoice|ref|ticket|budget|cost|price|fee|amount)(?:\s*(?:id|no\.?|number|is|of|around|[:#]))?\s*$/i;
const NON_PHONE_SUFFIX_REGEX = /^\s*\/(?:mo(?:nth)?|yr|year)\b/i;

const STRICT_INTL_PHONE_SHAPE = /^\+\d{1,3}(?:[\s.-]?(?:\(\d{1,4}\)|\d{1,5}))+$/;
const STRICT_LOCAL_PHONE_SHAPES = [
  /^\d{10}$/,
  /^\d{5}[\s-]\d{5}$/,
  /^\d{3}[\s.-]\d{3}[\s.-]\d{4}$/,
  /^\(\d{3}\)[\s.-]?\d{3}[\s.-]\d{4}$/,
  /^\d{4}[\s-]\d{3}[\s-]\d{3}$/,
];

const ISO_OR_SLASH_DATE_SHAPE = /^(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4})$/;

const PLACEHOLDER_TOKEN_REGEX = new RegExp(PII_PLACEHOLDER_PATTERN.source, 'g');

function overlapsAny(
  start: number,
  end: number,
  accepted: readonly CandidateMatch[],
): boolean {
  for (const item of accepted) {
    if (start < item.origEnd && end > item.origStart) {
      return true;
    }
  }
  return false;
}

function tryAccept(candidate: CandidateMatch, accepted: CandidateMatch[]): void {
  if (candidate.origEnd <= candidate.origStart) return;
  if (overlapsAny(candidate.origStart, candidate.origEnd, accepted)) return;
  accepted.push(candidate);
}

function isStrictPhoneCandidate(
  text: string,
  start: number,
  end: number,
  rawMatch: string,
): boolean {
  if (rawMatch.includes(',') || ISO_OR_SLASH_DATE_SHAPE.test(rawMatch)) {
    return false;
  }

  const charBefore = start > 0 ? text[start - 1] : '';
  const charAfter = end < text.length ? text[end] : '';

  // Reject if directly embedded in an alphanumeric token, version string, or longer digit run.
  if (charBefore && /[A-Za-z0-9]/.test(charBefore)) {
    return false;
  }
  if (charAfter && /[A-Za-z0-9]/.test(charAfter)) {
    return false;
  }

  // Reject if immediately part of a hyphen/slash/dot-separated date, version, or ID.
  if (start >= 2 && /[./-]/.test(charBefore) && /\d/.test(text[start - 2])) {
    return false;
  }
  if (end + 1 < text.length && /[./-]/.test(charAfter) && /\d/.test(text[end + 1])) {
    return false;
  }

  // Reject currency / budget / ID values before or after.
  const prefix = text.slice(Math.max(0, start - 24), start);
  if (CURRENCY_PREFIX_REGEX.test(prefix) || NON_PHONE_PREFIX_REGEX.test(prefix)) {
    return false;
  }
  const suffix = text.slice(end, Math.min(text.length, end + 16));
  if (CURRENCY_SUFFIX_REGEX.test(suffix) || NON_PHONE_SUFFIX_REGEX.test(suffix)) {
    return false;
  }

  const digits = rawMatch.replace(/\D/g, '');
  if (rawMatch.startsWith('+')) {
    // Reject if preceded immediately by another '+' or digit.
    if (charBefore === '+') return false;
    return (
      digits.length >= 8 &&
      digits.length <= 15 &&
      STRICT_INTL_PHONE_SHAPE.test(rawMatch)
    );
  }

  if (digits.length !== 10) {
    return false;
  }
  return STRICT_LOCAL_PHONE_SHAPES.some((shape) => shape.test(rawMatch));
}

function trimUrlTrailingPunctuation(rawUrl: string): string {
  let url = rawUrl;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (last === '.' || last === ',' || last === ';' || last === ':' || last === '!' || last === '?') {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return url;
}

function isLikelySalutationName(name: string): boolean {
  const tokens = name.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 2) return false;
  return tokens.every((tok) => {
    if (tok.length < 2) return false;
    return !NON_NAME_WORDS.has(tok.toLowerCase());
  });
}

function collectNameCandidates(
  text: string,
  regex: RegExp,
  accepted: CandidateMatch[],
): void {
  regex.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const full = match[0];
    const name = match[1];
    if (!name || !isLikelySalutationName(name)) continue;
    const relativeIdx = full.lastIndexOf(name);
    if (relativeIdx === -1) continue;
    const origStart = match.index + relativeIdx;
    const origEnd = origStart + name.length;
    tryAccept({ kind: 'name', origStart, origEnd, original: name }, accepted);
  }
}

/**
 * Mask PII in `rawText` deterministically, returning the masked string and
 * reversible offset-safe `piiEntries`.
 */
export function maskPii(
  rawText: string,
  options: MaskPiiOptions = {},
): MaskPiiResult {
  const {
    maskEmails = true,
    maskPhones = true,
    maskUrls = false,
    maskNames = false,
    existingEntries = [],
  } = options;

  const accepted: CandidateMatch[] = [];

  // When URLs are left unmasked (default), treat URL ranges as exclusion zones
  // so email/phone matchers never corrupt scope-bearing URLs.
  const urlExclusions: Array<{ start: number; end: number }> = [];
  if (!maskUrls) {
    URL_REGEX.lastIndex = 0;
    let urlMatch: RegExpExecArray | null;
    while ((urlMatch = URL_REGEX.exec(rawText)) !== null) {
      const trimmed = trimUrlTrailingPunctuation(urlMatch[0]);
      if (trimmed.length > 0) {
        urlExclusions.push({
          start: urlMatch.index,
          end: urlMatch.index + trimmed.length,
        });
      }
    }
  }
  const overlapsUrlExclusion = (start: number, end: number): boolean =>
    urlExclusions.some((ex) => start < ex.end && end > ex.start);

  // 1. Emails (highest priority)
  if (maskEmails) {
    EMAIL_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = EMAIL_REGEX.exec(rawText)) !== null) {
      const original = match[0];
      const start = match.index;
      const end = start + original.length;
      if (overlapsUrlExclusion(start, end)) continue;
      tryAccept(
        {
          kind: 'email',
          origStart: start,
          origEnd: end,
          original,
        },
        accepted,
      );
    }
  }

  // 2. Strict phones (+country / 10-digit; skips budgets, dates, versions)
  if (maskPhones) {
    PHONE_CANDIDATE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PHONE_CANDIDATE_REGEX.exec(rawText)) !== null) {
      const original = match[0];
      const start = match.index;
      const end = start + original.length;
      if (overlapsUrlExclusion(start, end)) continue;
      if (!isStrictPhoneCandidate(rawText, start, end, original)) continue;
      tryAccept({ kind: 'phone', origStart: start, origEnd: end, original }, accepted);
    }
  }

  // 3. URLs (opt-in)
  if (maskUrls) {
    URL_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = URL_REGEX.exec(rawText)) !== null) {
      const trimmed = trimUrlTrailingPunctuation(match[0]);
      if (trimmed.length === 0) continue;
      const start = match.index;
      tryAccept(
        {
          kind: 'url',
          origStart: start,
          origEnd: start + trimmed.length,
          original: trimmed,
        },
        accepted,
      );
    }
  }

  // 4. Salutation-only name heuristic (opt-in)
  if (maskNames) {
    collectNameCandidates(rawText, GREETING_NAME_REGEX, accepted);
    collectNameCandidates(rawText, SIGNOFF_NAME_REGEX, accepted);
  }

  accepted.sort((a, b) => a.origStart - b.origStart);

  const counts: MaskPiiCounts = {
    email: 0,
    phone: 0,
    url: 0,
    name: 0,
    total: 0,
  };

  const nextSeqByKind: Record<PiiKind, number> = {
    email: 0,
    phone: 0,
    url: 0,
    name: 0,
  };
  const reservedPlaceholders = new Set<string>();
  for (const existing of existingEntries) {
    reservedPlaceholders.add(existing.placeholder);
    const match = existing.placeholder.match(/^\[([A-Z]+)_(\d+)\]$/);
    if (!match) continue;
    const seqNum = Number.parseInt(match[2], 10);
    if (Number.isFinite(seqNum) && match[1] === PLACEHOLDER_PREFIX[existing.kind]) {
      nextSeqByKind[existing.kind] = Math.max(nextSeqByKind[existing.kind], seqNum);
    }
  }

  let maskedText = '';
  let origCursor = 0;
  const piiEntries: PiiEntry[] = [];

  for (const item of accepted) {
    counts[item.kind] += 1;
    counts.total += 1;
    let seq = nextSeqByKind[item.kind] + 1;
    let placeholder = `[${PLACEHOLDER_PREFIX[item.kind]}_${seq}]`;
    while (rawText.includes(placeholder) || reservedPlaceholders.has(placeholder)) {
      seq += 1;
      placeholder = `[${PLACEHOLDER_PREFIX[item.kind]}_${seq}]`;
    }
    reservedPlaceholders.add(placeholder);
    nextSeqByKind[item.kind] = seq;

    maskedText += rawText.slice(origCursor, item.origStart);
    const maskedStart = maskedText.length;
    maskedText += placeholder;
    const maskedEnd = maskedText.length;

    piiEntries.push({
      id: `pii-${item.kind}-${seq}`,
      kind: item.kind,
      placeholder,
      original: item.original,
      origStart: item.origStart,
      origEnd: item.origEnd,
      maskedStart,
      maskedEnd,
    });

    origCursor = item.origEnd;
  }

  maskedText += rawText.slice(origCursor);

  return { maskedText, piiEntries, counts };
}

function mapMaskedPosition(
  pos: number,
  edge: 'start' | 'end',
  sortedEntries: readonly PiiEntry[],
): number {
  let delta = 0;

  for (const entry of sortedEntries) {
    if (pos < entry.maskedStart) {
      break;
    }
    if (pos >= entry.maskedEnd) {
      delta +=
        entry.origEnd - entry.origStart - (entry.maskedEnd - entry.maskedStart);
      continue;
    }
    if (pos === entry.maskedStart) {
      return entry.origStart;
    }
    // Strictly inside the placeholder range — snap outward to preserve whole token.
    return edge === 'start' ? entry.origStart : entry.origEnd;
  }

  return Math.max(0, pos + delta);
}

/**
 * Remap a UTF-16 span `[maskedStart, maskedEnd)` from masked text back to exact
 * original text offsets using piecewise deltas across `piiEntries`.
 */
export function remapSpanToOriginal(
  maskedStart: number,
  maskedEnd: number,
  piiEntries: readonly PiiEntry[],
): { origStart: number; origEnd: number } {
  if (piiEntries.length === 0) {
    const safeStart = Math.max(0, maskedStart);
    return { origStart: safeStart, origEnd: Math.max(safeStart, maskedEnd) };
  }

  const sorted = [...piiEntries].sort((a, b) => a.maskedStart - b.maskedStart);
  const origStart = mapMaskedPosition(maskedStart, 'start', sorted);
  const origEnd = Math.max(origStart, mapMaskedPosition(maskedEnd, 'end', sorted));
  return { origStart, origEnd };
}

/**
 * Single-pass exact placeholder restoration via Map lookup.
 * Leaves unrelated `[brackets]` and unknown tokens untouched.
 */
export function restorePlaceholders(
  text: string,
  piiEntries: readonly PiiEntry[],
): string {
  if (piiEntries.length === 0 || !text.includes('[')) {
    return text;
  }

  const lookup = new Map<string, string>();
  for (const entry of piiEntries) {
    lookup.set(entry.placeholder, entry.original);
  }

  return text.replace(PLACEHOLDER_TOKEN_REGEX, (token) => lookup.get(token) ?? token);
}

/**
 * Remap all span offsets and restore placeholder strings in a verified
 * `BriefAnalysis` back to the user's original unmasked text.
 * Unverified spans keep `start: null, end: null`.
 */
export function remapAnalysisToOriginal(
  analysis: BriefAnalysis,
  piiEntries: readonly PiiEntry[],
): BriefAnalysis {
  if (piiEntries.length === 0) {
    return analysis;
  }

  const sorted = [...piiEntries].sort((a, b) => a.maskedStart - b.maskedStart);
  const restore = (text: string): string => restorePlaceholders(text, piiEntries);

  return {
    ...analysis,
    spans: analysis.spans.map((span) => {
      const isUnverified =
        span.verificationStatus === 'unverified' ||
        span.start === null ||
        span.end === null;
      const remappedRange = isUnverified
        ? { origStart: null, origEnd: null }
        : (() => {
            const origStart = mapMaskedPosition(span.start!, 'start', sorted);
            const origEnd = Math.max(
              origStart,
              mapMaskedPosition(span.end!, 'end', sorted),
            );
            return { origStart, origEnd };
          })();
      const offsetHint =
        span.offsetHint === null
          ? null
          : mapMaskedPosition(span.offsetHint, 'start', sorted);

      return {
        ...span,
        quote: restore(span.quote),
        start: remappedRange.origStart,
        end: remappedRange.origEnd,
        offsetHint,
      };
    }),
    ambiguousItems: analysis.ambiguousItems.map((item) => ({
      ...item,
      term: restore(item.term),
      reason: restore(item.reason),
    })),
    missingItems: analysis.missingItems.map((item) => ({
      ...item,
      label: restore(item.label),
      reason: restore(item.reason),
    })),
    fields: analysis.fields.map((field) => ({
      ...field,
      label: restore(field.label),
      value: field.value === null ? null : restore(field.value),
    })),
    checklist: analysis.checklist.map((item) => ({
      ...item,
      label: restore(item.label),
    })),
    conflicts: analysis.conflicts.map((conflict) => ({
      ...conflict,
      title: restore(conflict.title),
      summary: restore(conflict.summary),
      rawClaims: conflict.rawClaims.map((claim) => ({
        ...claim,
        claim: restore(claim.claim),
      })),
    })),
    questions: analysis.questions.map((question) => ({
      ...question,
      prompt: restore(question.prompt),
      ...(question.whyItMatters !== undefined
        ? { whyItMatters: restore(question.whyItMatters) }
        : {}),
      resolvedValue:
        question.resolvedValue === null ? null : restore(question.resolvedValue),
      options: question.options.map((opt) => ({
        ...opt,
        text: restore(opt.text),
        ...(opt.impact !== undefined ? { impact: restore(opt.impact) } : {}),
      })),
    })),
  };
}

export interface MaskedDisplay {
  text: string;
  spans: Span[];
}

/**
 * Project original unmasked text and spans into a masked display view using
 * `piiEntries`, with bounds and overlap guards against stale persisted entries.
 */
export function buildMaskedDisplay(
  rawText: string,
  spans: readonly Span[],
  piiEntries: readonly PiiEntry[],
): MaskedDisplay {
  const validEntries = [...piiEntries]
    .filter(
      (entry) =>
        entry.origStart >= 0 &&
        entry.origEnd >= entry.origStart &&
        entry.origEnd <= rawText.length,
    )
    .sort((a, b) => a.origStart - b.origStart || a.origEnd - b.origEnd);

  const applied: Array<{
    origStart: number;
    origEnd: number;
    maskedStart: number;
    maskedEnd: number;
    placeholder: string;
  }> = [];

  let cursor = 0;
  let maskedText = '';

  for (const entry of validEntries) {
    if (entry.origStart < cursor) continue;
    maskedText += rawText.slice(cursor, entry.origStart);
    const maskedStart = maskedText.length;
    maskedText += entry.placeholder;
    const maskedEnd = maskedText.length;
    applied.push({
      origStart: entry.origStart,
      origEnd: entry.origEnd,
      maskedStart,
      maskedEnd,
      placeholder: entry.placeholder,
    });
    cursor = entry.origEnd;
  }
  maskedText += rawText.slice(cursor);

  function mapOrigOffset(pos: number, side: 'start' | 'end'): number {
    let delta = 0;
    for (const entry of applied) {
      if (pos < entry.origStart) {
        return pos + delta;
      }
      if (pos === entry.origStart && side === 'start') {
        return entry.maskedStart;
      }
      if (pos === entry.origEnd && side === 'end') {
        return entry.maskedEnd;
      }
      if (pos > entry.origStart && pos < entry.origEnd) {
        return side === 'start' ? entry.maskedStart : entry.maskedEnd;
      }
      delta += entry.placeholder.length - (entry.origEnd - entry.origStart);
    }
    return pos + delta;
  }

  const mappedSpans: Span[] = spans.map((span) => {
    if (
      span.verificationStatus === 'unverified' ||
      span.start === null ||
      span.end === null
    ) {
      return { ...span, start: null, end: null };
    }
    const clampedStart = Math.max(0, Math.min(rawText.length, span.start));
    const clampedEnd = Math.max(
      clampedStart,
      Math.min(rawText.length, span.end),
    );
    const nextStart = mapOrigOffset(clampedStart, 'start');
    const nextEnd = mapOrigOffset(clampedEnd, 'end');
    return {
      ...span,
      start: nextStart,
      end: Math.max(nextStart, nextEnd),
    };
  });

  return { text: maskedText, spans: mappedSpans };
}
