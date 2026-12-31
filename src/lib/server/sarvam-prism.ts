/**
 * Thin typed client for Sarvam Prism (`POST https://api.sarvam.ai/v2/systemone`).
 *
 * Server-only: never import from client components.
 * Zero retries, bounded timeout (<= 1.5s), fail-safe to deterministic rules.
 * Prism NEVER upgrades an unverified quote or bypasses human-override protection.
 */
import { z } from 'zod';
import { PRISM_TIMEOUT_MS } from '../constants';
import type {
  NeedsReviewItem,
  UpdateRequest,
  UpdateResponse,
  VerifiedUpdateChange,
} from '../update-contracts';
import { createLinkedController } from './llm-shared';

const PRISM_ENDPOINT = 'https://api.sarvam.ai/v2/systemone';
export const PRISM_FIRM_THRESHOLD = 0.8;
export const PRISM_CORRECTION_THRESHOLD = 0.8;
export const PRISM_QUESTION_MATCH_THRESHOLD = 0.75;
const MAX_PRISM_QUESTIONS = 20;

export type PrismQuestion =
  | { type: 'noul'; instructions: string }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> };

const PrismNoulAnswerSchema = z.object({
  type: z.literal('noul'),
  noul: z.number().min(0).max(1),
});

const PrismChoiceAnswerSchema = z.object({
  type: z.literal('choice'),
  choice: z.string(),
  confidence: z.number().min(0).max(1),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
});

const PrismResponseSchema = z.object({
  model: z.string(),
  answers: z.record(
    z.string(),
    z.union([PrismNoulAnswerSchema, PrismChoiceAnswerSchema]),
  ),
});

export type PrismResponse = z.infer<typeof PrismResponseSchema>;

export interface PrismCallOptions {
  apiKey: string | null | undefined;
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/**
 * Call `POST /v2/systemone` with strict timeout and Zod validation.
 * Returns `null` on missing key, timeout, abort, HTTP error, or malformed response.
 */
export async function callSarvamPrism(
  state: string,
  questions: Record<string, PrismQuestion>,
  options: PrismCallOptions,
): Promise<PrismResponse | null> {
  const apiKey = options.apiKey?.trim() ?? '';
  if (!apiKey || Object.keys(questions).length === 0 || options.signal?.aborted) {
    return null;
  }

  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? PRISM_TIMEOUT_MS));
  const { controller, cleanup } = createLinkedController(timeoutMs, options.signal);
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(PRISM_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? 'sarvam-prism',
        state,
        questions,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const json: unknown = await res.json();
    const parsed = PrismResponseSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

function getNoulScore(
  response: PrismResponse,
  key: string,
): number | null {
  const answer = response.answers[key];
  if (!answer || answer.type !== 'noul') return null;
  return answer.noul;
}

/**
 * Run calibrated System-1 checks on already quote-verified update changes.
 *
 * Guarantees:
 * - Never modifies or upgrades `verified.needsReview` (unverified/hedged/bad-polarity items).
 * - Only downgrades non-firm changes (`firm < 0.80`) to `needsReview`.
 * - Flags explicit corrections (`corr >= 0.80`) without bypassing `user_override` conflict protection.
 * - Attaches matched open question refs (`ans >= 0.75`) without an extra LLM loop.
 * - Fails safe to `verified` untouched if Prism is disabled, times out, or errors.
 */
export async function evaluateUpdateWithPrism(
  request: UpdateRequest,
  verified: UpdateResponse,
  options: PrismCallOptions,
): Promise<UpdateResponse> {
  if (verified.changes.length === 0) {
    return verified;
  }

  const openQuestions = request.context.filter((item) => item.kind === 'question');
  const prismQuestions: Record<string, PrismQuestion> = {};
  let questionCount = 0;

  const canAdd = () => questionCount < MAX_PRISM_QUESTIONS;
  const addNoul = (key: string, instructions: string) => {
    if (!canAdd()) return;
    prismQuestions[key] = { type: 'noul', instructions };
    questionCount++;
  };

  for (let i = 0; i < verified.changes.length; i++) {
    const change = verified.changes[i];
    addNoul(
      `firm_${i}`,
      `Is the candidate quote ${JSON.stringify(change.quote)} (value ${JSON.stringify(change.value)}) a firm, committed decision or fact stated by the client — NOT tentative, hedged, questioning, or hypothetical?`,
    );
    if (change.kind === 'field' && !change.correction) {
      addNoul(
        `corr_${i}`,
        `Does ${JSON.stringify(change.quote)} explicitly revise, replace, or correct a previous value for the ${change.field} field?`,
      );
    }
  }

  for (let i = 0; i < verified.changes.length; i++) {
    const change = verified.changes[i];
    if (change.kind !== 'answer' && change.kind !== 'field') continue;
    for (const q of openQuestions) {
      if (change.targets.includes(q.ref)) continue;
      addNoul(
        `ans_${i}_${q.ref}`,
        `Does the client quote ${JSON.stringify(change.quote)} directly answer the open question ${JSON.stringify(q.label)} (including minor typos, synonyms, or Hinglish equivalents)?`,
      );
    }
  }

  const state = JSON.stringify({
    message: request.entry.rawText,
    openQuestions: openQuestions.map((q) => ({ ref: q.ref, label: q.label })),
    verifiedCandidates: verified.changes.map((c, index) => ({
      index,
      kind: c.kind,
      field: c.field,
      value: c.value,
      quote: c.quote,
    })),
  });

  const response = await callSarvamPrism(state, prismQuestions, options);
  if (!response) {
    return verified;
  }

  const changes: VerifiedUpdateChange[] = [];
  const needsReview: NeedsReviewItem[] = [...verified.needsReview];

  for (let i = 0; i < verified.changes.length; i++) {
    const change = verified.changes[i];
    const firmScore = getNoulScore(response, `firm_${i}`);
    if (firmScore !== null && firmScore < PRISM_FIRM_THRESHOLD) {
      needsReview.push({
        quote: change.quote,
        reason: 'Phrasing does not appear to be a firm commitment — please confirm.',
        span: { ...change.span, kind: 'ambiguous' },
      });
      continue;
    }

    const corrScore = getNoulScore(response, `corr_${i}`);
    const correction =
      change.correction ||
      (corrScore !== null && corrScore >= PRISM_CORRECTION_THRESHOLD);

    const targets = new Set(change.targets);
    for (const q of openQuestions) {
      const matchScore = getNoulScore(response, `ans_${i}_${q.ref}`);
      if (matchScore !== null && matchScore >= PRISM_QUESTION_MATCH_THRESHOLD) {
        targets.add(q.ref);
      }
    }

    changes.push({
      ...change,
      correction,
      targets: [...targets],
    });
  }

  return {
    changes,
    needsReview,
    newMissing: verified.newMissing,
  };
}
