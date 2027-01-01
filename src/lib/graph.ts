/**
 * Deterministic flat `brief.json` serializer — pure TypeScript, zero React imports.
 *
 * Guarantees:
 * - Zero dangling ID references across spans, fields, checklist, ambiguous items,
 *   missing items, conflicts, clarifying questions, and pending conflicts.
 * - Unresolved, `needs_review`, and `ai_suggestion` items are excluded from
 *   `confirmedFieldIds` and tracked explicitly in `unresolvedItemIds`.
 * - Output is validated via `BriefExportSchema.parse()`.
 */
import {
  BriefExportSchema,
  type BriefAnalysis,
  type BriefExport,
  type ExportSource,
  type PendingConflict,
  type ProjectType,
  type ResponseSource,
  type SourceEntry,
  type TurnRecord,
  type VerificationMeta,
} from './contracts';
import { buildMaskedDisplay } from './pii';
import {
  activeGaps,
  hasNonEmptyValue,
  isConfirmedOrigin,
  isQuestionResolved,
  type ReadinessBreakdown,
} from './readiness';

export type ExportSourceMode = 'masked' | 'original';

export interface SerializeBriefInput {
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  source: ResponseSource;
  projectType: ProjectType | null;
  readinessScore: number;
  exportedAt?: string;
  // Optional additive Round 2 fields
  sources?: readonly SourceEntry[];
  sourceMode?: ExportSourceMode;
  turns?: readonly TurnRecord[];
  readinessBreakdown?: ReadinessBreakdown;
  dismissedGapIds?: readonly string[];
}

function uniqueIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids));
}

function serializeExportSources(
  sources: readonly SourceEntry[],
  mode: ExportSourceMode,
): ExportSource[] {
  return sources.map((entry) => {
    const base: ExportSource = {
      id: entry.id,
      label: entry.label,
      submittedAt: entry.submittedAt,
      charCount: entry.text.length,
      ...(entry.warning !== undefined ? { warning: entry.warning } : {}),
    };

    if (mode === 'original') {
      return { ...base, text: entry.text };
    }

    const masked = buildMaskedDisplay(entry.text, [], entry.piiEntries);
    return { ...base, text: masked.text };
  });
}

/**
 * Transform normalized workspace analysis into a flat, schema-valid `BriefExport`
 * with zero dangling references.
 */
