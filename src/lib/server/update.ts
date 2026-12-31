/**
 * Server-side multi-turn update extraction & Prism verification pipeline (`POST /api/update`).
 *
 * Server-only: never import from client components.
 * Budget split: <= 18s extraction + <= 1.5s Prism (max 1 targeted retry on `missed_info >= 0.75`
 * ONLY when >= 8s budget remains).
 * Verifies every quote strictly against THIS new message only.
 */
import {
  PHASE_A_SARVAM_FALLBACK_MS,
  PRISM_TIMEOUT_MS,
  SERVER_BUDGET_MS,
  UPDATE_EXTRACTION_BUDGET_MS,
} from '@/lib/constants';
import {
  UpdateExtractionSchema,
  UpdateResponseSchema,
  type AmbiguousItem,
  type BriefField,
  type ChecklistItem,
  type ConflictItem,
  type PhaseAExtraction,
  type PrismFlags,
  type SourceWarning,
  type Span,
  type UpdateAnswerVerdict,
  type UpdateExclusionDelta,
  type UpdateExtraction,
  type UpdateRequest,
  type UpdateResponse,
} from '@/lib/contracts';
import { verifyExtraction } from '@/lib/verifier';
import { getServerEnv, type ServerEnv } from './env';
import {
  extractWithAdaption,
  type AdaptionCallInput,
} from './llm-adaption';
import {
  extractWithSarvam,
  type SarvamCallInput,
} from './llm-sarvam';
import {
  applyCurrencyExplicitFlag,
  makeUniqueId,
  mergeVerifiedAdditions,
  MIN_MISSED_INFO_RETRY_REMAINING_MS,
  normalizeIdList,
  normalizeNullableId,
  PipelineError,
  runExtraction,
  sanitizeVerifiedFields,
} from './pipeline';
import {
  buildUpdateMissedInfoRetryMessage,
  buildUpdateUserMessage,
  UPDATE_SYSTEM_PROMPT,
} from './prompts';
import { evaluateUpdatePrism } from './sarvam-prism';

export interface UpdatePipelineDeps {
  env?: ServerEnv;
  now?: () => number;
  signal?: AbortSignal;
  callSarvamUpdate?: (input: SarvamCallInput) => Promise<UpdateExtraction>;
  callAdaptionUpdate?: (input: AdaptionCallInput) => Promise<UpdateExtraction>;
  evaluateUpdatePrism?: typeof evaluateUpdatePrism;
}

function defaultSarvamUpdate(input: SarvamCallInput): Promise<UpdateExtraction> {
  return extractWithSarvam(
    input,
    UpdateExtractionSchema,
    'briefready_update_extraction',
  );
}

function defaultAdaptionUpdate(
  input: AdaptionCallInput,
): Promise<UpdateExtraction> {
  return extractWithAdaption(
    input,
    UpdateExtractionSchema,
    'briefready_update_extraction',
  );
}

