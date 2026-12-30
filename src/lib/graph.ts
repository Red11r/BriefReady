/**
 * Deterministic flat `brief.json` serializer — pure TypeScript, zero React imports.
 *
 * Guarantees:
 * - Zero dangling ID references across spans, fields, checklist, ambiguous items,
 *   missing items, conflicts, and clarifying questions.
 * - Unresolved, `needs_review`, and `ai_suggestion` items are excluded from
 *   `confirmedFieldIds` and tracked explicitly in `unresolvedItemIds`.
 * - Output is validated via `BriefExportSchema.parse()`.
 */
import {
  BriefExportSchema,
  type BriefAnalysis,
  type BriefExport,
  type ProjectType,
  type ResponseSource,
  type VerificationMeta,
} from './contracts';
import { hasNonEmptyValue, isConfirmedOrigin } from './readiness';

export interface SerializeBriefInput {
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  source: ResponseSource;
  projectType: ProjectType | null;
  readinessScore: number;
  exportedAt?: string;
}

function uniqueIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids));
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
  } = input;

  const validSpanIds = new Set(analysis.spans.map((span) => span.id));
  const verifiedSpanIds = new Set(
    analysis.spans
      .filter((span) => span.verificationStatus !== 'unverified')
      .map((span) => span.id),
  );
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
    if (isQuote && spanIds.length === 0) {
      newlyDowngradedIds.push(field.id);
      return {
        ...field,
        origin: 'needs_review' as const,
        spanIds,
      };
    }
    return {
      ...field,
      spanIds,
    };
  });

  const checklist = analysis.checklist.map((item) => {
    const isQuote = item.origin === 'quote';
    const spanIds = uniqueIds(
      item.spanIds.filter((id) =>
        isQuote ? verifiedSpanIds.has(id) : validSpanIds.has(id),
      ),
    );
    if (isQuote && spanIds.length === 0) {
      newlyDowngradedIds.push(item.id);
      return {
        ...item,
        origin: 'needs_review' as const,
        status: 'needs_review' as const,
        spanIds,
      };
    }
    return {
      ...item,
      spanIds,
    };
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
    return {
      ...question,
      linkedGapIds: uniqueIds(
        question.linkedGapIds.filter((id) => validGapIds.has(id)),
      ),
      selectedOptionId: hasValidSelection ? question.selectedOptionId : null,
      resolvedValue: hasValidSelection ? question.resolvedValue : null,
    };
  });

  const missingItems = analysis.missingItems.map((item) => ({ ...item }));

  const confirmedFieldIds = uniqueIds(
    fields
      .filter(
        (field) =>
          isConfirmedOrigin(field.origin) && hasNonEmptyValue(field.value),
      )
      .map((field) => field.id),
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
          item.status !== 'confirmed' ||
          item.origin === 'needs_review' ||
          item.origin === 'ai_suggestion',
      )
      .map((item) => item.id),
    ...ambiguousItems
      .filter((item) => item.origin !== 'user_override')
      .map((item) => item.id),
    ...missingItems.map((item) => item.id),
    ...conflicts.map((item) => item.id),
  ]);

  const openQuestionIds = uniqueIds(
    questions
      .filter((question) => question.selectedOptionId === null)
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
  };

  return BriefExportSchema.parse(exportPayload);
}