export function serializeBriefExport(input: SerializeBriefInput): BriefExport {
  const {
    analysis,
    verificationMeta,
    source,
    projectType,
    readinessScore,
    exportedAt,
    sources: inputSources,
    sourceMode = 'masked',
    turns,
    readinessBreakdown,
    dismissedGapIds,
  } = input;

  const validSpanIds = new Set(analysis.spans.map((span) => span.id));
  const verifiedSpanIds = new Set(
    analysis.spans
      .filter((span) => span.verificationStatus !== 'unverified')
      .map((span) => span.id),
  );
  const validQuestionIds = new Set(analysis.questions.map((q) => q.id));
  const validItemIds = new Set<string>([
    ...analysis.fields.map((item) => item.id),
    ...analysis.checklist.map((item) => item.id),
    ...analysis.ambiguousItems.map((item) => item.id),
    ...analysis.missingItems.map((item) => item.id),
    ...analysis.conflicts.map((item) => item.id),
    ...analysis.questions.map((item) => item.id),
  ]);

  // Any item/gap entity ID that a clarifying question is allowed to link to
  const validGapIds = new Set<string>([
    ...analysis.missingItems.map((item) => item.id),
    ...analysis.ambiguousItems.map((item) => item.id),
    ...analysis.conflicts.map((item) => item.id),
    ...analysis.checklist.map((item) => item.id),
    ...analysis.fields.map((item) => item.id),
  ]);

  const spans = analysis.spans.map((span) => ({
    ...span,
    linkedItemIds: uniqueIds(
      span.linkedItemIds.filter((id) => validItemIds.has(id)),
    ),
  }));

  const newlyDowngradedIds: string[] = [];

  const fields = analysis.fields.map((field) => {
    const isQuote = field.origin === 'quote';
    const spanIds = uniqueIds(
      field.spanIds.filter((id) =>
        isQuote ? verifiedSpanIds.has(id) : validSpanIds.has(id),
      ),
    );
    const sourceQuestionId =
      field.sourceQuestionId && validQuestionIds.has(field.sourceQuestionId)
        ? field.sourceQuestionId
        : undefined;
    const nextField =
      sourceQuestionId !== undefined
        ? { ...field, spanIds, sourceQuestionId }
        : { ...field, spanIds };
    if (sourceQuestionId === undefined && 'sourceQuestionId' in nextField) {
      delete nextField.sourceQuestionId;
    }
    if (isQuote && spanIds.length === 0) {
      newlyDowngradedIds.push(field.id);
      return {
        ...nextField,
        origin: 'needs_review' as const,
      };
    }
    return nextField;
  });

  const checklist = analysis.checklist.map((item) => {
    const isQuote = item.origin === 'quote';
    const spanIds = uniqueIds(
      item.spanIds.filter((id) =>
        isQuote ? verifiedSpanIds.has(id) : validSpanIds.has(id),
      ),
    );
    const sourceQuestionId =
      item.sourceQuestionId && validQuestionIds.has(item.sourceQuestionId)
        ? item.sourceQuestionId
        : undefined;
    const nextItem =
      sourceQuestionId !== undefined
        ? { ...item, spanIds, sourceQuestionId }
        : { ...item, spanIds };
    if (sourceQuestionId === undefined && 'sourceQuestionId' in nextItem) {
      delete nextItem.sourceQuestionId;
    }
    if (isQuote && spanIds.length === 0) {
      newlyDowngradedIds.push(item.id);
      return {
        ...nextItem,
        origin: 'needs_review' as const,
        status: 'needs_review' as const,
      };
    }
    return nextItem;
  });

  const ambiguousItems = analysis.ambiguousItems.map((item) => {
    const isQuote = item.origin === 'quote';
    const spanId =
      item.spanId !== null && verifiedSpanIds.has(item.spanId)
        ? item.spanId
        : null;
    if (isQuote && spanId === null) {
      newlyDowngradedIds.push(item.id);
      return {
        ...item,
        spanId,
        origin: 'needs_review' as const,
      };
    }
    return {
      ...item,
      spanId,
    };
  });

  const conflicts = analysis.conflicts.map((conflict) => ({
    ...conflict,
    rawClaims: conflict.rawClaims.map((rawClaim) => ({
      ...rawClaim,
      spanId:
        rawClaim.spanId !== null && verifiedSpanIds.has(rawClaim.spanId)
          ? rawClaim.spanId
          : null,
    })),
  }));

  const questions = analysis.questions.map((question) => {
    const validOptionIds = new Set(question.options.map((opt) => opt.id));
    const hasValidSelection =
      question.selectedOptionId !== null &&
      validOptionIds.has(question.selectedOptionId);
    const hasCustomText =
      hasNonEmptyValue(question.clientResponse) ||
      question.responseStatus === 'answered_custom' ||
      question.responseStatus === 'needs_confirmation';
    const keepResolvedValue = hasValidSelection || hasCustomText;

    const nextStatus: BriefAnalysis['questions'][number]['responseStatus'] =
      question.responseStatus === 'answered_custom' ||
      question.responseStatus === 'needs_confirmation'
        ? question.responseStatus
        : hasValidSelection
          ? 'answered_option'
          : 'open';

    return {
      ...question,
      settledGapIds: question.settledGapIds?.filter((id) =>
        validGapIds.has(id),
      ),
      answerSpanIds: question.answerSpanIds?.filter((id) =>
        verifiedSpanIds.has(id),
      ),
      linkedGapIds: uniqueIds(
        question.linkedGapIds.filter((id) => validGapIds.has(id)),
      ),
      selectedOptionId: hasValidSelection ? question.selectedOptionId : null,
      resolvedValue: keepResolvedValue ? question.resolvedValue : null,
      origin: question.origin ?? 'ai_suggestion',
      isCustom: question.isCustom ?? false,
      clientResponse: question.clientResponse ?? null,
      responseStatus: nextStatus,
      respondedAt: question.respondedAt ?? null,
      dismissed: question.dismissed ?? false,
    };
  });

  const pendingConflicts: PendingConflict[] | undefined =
    analysis.pendingConflicts?.map((pc) => ({
      ...pc,
      incomingSpanId:
        pc.incomingSpanId !== null && verifiedSpanIds.has(pc.incomingSpanId)
          ? pc.incomingSpanId
          : null,
      questionIds: uniqueIds(
        pc.questionIds.filter((id) => validQuestionIds.has(id)),
      ),
      gapIds: uniqueIds(pc.gapIds.filter((id) => validGapIds.has(id))),
    }));

  const missingItems = analysis.missingItems.map((item) => ({ ...item }));

  const confirmedFieldIds = uniqueIds(
    fields
      .filter(
        (field) =>
          isConfirmedOrigin(field.origin) && hasNonEmptyValue(field.value),
      )
      .map((field) => field.id),
  );

  const pending = activeGaps(
    { ...analysis, fields, checklist, ambiguousItems, conflicts, questions },
    { dismissedGapIds },
  );
  const unresolvedItemIds = uniqueIds([
    ...fields
      .filter(
        (field) =>
          field.origin === 'needs_review' ||
          field.origin === 'ai_suggestion' ||
          !hasNonEmptyValue(field.value),
      )
      .map((field) => field.id),
    ...checklist
      .filter(
        (item) =>
          !item.excluded &&
          (item.status !== 'confirmed' ||
            item.origin === 'needs_review' ||
            item.origin === 'ai_suggestion'),
      )
      .map((item) => item.id),
    ...pending.ambiguousItems
      .filter((item) => item.origin !== 'user_override')
      .map((item) => item.id),
    ...pending.missingItems.map((item) => item.id),
    ...pending.conflicts.map((item) => item.id),
  ]);

  const openQuestionIds = uniqueIds(
    pending.questions
      .filter(
        (question) => !question.dismissed && !isQuestionResolved(question),
      )
      .map((question) => question.id),
  );

  const exportPayload: BriefExport = {
    schemaVersion: '1.0',
    exportedAt: exportedAt ?? new Date().toISOString(),
    source,
    projectType: projectType ?? analysis.detectedProjectType,
    readinessScore,
    isProjectRequest: analysis.isProjectRequest,
    spans,
    fields,
    checklist,
    missingItems,
    ambiguousItems,
    questions,
    conflicts,
    confirmedFieldIds,
    unresolvedItemIds,
    openQuestionIds,
    verificationMeta: {
      ...verificationMeta,
      downgradedItemIds: uniqueIds(
        [...verificationMeta.downgradedItemIds, ...newlyDowngradedIds].filter(
          (id) => validItemIds.has(id),
        ),
      ),
    },
    ...(inputSources
      ? { sources: serializeExportSources(inputSources, sourceMode) }
      : {}),
    ...(turns ? { turns: turns.map((t) => ({ ...t })) } : {}),
    ...(pendingConflicts !== undefined ? { pendingConflicts } : {}),
    ...(readinessBreakdown ? { readinessBreakdown: { ...readinessBreakdown } } : {}),
  };

  return BriefExportSchema.parse(exportPayload);
}

