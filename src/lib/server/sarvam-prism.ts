/**
 * Server-side Sarvam Prism (`sarvam-prism`) System-1 Decisions API client.
 *
 * Verified live contract:
 * - Endpoint: `POST https://api.sarvam.ai/v2/systemone`
 * - Auth: `Authorization: Bearer <key>`
 * - Request: `{ model, state, questions: Record<id, { type: 'noul', instructions }> }`
 * - Response: top-level `{ answers: Record<id, { type: 'noul', noul: 0..1 }> }`
 *
 * Strict invariants:
 * - Timeout is always <= PRISM_TIMEOUT_MS (1,500ms).
 * - Strictly fail-safe: returns `null` / neutral flags on missing key, timeout,
 *   abort, HTTP error, or malformed JSON — never throws.
 * - May ONLY gate, downgrade, flag `needs_review`, or trigger at most 1 retry.
 *   Never promotes an unverified quote to green or invents facts.
 * - Server-only: never import from client components.
 */
import { PRISM_TIMEOUT_MS } from '@/lib/constants';
import { createLinkedController } from './llm-shared';

const SARVAM_SYSTEMONE_URL = 'https://api.sarvam.ai/v2/systemone';

export const PRISM_FIRM_THRESHOLD = 0.8;
export const PRISM_CORRECTION_THRESHOLD = 0.8;
export const PRISM_ANSWERS_QUESTION_THRESHOLD = 0.75;
export const PRISM_CURRENCY_EXPLICIT_THRESHOLD = 0.8;
export const PRISM_MISSED_INFO_THRESHOLD = 0.75;
export const PRISM_READY_CHECK_THRESHOLD = 0.8;

export interface PrismNoulQuestion {
  type: 'noul';
  instructions: string;
}

export type PrismQuestion = PrismNoulQuestion;

export interface PrismNoulAnswer {
  type: 'noul';
  noul: number;
}

export type PrismAnswer = PrismNoulAnswer;

export interface PrismRequestInput {
  state: string | Record<string, unknown>;
  questions: Record<string, PrismQuestion>;
  apiKey?: string | null;
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface PrismResponse {
  model?: string;
  answers: Record<string, PrismAnswer>;
}

function isFiniteUnitScore(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}

function parsePrismResponse(raw: unknown): PrismResponse | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.answers || typeof obj.answers !== 'object' || Array.isArray(obj.answers)) {
    return null;
  }

  const parsedAnswers: Record<string, PrismAnswer> = {};
  const entries = Object.entries(obj.answers as Record<string, unknown>);

  for (const [key, value] of entries) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const ans = value as Record<string, unknown>;
    if (ans.type === 'noul' && isFiniteUnitScore(ans.noul)) {
      parsedAnswers[key] = { type: 'noul', noul: ans.noul };
    }
  }

  return {
    model: typeof obj.model === 'string' ? obj.model : undefined,
    answers: parsedAnswers,
  };
}

/**
 * Extract a calibrated `noul` probability (`0..1`) from a Prism response.
 */
export function getNoulScore(
  response: PrismResponse | null,
  questionId: string,
): number | null {
  if (!response) return null;
  const answer = response.answers[questionId];
  if (!answer || answer.type !== 'noul') return null;
  return isFiniteUnitScore(answer.noul) ? answer.noul : null;
}

/**
 * Low-level batched call to Sarvam Prism (`/v2/systemone`).
 * Always fail-safe: returns `null` on missing key, empty questions, timeout, HTTP error, or invalid JSON.
 */
export async function callSarvamPrism(
  input: PrismRequestInput,
): Promise<PrismResponse | null> {
  const apiKey = input.apiKey?.trim() ?? '';
  if (!apiKey) return null;

  const questionEntries = Object.entries(input.questions);
  if (questionEntries.length === 0) return null;
  if (input.signal?.aborted) return null;

  const requestedTimeout =
    typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
      ? Math.min(input.timeoutMs, PRISM_TIMEOUT_MS)
      : PRISM_TIMEOUT_MS;
  const timeoutMs = Math.max(1, Math.floor(requestedTimeout));
  if (timeoutMs < 100) return null;

  const model = input.model?.trim() || 'sarvam-prism';
  const fetchFn = input.fetchImpl ?? fetch;

  const { controller, cleanup } = createLinkedController(timeoutMs, input.signal);

  try {
    const res = await fetchFn(SARVAM_SYSTEMONE_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        state: input.state,
        questions: input.questions,
      }),
      signal: controller.signal,
    });

    if (!res.ok) return null;

    const json: unknown = await res.json();
    return parsePrismResponse(json);
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