function normalizeUpdateExtraction(raw: UpdateExtraction): UpdateExtraction {
  const usedSpanIds = new Set<string>();
  const spans = raw.spans
    .filter((s) => s.id.trim().length > 0 && s.quote.trim().length > 0)
    .map((s) => ({
      ...s,
      id: makeUniqueId(s.id, usedSpanIds),
      offsetHint:
        s.offsetHint !== null && Number.isFinite(s.offsetHint) && s.offsetHint >= 0
          ? Math.floor(s.offsetHint)
          : null,
      linkedItemIds: normalizeIdList(s.linkedItemIds),
    }));

  const usedEntityIds = new Set<string>();
  const fields = raw.fields
    .filter((f) => f.id.trim().length > 0 && f.label.trim().length > 0)
    .map((f) => ({
      ...f,
      id: makeUniqueId(f.id, usedEntityIds),
      label: f.label.trim(),
      value: f.value !== null && f.value.trim().length === 0 ? null : f.value,
      spanIds: normalizeIdList(f.spanIds),
      currencyConfirmed:
        typeof f.currencyConfirmed === 'boolean' ? f.currencyConfirmed : null,
    }));

  const checklist = raw.checklist
    .filter(
      (c) =>
        c.id.trim().length > 0 &&
        c.label.trim().length > 0 &&
        c.category.trim().length > 0,
    )
    .map((c) => ({
      ...c,
      id: makeUniqueId(c.id, usedEntityIds),
      label: c.label.trim(),
      category: c.category.trim(),
      spanIds: normalizeIdList(c.spanIds),
    }));

  const exclusions = raw.exclusions
    .filter((e) => e.targetLabel.trim().length > 0)
    .map((e) => ({
      targetLabel: e.targetLabel.trim(),
      matchedChecklistId: normalizeNullableId(e.matchedChecklistId),
      reason: e.reason.trim() || 'Excluded by client follow-up.',
      spanId: normalizeNullableId(e.spanId),
    }));

  const answerCandidates = raw.answerCandidates
    .filter((a) => a.questionId.trim().length > 0 && a.value.trim().length > 0)
    .map((a) => ({
      questionId: a.questionId.trim(),
      optionId: normalizeNullableId(a.optionId),
      value: a.value.trim(),
      confidence: a.confidence,
      spanId: normalizeNullableId(a.spanId),
    }));

  const ambiguousItems = raw.ambiguousItems
    .filter((a) => a.id.trim().length > 0 && a.term.trim().length > 0)
    .map((a) => ({
      ...a,
      id: makeUniqueId(a.id, usedEntityIds),
      term: a.term.trim(),
      reason: a.reason.trim() || 'Wording is ambiguous and needs clarification.',
      spanId: normalizeNullableId(a.spanId),
    }));

  const conflicts = raw.conflicts
    .filter(
      (cf) =>
        cf.id.trim().length > 0 &&
        cf.title.trim().length > 0 &&
        cf.summary.trim().length > 0,
    )
    .map((cf) => ({
      ...cf,
      id: makeUniqueId(cf.id, usedEntityIds),
      title: cf.title.trim(),
      summary: cf.summary.trim(),
      rawClaims: cf.rawClaims
        .filter((rc) => rc.claim.trim().length > 0)
        .map((rc) => ({
          claim: rc.claim.trim(),
          spanId: normalizeNullableId(rc.spanId),
        })),
    }));

  return {
    spans,
    fields,
    checklist,
    exclusions,
    answerCandidates,
    ambiguousItems,
    conflicts,
  };
}

function toPhaseAWrapper(raw: UpdateExtraction): PhaseAExtraction {
  return {
    isProjectRequest: true,
    detectedProjectType: null,
    spans: raw.spans,
    ambiguousItems: raw.ambiguousItems,
    missingItems: [],
    fields: raw.fields,
    checklist: raw.checklist,
    conflicts: raw.conflicts,
  };
}

function stampSourceId(spans: readonly Span[], sourceId: string): Span[] {
  return spans.map((s) => ({ ...s, sourceId }));
}

function verifyExclusions(
  rawExclusions: UpdateExtraction['exclusions'],
  verifiedSpanIds: ReadonlySet<string>,
  validChecklistIds: ReadonlySet<string>,
): UpdateExclusionDelta[] {
  return rawExclusions.map((excl) => {
    const spanVerified =
      excl.spanId !== null && verifiedSpanIds.has(excl.spanId);
    const matchedChecklistId =
      excl.matchedChecklistId && validChecklistIds.has(excl.matchedChecklistId)
        ? excl.matchedChecklistId
        : null;
    return {
      targetLabel: excl.targetLabel,
      matchedChecklistId,
      reason: excl.reason,
      spanId: excl.spanId,
      origin: spanVerified ? 'quote' : 'needs_review',
    };
  });
}

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function mergeUpdateExtras(
  baseExclusions: readonly UpdateExclusionDelta[],
  retryExclusions: readonly UpdateExclusionDelta[],
  baseCandidates: readonly UpdateExtraction['answerCandidates'][number][],
  retryCandidates: readonly UpdateExtraction['answerCandidates'][number][],
): {
  exclusions: UpdateExclusionDelta[];
  answerCandidates: UpdateExtraction['answerCandidates'];
  addedExtras: number;
} {
  const exclusions = [...baseExclusions];
  const seenExcl = new Set(exclusions.map((e) => normKey(e.targetLabel)));
  let addedExtras = 0;
  for (const e of retryExclusions) {
    if (e.origin !== 'quote') continue;
    const key = normKey(e.targetLabel);
    if (seenExcl.has(key)) continue;
    seenExcl.add(key);
    exclusions.push(e);
    addedExtras++;
  }

  const answerCandidates = [...baseCandidates];
  const seenCandQ = new Set(answerCandidates.map((c) => c.questionId));
  for (const c of retryCandidates) {
    if (seenCandQ.has(c.questionId)) continue;
    seenCandQ.add(c.questionId);
    answerCandidates.push(c);
    addedExtras++;
  }

  return { exclusions, answerCandidates, addedExtras };
}