export interface KnowledgeGraphSummary {
  totalNodes: number;
  totalEdges: number;
  spans: number;
  verifiedSpans: number;
  unverifiedSpans: number;
  fields: number;
  checklist: number;
  excludedChecklist: number;
  missing: number;
  ambiguous: number;
  conflicts: number;
  pendingConflicts: number;
  questions: number;
  answeredQuestions: number;
}

/**
 * Compute deterministic node & edge counts for the Round 3 Knowledge Graph
 * preview graphic using the exact same ID graph serialized in `brief.json`.
 */
export function computeKnowledgeGraphSummary(
  analysis: BriefAnalysis,
): KnowledgeGraphSummary {
  const verifiedSpans = analysis.spans.filter(
    (s) => s.verificationStatus !== 'unverified',
  ).length;
  const unverifiedSpans = analysis.spans.length - verifiedSpans;
  const excludedChecklist = analysis.checklist.filter((c) => c.excluded).length;
  const pendingConflicts = analysis.pendingConflicts?.length ?? 0;
  const activeQuestions = analysis.questions.filter((q) => !q.dismissed);
  const answeredQuestions = activeQuestions.filter(isQuestionResolved).length;

  const validSpanIds = new Set(analysis.spans.map((s) => s.id));
  const validQuestionIds = new Set(activeQuestions.map((q) => q.id));
  const validGapIds = new Set<string>([
    ...analysis.missingItems.map((m) => m.id),
    ...analysis.ambiguousItems.map((a) => a.id),
    ...analysis.conflicts.map((c) => c.id),
    ...analysis.checklist.map((c) => c.id),
    ...analysis.fields.map((f) => f.id),
  ]);

  let edges = 0;
  for (const field of analysis.fields) {
    edges += new Set(field.spanIds.filter((id) => validSpanIds.has(id))).size;
    if (field.sourceQuestionId && validQuestionIds.has(field.sourceQuestionId)) {
      edges += 1;
    }
  }
  for (const item of analysis.checklist) {
    edges += new Set(item.spanIds.filter((id) => validSpanIds.has(id))).size;
    if (item.sourceQuestionId && validQuestionIds.has(item.sourceQuestionId)) {
      edges += 1;
    }
  }
  for (const amb of analysis.ambiguousItems) {
    if (amb.spanId && validSpanIds.has(amb.spanId)) edges += 1;
  }
  for (const conflict of analysis.conflicts) {
    for (const claim of conflict.rawClaims) {
      if (claim.spanId && validSpanIds.has(claim.spanId)) edges += 1;
    }
  }
  for (const question of activeQuestions) {
    edges += new Set(question.linkedGapIds.filter((id) => validGapIds.has(id)))
      .size;
  }

  const totalNodes =
    analysis.spans.length +
    analysis.fields.length +
    analysis.checklist.length +
    analysis.missingItems.length +
    analysis.ambiguousItems.length +
    analysis.conflicts.length +
    pendingConflicts +
    activeQuestions.length;

  return {
    totalNodes,
    totalEdges: edges,
    spans: analysis.spans.length,
    verifiedSpans,
    unverifiedSpans,
    fields: analysis.fields.length,
    checklist: analysis.checklist.length,
    excludedChecklist,
    missing: analysis.missingItems.length,
    ambiguous: analysis.ambiguousItems.length,
    conflicts: analysis.conflicts.length,
    pendingConflicts,
    questions: activeQuestions.length,
    answeredQuestions,
  };
}