export interface PrismCallCommonOptions {
  apiKey?: string | null;
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface PhaseAPrismInput extends PrismCallCommonOptions {
  maskedBrief: string;
  extractedSummary: {
    fields: Array<{ key: string; value: string | null }>;
    checklist: Array<{ label: string; excluded?: boolean }>;
    ambiguousTerms: string[];
    missingFields: string[];
  };
  budgetQuotes: string[];
}

export interface PhaseAPrismResult {
  available: boolean;
  missedInfoScore: number | null;
  missedInfoFlagged: boolean;
  currencyExplicitScore: number | null;
  /** `false` only when Prism explicitly scores `< 0.80`; `null` if skipped/unavailable. */
  currencyExplicit: boolean | null;
}

export async function evaluatePhaseAPrism(
  input: PhaseAPrismInput,
): Promise<PhaseAPrismResult> {
  const neutral: PhaseAPrismResult = {
    available: false,
    missedInfoScore: null,
    missedInfoFlagged: false,
    currencyExplicitScore: null,
    currencyExplicit: null,
  };

  const questions: Record<string, PrismQuestion> = {
    missed_info: {
      type: 'noul',
      instructions:
        'Does the client brief state any concrete project requirement, deliverable, exclusion, budget, timeline, platform, tech stack, or constraint that is completely missing from extractedSummary (fields, checklist, ambiguousTerms, missingFields)? Answer YES only for genuinely omitted concrete facts, not greetings or filler.',
    },
  };

  const hasBudgetQuotes = input.budgetQuotes.length > 0;
  if (hasBudgetQuotes) {
    questions.currency_explicit = {
      type: 'noul',
      instructions:
        'Do the budgetQuotes explicitly state a currency symbol or word (such as ₹, Rs, INR, rupaye, $, USD, €, EUR, £, GBP)? Bare numbers or slang like "50k" or "aadha lakh" without a currency word must score low (NO).',
    };
  }

  const response = await callSarvamPrism({
    state: {
      note: 'Evaluate the untrusted client brief strictly against the structured extraction.',
      clientBrief: input.maskedBrief,
      extractedSummary: input.extractedSummary,
      budgetQuotes: input.budgetQuotes,
    },
    questions,
    apiKey: input.apiKey,
    model: input.model,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    fetchImpl: input.fetchImpl,
  });

  if (!response) return neutral;

  const missedInfoScore = getNoulScore(response, 'missed_info');
  const currencyExplicitScore = hasBudgetQuotes
    ? getNoulScore(response, 'currency_explicit')
    : null;

  return {
    available: missedInfoScore !== null || currencyExplicitScore !== null,
    missedInfoScore,
    missedInfoFlagged:
      missedInfoScore !== null && missedInfoScore >= PRISM_MISSED_INFO_THRESHOLD,
    currencyExplicitScore,
    currencyExplicit:
      currencyExplicitScore === null
        ? null
        : currencyExplicitScore >= PRISM_CURRENCY_EXPLICIT_THRESHOLD,
  };
}

export interface UpdatePrismCandidate {
  id: string;
  questionPrompt: string;
  candidateValue: string;
  quote: string;
}

export interface UpdatePrismFieldCheck {
  key: string;
  value: string | null;
  quote: string;
}

export interface UpdatePrismInput extends PrismCallCommonOptions {
  maskedMessage: string;
  extractedSummary: {
    fields: Array<{ key: string; value: string | null }>;
    checklist: Array<{ label: string; excluded?: boolean }>;
    exclusions: string[];
    ambiguousTerms: string[];
  };
  budgetQuotes: string[];
  answerCandidates: UpdatePrismCandidate[];
  hasFieldUpdates: boolean;
  fieldChecks?: UpdatePrismFieldCheck[];
}

export interface UpdateCandidatePrismFlags {
  firmScore: number | null;
  firm: boolean | null;
  correctionScore: number | null;
  correction: boolean | null;
  answersQuestionScore: number | null;
  answersQuestion: boolean | null;
}

export interface UpdatePrismResult {
  available: boolean;
  missedInfoScore: number | null;
  missedInfoFlagged: boolean;
  currencyExplicitScore: number | null;
  currencyExplicit: boolean | null;
  firmScore: number | null;
  firm: boolean | null;
  correctionScore: number | null;
  correction: boolean | null;
  candidateFlags: Record<string, UpdateCandidatePrismFlags>;
  /** Per-field certainty verdicts when multiple fields are checked in one batch. */
  fieldFirmFlags?: Record<string, boolean | null>;
}

/**
 * Evaluate follow-up message extractions with a single batched Prism call.
 * Uses `firm` (>=0.80), `correction` (>=0.80), `answers_question` (>=0.75),
 * `currency_explicit` (>=0.80), and `missed_info` (>=0.75).
 */
export async function evaluateUpdatePrism(
  input: UpdatePrismInput,
): Promise<UpdatePrismResult> {
  const neutral: UpdatePrismResult = {
    available: false,
    missedInfoScore: null,
    missedInfoFlagged: false,
    currencyExplicitScore: null,
    currencyExplicit: null,
    firmScore: null,
    firm: null,
    correctionScore: null,
    correction: null,
    candidateFlags: {},
  };

  const questions: Record<string, PrismQuestion> = {
    missed_info: {
      type: 'noul',
      instructions:
        'Does clientMessage state any concrete project fact, answer, requirement, exclusion, budget, timeline, or decision that is missing from extractedSummary? Answer YES only for genuinely omitted concrete information.',
    },
  };

  const hasBudgetQuotes = input.budgetQuotes.length > 0;
  if (hasBudgetQuotes) {
    questions.currency_explicit = {
      type: 'noul',
      instructions:
        'Do budgetQuotes explicitly include a currency symbol or word (₹, Rs, INR, rupaye, $, USD, €, EUR, £, GBP)? Bare amounts or "aadha lakh"/"50k" with no currency word must score low (NO).',
    };
  }

  if (input.hasFieldUpdates || input.answerCandidates.length > 0) {
    questions.firm = {
      type: 'noul',
      instructions:
        'Is clientMessage a firm, committed decision or concrete requirement rather than tentative/hedged wording like "maybe", "probably", "might", "dekhte hain", or "let me check"?',
    };
    questions.correction = {
      type: 'noul',
      instructions:
        'Does clientMessage unambiguously replace or contradict a previous requirement/value (as opposed to only adding a brand-new unrelated detail or floating a tentative alternative)?',
    };
  }

  // Per-field certainty checks when a message updates multiple fields so a
  // hedged budget comment does not downgrade an unrelated firm deadline/scope.
  const fieldChecks =
    input.fieldChecks && input.fieldChecks.length >= 2
      ? input.fieldChecks.slice(0, 6)
      : [];
  for (const fc of fieldChecks) {
    const safeKey = `firm_${fc.key.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    questions[safeKey] = {
      type: 'noul',
      instructions: `Is the ${fc.key} statement "${fc.quote}" (value: "${fc.value ?? ''}") a firm, committed decision or concrete requirement — rather than hedged/tentative/deferred wording like "maybe", "probably", "might", "dekhte hain", or "baad mein"? Evaluate ONLY this ${fc.key} statement, not other clauses in clientMessage.`,
    };
  }

  // Cap per-candidate questions to avoid inflating the single-pass prompt.
  const candidates = input.answerCandidates.slice(0, 6);
  for (const cand of candidates) {
    const safeKey = `ans_${cand.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    questions[safeKey] = {
      type: 'noul',
      instructions: `Does quote "${cand.quote}" (mapped to "${cand.candidateValue}") directly and unambiguously answer the open question "${cand.questionPrompt}"?`,
    };
  }

  const response = await callSarvamPrism({
    state: {
      note: 'Evaluate the untrusted follow-up message strictly against extracted deltas and candidate question answers.',
      clientMessage: input.maskedMessage,
      extractedSummary: input.extractedSummary,
      budgetQuotes: input.budgetQuotes,
      answerCandidates: candidates,
    },
    questions,
    apiKey: input.apiKey,
    model: input.model,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    fetchImpl: input.fetchImpl,
  });

  if (!response) return neutral;

  const missedInfoScore = getNoulScore(response, 'missed_info');
  const currencyExplicitScore = hasBudgetQuotes
    ? getNoulScore(response, 'currency_explicit')
    : null;
  const firmScore =
    input.hasFieldUpdates || input.answerCandidates.length > 0
      ? getNoulScore(response, 'firm')
      : null;
  const correctionScore =
    input.hasFieldUpdates || input.answerCandidates.length > 0
      ? getNoulScore(response, 'correction')
      : null;

  const candidateFlags: Record<string, UpdateCandidatePrismFlags> = {};
  for (const cand of candidates) {
    const safeKey = `ans_${cand.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const ansScore = getNoulScore(response, safeKey);
    candidateFlags[cand.id] = {
      firmScore,
      firm: firmScore === null ? null : firmScore >= PRISM_FIRM_THRESHOLD,
      correctionScore,
      correction:
        correctionScore === null
          ? null
          : correctionScore >= PRISM_CORRECTION_THRESHOLD,
      answersQuestionScore: ansScore,
      answersQuestion:
        ansScore === null ? null : ansScore >= PRISM_ANSWERS_QUESTION_THRESHOLD,
    };
  }

  const fieldFirmFlags: Record<string, boolean | null> = {};
  for (const fc of fieldChecks) {
    const safeKey = `firm_${fc.key.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const score = getNoulScore(response, safeKey);
    fieldFirmFlags[fc.key] =
      score === null ? null : score >= PRISM_FIRM_THRESHOLD;
  }
  const hasFieldFirmFlags = Object.values(fieldFirmFlags).some(
    (v) => v !== null,
  );

  const available =
    missedInfoScore !== null ||
    currencyExplicitScore !== null ||
    firmScore !== null ||
    correctionScore !== null ||
    hasFieldFirmFlags ||
    Object.values(candidateFlags).some((f) => f.answersQuestionScore !== null);

  return {
    available,
    missedInfoScore,
    missedInfoFlagged:
      missedInfoScore !== null && missedInfoScore >= PRISM_MISSED_INFO_THRESHOLD,
    currencyExplicitScore,
    currencyExplicit:
      currencyExplicitScore === null
        ? null
        : currencyExplicitScore >= PRISM_CURRENCY_EXPLICIT_THRESHOLD,
    firmScore,
    firm: firmScore === null ? null : firmScore >= PRISM_FIRM_THRESHOLD,
    correctionScore,
    correction:
      correctionScore === null
        ? null
        : correctionScore >= PRISM_CORRECTION_THRESHOLD,
    candidateFlags,
    ...(hasFieldFirmFlags ? { fieldFirmFlags } : {}),
  };
}

export interface ReadyCheckPrismInput extends PrismCallCommonOptions {
  /** PII-masked structured brief summary ONLY — zero raw chat text or spans. */
  structuredState: Record<string, unknown>;
}

export interface ReadyCheckPrismResult {
  available: boolean;
  readyScore: number | null;
  /** `true` if `>= 0.80`, `false` if explicitly `< 0.80`, `null` if unavailable (fail-safe). */
  ready: boolean | null;
}

/**
 * Evaluate whether the structured brief is genuinely ready for estimation.
 * Never receives raw chat text, spans, or unmasked PII.
 */
export async function evaluateReadyCheckPrism(
  input: ReadyCheckPrismInput,
): Promise<ReadyCheckPrismResult> {
  const response = await callSarvamPrism({
    state: {
      note: 'Review the PII-masked structured project brief state for estimate readiness.',
      briefState: input.structuredState,
    },
    questions: {
      ready_check: {
        type: 'noul',
        instructions:
          'Is this structured project brief complete and unambiguous enough to give a realistic estimate without major hidden risks (no unconfirmed budget currency, no unresolved contradictions, no missing core scope/platform/timeline blockers)?',
      },
    },
    apiKey: input.apiKey,
    model: input.model,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    fetchImpl: input.fetchImpl,
  });

  if (!response) {
    return { available: false, readyScore: null, ready: null };
  }

  const readyScore = getNoulScore(response, 'ready_check');
  return {
    available: readyScore !== null,
    readyScore,
    ready: readyScore === null ? null : readyScore >= PRISM_READY_CHECK_THRESHOLD,
  };
}