/**
 * Extract, verify (strictly against this message only), and Prism-gate follow-up updates.
 */
export async function runUpdatePipeline(
  request: UpdateRequest,
  deps?: UpdatePipelineDeps,
): Promise<UpdateResponse> {
  const env = deps?.env ?? getServerEnv();
  const now = deps?.now ?? Date.now;
  const signal = deps?.signal;
  const callSarvamUpdate = deps?.callSarvamUpdate ?? defaultSarvamUpdate;
  const callAdaptionUpdate = deps?.callAdaptionUpdate ?? defaultAdaptionUpdate;
  const runPrism = deps?.evaluateUpdatePrism ?? evaluateUpdatePrism;

  const startMs = now();
  const totalDeadline = startMs + SERVER_BUDGET_MS;
  const extractionDeadline = Math.min(
    totalDeadline,
    startMs + UPDATE_EXTRACTION_BUDGET_MS,
  );

  const extraction = await runExtraction<UpdateExtraction>({
    env,
    now,
    signal,
    phaseADeadline: extractionDeadline,
    phase: 'update',
    systemPrompt: UPDATE_SYSTEM_PROMPT,
    userMessage: buildUpdateUserMessage(request),
    sarvamPhaseA: callSarvamUpdate,
    adaptionPhaseA: callAdaptionUpdate,
    normalize: normalizeUpdateExtraction,
    unusable: () => false, // Short replies may legitimately yield empty or partial deltas.
  });

  // Verify quotes strictly against THIS new message only.
  const verified = verifyExtraction(toPhaseAWrapper(extraction), request.rawText);
  let spans = stampSourceId(verified.analysis.spans, request.sourceId);
  let fields: BriefField[] = sanitizeVerifiedFields(verified.analysis.fields);
  let checklist: ChecklistItem[] = verified.analysis.checklist;
  let ambiguousItems: AmbiguousItem[] = verified.analysis.ambiguousItems;
  let conflicts: ConflictItem[] = verified.analysis.conflicts;
  let answerCandidates = extraction.answerCandidates;
  let verificationMeta = verified.verificationMeta;

  const validChecklistIds = new Set(request.existingChecklist.map((c) => c.id));
  const openQuestionById = new Map(request.openQuestions.map((q) => [q.id, q]));

  let verifiedSpanIds = new Set(
    spans
      .filter((s) => s.verificationStatus !== 'unverified')
      .map((s) => s.id),
  );
  let exclusions = verifyExclusions(
    extraction.exclusions,
    verifiedSpanIds,
    validChecklistIds,
  );

  // Batch sarvam-prism decision check (<= 1.5s, strictly fail-safe).
  const budgetQuotes = fields
    .filter((f) => f.key === 'budget')
    .flatMap((f) =>
      f.spanIds
        .map((id) => spans.find((s) => s.id === id)?.quote ?? null)
        .filter((q): q is string => typeof q === 'string'),
    );

  const prismCandidates = answerCandidates
    .filter((cand) => openQuestionById.has(cand.questionId))
    .map((cand, idx) => ({
      id: `${cand.questionId}_${idx}`,
      candIndex: idx,
      questionPrompt: openQuestionById.get(cand.questionId)!.prompt,
      candidateValue: cand.value,
      quote:
        (cand.spanId
          ? spans.find((s) => s.id === cand.spanId)?.quote
          : null) ?? cand.value,
    }));

  const prismTimeoutMs = Math.min(
    PRISM_TIMEOUT_MS,
    Math.max(0, totalDeadline - now()),
  );
  const prism = await runPrism({
    maskedMessage: request.rawText,
    extractedSummary: {
      fields: fields.map((f) => ({ key: f.key, value: f.value })),
      checklist: checklist.map((c) => ({ label: c.label, excluded: c.excluded })),
      exclusions: exclusions.map((e) => e.targetLabel),
      ambiguousTerms: ambiguousItems.map((a) => a.term),
    },
    budgetQuotes,
    answerCandidates: prismCandidates.map((pc) => ({
      id: pc.id,
      questionPrompt: pc.questionPrompt,
      candidateValue: pc.candidateValue,
      quote: pc.quote,
    })),
    hasFieldUpdates: fields.length > 0,
    apiKey: env.sarvamApiKey,
    model: env.sarvamPrismModel,
    timeoutMs: prismTimeoutMs,
    signal,
  });

  const prismFlags: PrismFlags = {
    available: prism.available,
    missedInfo: prism.missedInfoFlagged,
    missedInfoScore: prism.missedInfoScore,
    currencyExplicit: prism.currencyExplicit,
    retriedForMissedInfo: false,
    tentativeSpanIds: [],
    correctionSpanIds: [],
  };

  let sourceWarning: SourceWarning | null = null;

  // Negative currency_explicit -> NO retry; keep (currency TBC)
  fields = applyCurrencyExplicitFlag(fields, prism.currencyExplicit);

  // missed_info >= 0.75 -> max 1 targeted retry ONLY if >= 8s budget remains
  if (prism.missedInfoFlagged) {
    const remainingMs = totalDeadline - now();
    if (remainingMs >= MIN_MISSED_INFO_RETRY_REMAINING_MS && !signal?.aborted) {
      prismFlags.retriedForMissedInfo = true;
      const retryDeadline = Math.min(
        totalDeadline - PRISM_TIMEOUT_MS,
        now() + PHASE_A_SARVAM_FALLBACK_MS,
      );
      try {
        const retryExtraction = await runExtraction<UpdateExtraction>({
          env,
          now,
          signal,
          phaseADeadline: retryDeadline,
          phase: 'update',
          systemPrompt: UPDATE_SYSTEM_PROMPT,
          userMessage: buildUpdateMissedInfoRetryMessage(request, {
            fields: fields.map((f) => ({ key: f.key, value: f.value })),
            checklist: checklist.map((c) => ({ label: c.label })),
            exclusions: exclusions.map((e) => e.targetLabel),
            ambiguousTerms: ambiguousItems.map((a) => a.term),
          }),
          sarvamPhaseA: callSarvamUpdate,
          adaptionPhaseA: callAdaptionUpdate,
          normalize: normalizeUpdateExtraction,
          unusable: () => false,
        });

        const retryVerified = verifyExtraction(
          toPhaseAWrapper(retryExtraction),
          request.rawText,
        );
        const retrySpans = stampSourceId(
          retryVerified.analysis.spans,
          request.sourceId,
        );
        const retryVerifiedSpanIds = new Set(
          retrySpans
            .filter((s) => s.verificationStatus !== 'unverified')
            .map((s) => s.id),
        );
        const retryExclusions = verifyExclusions(
          retryExtraction.exclusions,
          retryVerifiedSpanIds,
          validChecklistIds,
        );

        const merged = mergeVerifiedAdditions(
          { spans, fields, checklist, ambiguousItems, conflicts },
          {
            spans: retrySpans,
            fields: sanitizeVerifiedFields(retryVerified.analysis.fields),
            checklist: retryVerified.analysis.checklist,
            ambiguousItems: retryVerified.analysis.ambiguousItems,
            conflicts: retryVerified.analysis.conflicts,
          },
        );
        const remappedRetryExclusions = retryExclusions.map((excl) => ({
          ...excl,
          spanId:
            excl.spanId !== null
              ? (merged.retrySpanIdMap.get(excl.spanId) ?? null)
              : null,
        }));
        const remappedRetryCandidates = retryExtraction.answerCandidates.map(
          (cand) => ({
            ...cand,
            spanId:
              cand.spanId !== null
                ? (merged.retrySpanIdMap.get(cand.spanId) ?? null)
                : null,
          }),
        );
        const extras = mergeUpdateExtras(
          exclusions,
          remappedRetryExclusions,
          answerCandidates,
          remappedRetryCandidates,
        );

        spans = merged.spans;
        fields = applyCurrencyExplicitFlag(merged.fields, prism.currencyExplicit);
        checklist = merged.checklist;
        ambiguousItems = merged.ambiguousItems;
        conflicts = merged.conflicts;
        exclusions = extras.exclusions;
        answerCandidates = extras.answerCandidates;

        verifiedSpanIds = new Set(
          spans
            .filter((s) => s.verificationStatus !== 'unverified')
            .map((s) => s.id),
        );

        const totalAdded = merged.addedCount + extras.addedExtras;
        if (totalAdded === 0) {
          sourceWarning = {
            kind: 'missed_info',
            message:
              'Some details in this follow-up message may not have been extracted. Please review it.',
            dismissed: false,
          };
        }

        verificationMeta = {
          ...verificationMeta,
          totalSpans: spans.length,
          exactCount: spans.filter((s) => s.verificationStatus === 'exact').length,
          normalizedCount: spans.filter(
            (s) => s.verificationStatus === 'normalized',
          ).length,
          unverifiedCount: spans.filter(
            (s) => s.verificationStatus === 'unverified',
          ).length,
        };
      } catch {
        // Keep attempt-1 verified results intact on retry failure.
        sourceWarning = {
          kind: 'missed_info',
          message:
            'Some details in this follow-up message may not have been extracted. Please review it.',
          dismissed: false,
        };
      }
    } else {
      sourceWarning = {
        kind: 'missed_info',
        message:
          'Some details in this follow-up message may not have been extracted (tight time budget). Please review it.',
        dismissed: false,
      };
    }
  }

  // Flag tentative wording (firm === false) -> NO retry; downgrade fields & mark tentativeSpanIds
  if (prism.firm === false) {
    for (const s of spans) {
      if (s.verificationStatus !== 'unverified' && s.kind === 'fact') {
        prismFlags.tentativeSpanIds.push(s.id);
      }
    }
    fields = fields.map((f) =>
      f.origin === 'quote' ? { ...f, origin: 'needs_review' } : f,
    );
  }

  // Track unambiguous corrections (correction === true)
  if (prism.correction === true) {
    for (const s of spans) {
      if (s.verificationStatus !== 'unverified') {
        prismFlags.correctionSpanIds.push(s.id);
      }
    }
  }

  // Build answer verdicts strictly respecting verifier + Prism flags (NO retry on negative).
  const candidateFlagByIndex = new Map(
    prismCandidates.map((pc) => [pc.candIndex, prism.candidateFlags[pc.id]]),
  );

  const answerVerdicts: UpdateAnswerVerdict[] = answerCandidates.map(
    (cand, idx) => {
      const question = openQuestionById.get(cand.questionId);
      if (!question) {
        return {
          questionId: cand.questionId,
          optionId: null,
          value: cand.value,
          spanId: cand.spanId,
          verdict: 'rejected',
          isCorrection: false,
          note: 'Unknown question target.',
        };
      }

      const validOptionId =
        cand.optionId &&
        question.options.some((opt) => opt.id === cand.optionId)
          ? cand.optionId
          : null;
      const spanVerified =
        cand.spanId !== null && verifiedSpanIds.has(cand.spanId);
      const flags = candidateFlagByIndex.get(idx);

      if (!spanVerified) {
        return {
          questionId: cand.questionId,
          optionId: validOptionId,
          value: cand.value,
          spanId: cand.spanId,
          verdict: 'rejected',
          isCorrection: false,
          note: 'Quote could not be verified in this message.',
        };
      }

      if (flags?.answersQuestion === false) {
        return {
          questionId: cand.questionId,
          optionId: validOptionId,
          value: cand.value,
          spanId: cand.spanId,
          verdict: 'rejected',
          isCorrection: flags.correction === true,
          note: 'Message did not directly answer this question.',
        };
      }

      if (cand.confidence === 'low' || prism.firm === false) {
        return {
          questionId: cand.questionId,
          optionId: validOptionId,
          value: cand.value,
          spanId: cand.spanId,
          verdict: 'needs_confirmation',
          isCorrection: prism.correction === true,
          note: 'Client wording sounded tentative — confirm before committing.',
        };
      }

      return {
        questionId: cand.questionId,
        optionId: validOptionId,
        value: cand.value,
        spanId: cand.spanId,
        verdict: 'accepted',
        isCorrection: prism.correction === true,
        note: null,
      };
    },
  );

  // Flag unverified spans sourceWarning if nothing else warned.
  if (!sourceWarning && verificationMeta.unverifiedCount > 0) {
    sourceWarning = {
      kind: 'unverified',
      message: `${verificationMeta.unverifiedCount} quote(s) could not be verified in this message and were marked Unverified.`,
      dismissed: false,
    };
  }

  const parsed = UpdateResponseSchema.safeParse({
    sourceId: request.sourceId,
    spans,
    fields,
    checklist,
    exclusions,
    ambiguousItems,
    conflicts,
    answerVerdicts,
    prismFlags,
    sourceWarning,
    verificationMeta,
    source: 'live',
  });

  if (!parsed.success) {
    throw new PipelineError(502, {
      error: 'The update model returned an unusable response. Please retry.',
      code: 'bad_output',
      retryable: true,
      phase: 'update',
    });
  }

  return parsed.data;
}
