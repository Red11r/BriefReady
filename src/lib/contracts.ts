/**
 * BriefReady frozen contracts (Zod v4) — pure TypeScript, zero React imports.
 *
 * Uses native `z.toJSONSchema()` (no `zod-to-json-schema`).
 * Cross-provider strict schemas (`PhaseAExtractionSchema`, `PhaseBQuestionsSchema`,
 * `UpdateExtractionSchema`) keep every field required (`.nullable()`, never
 * `.optional()`), avoid `z.date()` / `z.map()` / `z.set()`, and set
 * `additionalProperties: false` on every object node via `toStrictJsonSchema()`.
 */
import { z } from 'zod';
import {
  MAX_BRIEF_CHARS,
  MAX_MASKED_BRIEF_CHARS,
  MAX_PII_COUNT,
  MAX_PII_PLACEHOLDER_EXPANSION,
  ORIGINS,
  PROJECT_TYPES,
  countPiiPlaceholders,
} from './constants';

// ---------------------------------------------------------------------------
// Core Enums
// ---------------------------------------------------------------------------

export const OriginSchema = z.enum(ORIGINS);
export type Origin = z.infer<typeof OriginSchema>;

export const LlmOriginSchema = z.enum(['quote', 'ai_suggestion', 'needs_review']);

export const ProjectTypeSchema = z.enum(PROJECT_TYPES);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const ResponseSourceSchema = z.enum(['live', 'fallback']);
export type ResponseSource = z.infer<typeof ResponseSourceSchema>;

export const PhaseBStatusSchema = z.enum(['ok', 'skipped', 'failed']);
export type PhaseBStatus = z.infer<typeof PhaseBStatusSchema>;

export const QuestionsLoopStatusSchema = z.enum(['open', 'ready']);
export type QuestionsLoopStatus = z.infer<typeof QuestionsLoopStatusSchema>;

export const WorkspaceLoopStatusSchema = z.enum([
  'idle',
  'generating_questions',
  'open',
  'ready',
  'error',
]);
export type WorkspaceLoopStatus = z.infer<typeof WorkspaceLoopStatusSchema>;

export const SeveritySchema = z.enum(['info', 'warning', 'blocker']);
export type Severity = z.infer<typeof SeveritySchema>;

export const SpanKindSchema = z.enum(['fact', 'ambiguous', 'clash']);
export type SpanKind = z.infer<typeof SpanKindSchema>;

export const VerificationStatusSchema = z.enum(['exact', 'normalized', 'unverified']);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const FieldKeySchema = z.enum([
  'goal',
  'audience',
  'platform',
  'deliverables',
  'budget',
  'timeline',
  'tech_stack',
  'constraints',
]);
export type FieldKey = z.infer<typeof FieldKeySchema>;

export const ChecklistStatusSchema = z.enum(['confirmed', 'tbc', 'needs_review']);
export type ChecklistStatus = z.infer<typeof ChecklistStatusSchema>;

export const QuestionOptionLabelSchema = z.enum(['A', 'B', 'C']);
export type QuestionOptionLabel = z.infer<typeof QuestionOptionLabelSchema>;

export const QuestionKindSchema = z.enum([
  'missing',
  'ambiguous',
  'clash',
  'currency',
  'followup',
]);
export type QuestionKind = z.infer<typeof QuestionKindSchema>;

export const ConflictTypeSchema = z.enum([
  'budget_vs_scope',
  'timeline_vs_scope',
  'platform_vs_constraint',
  'other',
]);
export type ConflictType = z.infer<typeof ConflictTypeSchema>;

export const SourceWarningKindSchema = z.enum(['missed_info', 'unverified']);
export type SourceWarningKind = z.infer<typeof SourceWarningKindSchema>;

// ---------------------------------------------------------------------------
// Source Entry, PII Metadata & Turn Schemas
// ---------------------------------------------------------------------------

export const PiiKindSchema = z.enum(['email', 'phone', 'url', 'name']);

export const PiiEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: PiiKindSchema,
    placeholder: z.string().min(1),
    original: z.string(),
    origStart: z.number().int().nonnegative(),
    origEnd: z.number().int().nonnegative(),
    maskedStart: z.number().int().nonnegative(),
    maskedEnd: z.number().int().nonnegative(),
  })
  .refine((e) => e.origEnd >= e.origStart && e.maskedEnd >= e.maskedStart, {
    message: 'PII entry end offset must be >= start offset.',
  });

export const SourceWarningSchema = z.object({
  kind: SourceWarningKindSchema,
  message: z.string().min(1),
  dismissed: z.boolean(),
});
export type SourceWarning = z.infer<typeof SourceWarningSchema>;

export const SourceEntrySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  text: z.string().max(MAX_BRIEF_CHARS),
  submittedAt: z.string().min(1),
  piiEntries: z.array(PiiEntrySchema),
  warning: SourceWarningSchema.nullable().optional(),
});
export type SourceEntry = z.infer<typeof SourceEntrySchema>;

export const TurnRecordSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1).nullable(),
  submittedAt: z.string().min(1),
  summary: z.string().min(1),
  appliedOptionCount: z.number().int().nonnegative(),
  addedFactsCount: z.number().int().nonnegative(),
  pendingConflictCount: z.number().int().nonnegative(),
  answeredQuestionIds: z.array(z.string().min(1)),
});
export type TurnRecord = z.infer<typeof TurnRecordSchema>;

export const CopiedQuestionSnapshotItemSchema = z.object({
  questionId: z.string().min(1),
  index: z.number().int().positive(),
  options: z.array(
    z.object({
      optionId: z.string().min(1),
      label: QuestionOptionLabelSchema,
      text: z.string().min(1),
    }),
  ),
});
export type CopiedQuestionSnapshotItem = z.infer<
  typeof CopiedQuestionSnapshotItemSchema
>;

export const CopiedQuestionsSnapshotSchema = z.object({
  copiedAt: z.string().min(1),
  items: z.array(CopiedQuestionSnapshotItemSchema),
});
export type CopiedQuestionsSnapshot = z.infer<
  typeof CopiedQuestionsSnapshotSchema
>;

// ---------------------------------------------------------------------------
// Brief Analysis Domain Schemas
// ---------------------------------------------------------------------------

export const SpanSchema = z.object({
  sourceId: z.string().optional(),
  id: z.string().min(1),
  quote: z.string().min(1),
  start: z.number().int().nonnegative().nullable(),
  end: z.number().int().nonnegative().nullable(),
  offsetHint: z.number().int().nonnegative().nullable(),
  kind: SpanKindSchema,
  linkedItemIds: z.array(z.string().min(1)),
  verificationStatus: VerificationStatusSchema,
});
export type Span = z.infer<typeof SpanSchema>;

export const AmbiguousItemSchema = z.object({
  id: z.string().min(1),
  term: z.string().min(1),
  reason: z.string().min(1),
  spanId: z.string().min(1).nullable(),
  origin: OriginSchema,
});
export type AmbiguousItem = z.infer<typeof AmbiguousItemSchema>;

export const MissingItemSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  label: z.string().min(1),
  reason: z.string().min(1),
  severity: SeveritySchema,
});
export type MissingItem = z.infer<typeof MissingItemSchema>;

export const BriefFieldSchema = z.object({
  id: z.string().min(1),
  key: FieldKeySchema,
  label: z.string().min(1),
  value: z.string().nullable(),
  origin: OriginSchema,
  spanIds: z.array(z.string().min(1)),
  currencyConfirmed: z.boolean().optional(),
  sourceQuestionId: z.string().min(1).optional(),
});
export type BriefField = z.infer<typeof BriefFieldSchema>;

export const ChecklistItemSchema = z.object({
  excluded: z.boolean().optional(),
  id: z.string().min(1),
  label: z.string().min(1),
  category: z.string().min(1),
  origin: OriginSchema,
  spanIds: z.array(z.string().min(1)),
  status: ChecklistStatusSchema,
  sourceQuestionId: z.string().min(1).optional(),
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

export const OptionEffectActionSchema = z.enum([
  'set',
  'set_field',
  'set_currency',
  'include',
  'include_checklist',
  'exclude',
  'exclude_checklist',
  'answer',
]);
export type OptionEffectAction = z.infer<typeof OptionEffectActionSchema>;

export const OptionEffectSchema = z.object({
  target: z.string().min(1),
  action: OptionEffectActionSchema,
  value: z.string(),
});
export type OptionEffect = z.infer<typeof OptionEffectSchema>;

export const QuestionOptionSchema = z.object({
  effects: z.array(OptionEffectSchema).optional(),
  id: z.string().min(1),
  label: QuestionOptionLabelSchema,
  text: z.string().min(1),
  // Optional for backward compatibility with legacy sessions & fixtures.
  impact: z.string().min(1).optional(),
});
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

export const QuestionOriginSchema = z.enum(['ai_suggestion', 'user_override']);
export type QuestionOrigin = z.infer<typeof QuestionOriginSchema>;

export const QuestionResponseStatusSchema = z.enum([
  'open',
  'answered_option',
  'answered_custom',
  'needs_confirmation',
]);
export type QuestionResponseStatus = z.infer<typeof QuestionResponseStatusSchema>;

export const ClarifyingQuestionSchema = z.object({
  id: z.string().min(1),
  rank: z.number().int().positive(),
  prompt: z.string().min(1),
  // Optional for backward compatibility with legacy sessions & fixtures.
  whyItMatters: z.string().min(1).optional(),
  kind: QuestionKindSchema.optional(),
  tag: z.string().min(1).max(32).optional(),
  prismNote: z.string().min(1).optional(),
  linkedGapIds: z.array(z.string().min(1)),
  options: z.array(QuestionOptionSchema),
  selectedOptionId: z.string().min(1).nullable(),
  resolvedValue: z.string().nullable(),
  // Additive Round 2 fields (optional for backward compatibility with frozen samples & v1 sessions).
  origin: QuestionOriginSchema.optional(),
  isCustom: z.boolean().optional(),
  answerOrigin: z.enum(['quote', 'user_override']).optional(),
  answerSpanIds: z.array(z.string()).optional(),
  settledGapIds: z.array(z.string()).optional(),
  clientResponse: z.string().nullable().optional(),
  responseStatus: QuestionResponseStatusSchema.optional(),
  respondedAt: z.string().nullable().optional(),
  dismissed: z.boolean().optional(),
});
export type ClarifyingQuestion = z.infer<typeof ClarifyingQuestionSchema>;

export const PendingConflictSchema = z.object({
  id: z.string().min(1),
  targetType: z.enum(['field', 'checklist', 'question']),
  targetId: z.string().min(1),
  fieldKey: FieldKeySchema.nullable(),
  label: z.string().min(1),
  currentValue: z.string().min(1),
  incomingValue: z.string().min(1),
  incomingAction: z.enum(['set', 'include', 'exclude', 'answer']),
  incomingSpanId: z.string().min(1).nullable(),
  questionIds: z.array(z.string().min(1)),
  gapIds: z.array(z.string().min(1)),
  incomingOrigin: z.enum(['quote', 'user_override']),
  reason: z.string().min(1).optional(),
});
export type PendingConflict = z.infer<typeof PendingConflictSchema>;

export const ConflictClaimSchema = z.object({
  claim: z.string().min(1),
  spanId: z.string().min(1).nullable(),
});
export type ConflictClaim = z.infer<typeof ConflictClaimSchema>;

export const ConflictItemSchema = z.object({
  id: z.string().min(1),
  type: ConflictTypeSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  rawClaims: z.array(ConflictClaimSchema),
  severity: SeveritySchema,
});
export type ConflictItem = z.infer<typeof ConflictItemSchema>;

export const BriefAnalysisSchema = z.object({
  isProjectRequest: z.boolean(),
  detectedProjectType: ProjectTypeSchema.nullable(),
  spans: z.array(SpanSchema),
  ambiguousItems: z.array(AmbiguousItemSchema),
  missingItems: z.array(MissingItemSchema),
  fields: z.array(BriefFieldSchema),
  checklist: z.array(ChecklistItemSchema),
  questions: z.array(ClarifyingQuestionSchema),
  conflicts: z.array(ConflictItemSchema),
  pendingConflicts: z.array(PendingConflictSchema).optional(),
});
export type BriefAnalysis = z.infer<typeof BriefAnalysisSchema>;

// ---------------------------------------------------------------------------
// Strict LLM Output Schemas (OpenAI-compatible `strict: true` — Sarvam / Adaption)
// Every field MUST be required (use `.nullable()`, never `.optional()`).
// LLM may never emit `user_override`.
// ---------------------------------------------------------------------------

export const PhaseASpanSchema = z.object({
  id: z.string(),
  quote: z.string(),
  offsetHint: z.number().int().nullable(),
  kind: SpanKindSchema,
  linkedItemIds: z.array(z.string()),
});

export const PhaseAAmbiguousItemSchema = z.object({
  id: z.string(),
  term: z.string(),
  reason: z.string(),
  spanId: z.string().nullable(),
});

export const PhaseAMissingItemSchema = z.object({
  id: z.string(),
  field: z.string(),
  label: z.string(),
  reason: z.string(),
  severity: SeveritySchema,
});

export const PhaseAFieldSchema = z.object({
  id: z.string(),
  key: FieldKeySchema,
  label: z.string(),
  value: z.string().nullable(),
  origin: LlmOriginSchema,
  spanIds: z.array(z.string()),
  currencyConfirmed: z.boolean().nullable(),
});

export const PhaseAChecklistItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  category: z.string(),
  origin: LlmOriginSchema,
  spanIds: z.array(z.string()),
  status: ChecklistStatusSchema,
});

export const PhaseAConflictClaimSchema = z.object({
  claim: z.string(),
  spanId: z.string().nullable(),
});

export const PhaseAConflictItemSchema = z.object({
  id: z.string(),
  type: ConflictTypeSchema,
  title: z.string(),
  summary: z.string(),
  rawClaims: z.array(PhaseAConflictClaimSchema),
  severity: SeveritySchema,
});

export const PhaseAExtractionSchema = z.object({
  isProjectRequest: z.boolean(),
  detectedProjectType: ProjectTypeSchema.nullable(),
  spans: z.array(PhaseASpanSchema),
  ambiguousItems: z.array(PhaseAAmbiguousItemSchema),
  missingItems: z.array(PhaseAMissingItemSchema),
  fields: z.array(PhaseAFieldSchema),
  checklist: z.array(PhaseAChecklistItemSchema),
  conflicts: z.array(PhaseAConflictItemSchema),
});
export type PhaseAExtraction = z.infer<typeof PhaseAExtractionSchema>;

export const UpdateExclusionExtractionSchema = z.object({
  targetLabel: z.string(),
  matchedChecklistId: z.string().nullable(),
  reason: z.string(),
  spanId: z.string().nullable(),
});

export const UpdateAnswerCandidateExtractionSchema = z.object({
  questionId: z.string(),
  optionId: z.string().nullable(),
  value: z.string(),
  confidence: z.enum(['high', 'low']),
  spanId: z.string().nullable(),
});

export const UpdateExtractionSchema = z.object({
  spans: z.array(PhaseASpanSchema),
  fields: z.array(PhaseAFieldSchema),
  checklist: z.array(PhaseAChecklistItemSchema),
  exclusions: z.array(UpdateExclusionExtractionSchema),
  answerCandidates: z.array(UpdateAnswerCandidateExtractionSchema),
  ambiguousItems: z.array(PhaseAAmbiguousItemSchema),
  conflicts: z.array(PhaseAConflictItemSchema),
});
export type UpdateExtraction = z.infer<typeof UpdateExtractionSchema>;

export const PhaseBOptionEffectSchema = z.object({
  target: z.string(),
  action: z.enum([
    'set_field',
    'set_currency',
    'include_checklist',
    'exclude_checklist',
  ]),
  value: z.string(),
});
export type PhaseBOptionEffect = z.infer<typeof PhaseBOptionEffectSchema>;

export const PhaseBQuestionOptionSchema = z.object({
  id: z.string(),
  label: QuestionOptionLabelSchema,
  text: z.string(),
  effects: z.array(PhaseBOptionEffectSchema).nullable(),
});
export type PhaseBQuestionOption = z.infer<typeof PhaseBQuestionOptionSchema>;

export const PhaseBQuestionSchema = z.object({
  id: z.string(),
  rank: z.number().int(),
  prompt: z.string(),
  kind: QuestionKindSchema,
  tag: z.string(),
  linkedGapIds: z.array(z.string()),
  options: z.array(PhaseBQuestionOptionSchema),
});
export type PhaseBQuestion = z.infer<typeof PhaseBQuestionSchema>;

export const PhaseBQuestionsSchema = z.object({
  questions: z.array(PhaseBQuestionSchema),
});
export type PhaseBQuestions = z.infer<typeof PhaseBQuestionsSchema>;

// ---------------------------------------------------------------------------
// API Request / Response / Export / Sample Fixture Schemas
// ---------------------------------------------------------------------------

function validateMaskedTextPayload(
  request: {
    rawText: string;
    piiCount: number;
    originalTextLength?: number;
  },
  ctx: z.RefinementCtx,
): void {
  const sourceLength = request.originalTextLength ?? request.rawText.length;
  if (request.rawText.trim().length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['rawText'],
      message: 'Brief text must not be empty.',
    });
  }
  if (
    request.originalTextLength === undefined &&
    request.rawText.length > MAX_BRIEF_CHARS
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['originalTextLength'],
      message: 'Original brief length is required for expanded masked text.',
    });
  }
  if (request.piiCount > Math.floor(sourceLength / 5)) {
    ctx.addIssue({
      code: 'custom',
      path: ['piiCount'],
      message: 'PII count is inconsistent with the original brief length.',
    });
  }
  if (
    request.rawText.length >
    sourceLength + request.piiCount * MAX_PII_PLACEHOLDER_EXPANSION
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['rawText'],
      message: 'Masked text exceeds the allowed placeholder expansion.',
    });
  }
  if (
    request.rawText.length > MAX_BRIEF_CHARS ||
    (request.originalTextLength !== undefined &&
      request.rawText.length > request.originalTextLength)
  ) {
    const placeholderCount = countPiiPlaceholders(request.rawText);
    if (
      request.originalTextLength === undefined ||
      placeholderCount < request.piiCount
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['rawText'],
        message: 'Expanded text must contain the reported PII placeholders.',
      });
    }
  }
}

export const AnalyzeRequestSchema = z
  .object({
    rawText: z.string().max(MAX_MASKED_BRIEF_CHARS),
    projectType: ProjectTypeSchema.nullable(),
    piiCount: z.number().int().nonnegative().max(MAX_PII_COUNT),
    originalTextLength: z
      .number()
      .int()
      .positive()
      .max(MAX_BRIEF_CHARS)
      .optional(),
  })
  .superRefine(validateMaskedTextPayload)
  .transform((request) => ({
    ...request,
    rawText: request.rawText.trim(),
  }));
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export const VerificationMetaSchema = z.object({
  totalSpans: z.number().int().nonnegative(),
  exactCount: z.number().int().nonnegative(),
  normalizedCount: z.number().int().nonnegative(),
  unverifiedCount: z.number().int().nonnegative(),
  downgradedItemIds: z.array(z.string().min(1)),
  durationMs: z.number().nonnegative(),
  clashRuleCount: z.number().int().nonnegative(),
});
export type VerificationMeta = z.infer<typeof VerificationMetaSchema>;

export const PrismFlagsSchema = z.object({
  available: z.boolean(),
  missedInfo: z.boolean(),
  missedInfoScore: z.number().min(0).max(1).nullable(),
  currencyExplicit: z.boolean().nullable(),
  retriedForMissedInfo: z.boolean(),
  tentativeSpanIds: z.array(z.string().min(1)),
  correctionSpanIds: z.array(z.string().min(1)),
});
export type PrismFlags = z.infer<typeof PrismFlagsSchema>;

export const AnalyzeResponseSchema = z.object({
  analysis: BriefAnalysisSchema,
  verificationMeta: VerificationMetaSchema,
  source: ResponseSourceSchema,
  phaseBStatus: PhaseBStatusSchema,
  sourceWarning: SourceWarningSchema.nullable().optional(),
  prismFlags: PrismFlagsSchema.optional(),
});
export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

// Bounded item schemas for Update & Phase B requests.
const BoundedIdSchema = z.string().min(1).max(200);
const BoundedTextSchema = z.string().min(1).max(2_000);

export const UpdateOpenQuestionContextSchema = z
  .object({
    id: BoundedIdSchema,
    rank: z.number().int().positive(),
    prompt: BoundedTextSchema,
    linkedGapIds: z.array(BoundedIdSchema).max(16),
    options: z
      .array(
        z
          .object({
            id: BoundedIdSchema,
            label: QuestionOptionLabelSchema,
            text: BoundedTextSchema,
          })
          .strict(),
      )
      .max(6),
  })
  .strict();

export const UpdateExistingFieldContextSchema = z
  .object({
    key: FieldKeySchema,
    label: z.string().min(1).max(80),
    value: z.string().max(1_000).nullable(),
    origin: OriginSchema,
    currencyConfirmed: z.boolean().optional(),
  })
  .strict();

export const UpdateExistingChecklistContextSchema = z
  .object({
    id: BoundedIdSchema,
    label: z.string().min(1).max(200),
    status: ChecklistStatusSchema,
    excluded: z.boolean().optional(),
  })
  .strict();

export const UpdateRequestSchema = z
  .object({
    sourceId: BoundedIdSchema,
    rawText: z.string().max(MAX_MASKED_BRIEF_CHARS),
    piiCount: z.number().int().nonnegative().max(MAX_PII_COUNT),
    originalTextLength: z
      .number()
      .int()
      .positive()
      .max(MAX_BRIEF_CHARS)
      .optional(),
    openQuestions: z.array(UpdateOpenQuestionContextSchema).max(12).default([]),
    existingFields: z
      .array(UpdateExistingFieldContextSchema)
      .max(16)
      .default([]),
    existingChecklist: z
      .array(UpdateExistingChecklistContextSchema)
      .max(60)
      .default([]),
    activeGapIds: z.array(BoundedIdSchema).max(80).default([]),
  })
  .strict()
  .superRefine(validateMaskedTextPayload)
  .transform((request) => ({
    ...request,
    rawText: request.rawText.trim(),
  }));
export type UpdateRequest = z.infer<typeof UpdateRequestSchema>;

export const UpdateAnswerVerdictSchema = z.object({
  questionId: z.string().min(1),
  optionId: z.string().min(1).nullable(),
  value: z.string().min(1),
  spanId: z.string().min(1).nullable(),
  verdict: z.enum(['accepted', 'needs_confirmation', 'rejected']),
  isCorrection: z.boolean(),
  note: z.string().nullable(),
});
export type UpdateAnswerVerdict = z.infer<typeof UpdateAnswerVerdictSchema>;

export const UpdateExclusionDeltaSchema = z.object({
  targetLabel: z.string().min(1),
  matchedChecklistId: z.string().min(1).nullable(),
  reason: z.string().min(1),
  spanId: z.string().min(1).nullable(),
  origin: OriginSchema,
});
export type UpdateExclusionDelta = z.infer<typeof UpdateExclusionDeltaSchema>;

export const UpdateResponseSchema = z.object({
  sourceId: z.string().min(1),
  spans: z.array(SpanSchema),
  fields: z.array(BriefFieldSchema),
  checklist: z.array(ChecklistItemSchema),
  exclusions: z.array(UpdateExclusionDeltaSchema),
  ambiguousItems: z.array(AmbiguousItemSchema),
  conflicts: z.array(ConflictItemSchema),
  answerVerdicts: z.array(UpdateAnswerVerdictSchema),
  prismFlags: PrismFlagsSchema,
  sourceWarning: SourceWarningSchema.nullable(),
  verificationMeta: VerificationMetaSchema,
  source: ResponseSourceSchema,
});
export type UpdateResponse = z.infer<typeof UpdateResponseSchema>;

export const QuestionsFieldSummarySchema = z
  .object({
    key: FieldKeySchema,
    label: z.string().min(1).max(80),
    value: z.string().max(1_000).nullable(),
    origin: OriginSchema,
    currencyConfirmed: z.boolean().optional(),
  })
  .strict();

export const QuestionsChecklistSummarySchema = z
  .object({
    id: BoundedIdSchema,
    label: z.string().min(1).max(200),
    category: z.string().min(1).max(80),
    status: ChecklistStatusSchema,
    origin: OriginSchema,
    excluded: z.boolean().optional(),
  })
  .strict();

export const QuestionsMissingSummarySchema = z
  .object({
    id: BoundedIdSchema,
    field: z.string().min(1).max(80),
    label: z.string().min(1).max(200),
    reason: BoundedTextSchema,
    severity: SeveritySchema,
  })
  .strict();

export const QuestionsAmbiguousSummarySchema = z
  .object({
    id: BoundedIdSchema,
    term: z.string().min(1).max(200),
    reason: BoundedTextSchema,
  })
  .strict();

export const QuestionsConflictSummarySchema = z
  .object({
    id: BoundedIdSchema,
    type: ConflictTypeSchema,
    title: z.string().min(1).max(200),
    summary: BoundedTextSchema,
    severity: SeveritySchema,
  })
  .strict();

/**
 * State-aware Phase B request: accepts ONLY PII-masked structured brief state.
 * Strictly `.strict()` so raw chat text, `spans`, verbatim quotes, and
 * `rawClaims` are rejected.
 */
export const QuestionsRequestSchema = z
  .object({
    projectType: ProjectTypeSchema.nullable(),
    fields: z.array(QuestionsFieldSummarySchema).max(16),
    checklist: z.array(QuestionsChecklistSummarySchema).max(60),
    missingItems: z.array(QuestionsMissingSummarySchema).max(40),
    ambiguousItems: z.array(QuestionsAmbiguousSummarySchema).max(40),
    conflicts: z.array(QuestionsConflictSummarySchema).max(20),
    dismissedGapIds: z.array(BoundedIdSchema).max(100),
    askedGapIds: z.array(BoundedIdSchema).max(100),
    settledGapIds: z.array(BoundedIdSchema).max(100).optional(),
    pendingConflictCount: z.number().int().nonnegative().max(50).optional(),
    maxQuestions: z.number().int().min(1).max(4).optional(),
  })
  .strict();
export type QuestionsRequest = z.infer<typeof QuestionsRequestSchema>;

export const QuestionsResponseSchema = z.object({
  questions: z.array(ClarifyingQuestionSchema),
  phaseBStatus: PhaseBStatusSchema,
  loopStatus: QuestionsLoopStatusSchema,
  readyNote: z.string().min(1).nullable().optional(),
});
export type QuestionsResponse = z.infer<typeof QuestionsResponseSchema>;

export const ApiErrorCodeSchema = z.enum([
  'invalid_request',
  'rate_limited',
  'provider_unavailable',
  'timeout',
  'bad_output',
]);

export const ApiErrorSchema = z.object({
  error: z.string().min(1),
  code: ApiErrorCodeSchema,
  retryable: z.boolean(),
  phase: z.enum(['phase_a', 'phase_b', 'update']).nullable(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ReadinessBreakdownSchema = z.object({
  score: z.number().min(0).max(100),
  confirmedFields: z.number().int().nonnegative(),
  totalFields: z.number().int().nonnegative(),
  confirmedChecklist: z.number().int().nonnegative(),
  totalChecklist: z.number().int().nonnegative(),
  openBlockers: z.number().int().nonnegative(),
  conflictCount: z.number().int().nonnegative(),
  unverifiedCount: z.number().int().nonnegative(),
  missingCount: z.number().int().nonnegative(),
});

export const ExportSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  submittedAt: z.string().min(1),
  charCount: z.number().int().nonnegative(),
  text: z.string().optional(),
  warning: SourceWarningSchema.nullable().optional(),
});
export type ExportSource = z.infer<typeof ExportSourceSchema>;

export const BriefExportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  exportedAt: z.string().min(1),
  source: ResponseSourceSchema,
  projectType: ProjectTypeSchema.nullable(),
  readinessScore: z.number().min(0).max(100),
  isProjectRequest: z.boolean(),
  spans: z.array(SpanSchema),
  fields: z.array(BriefFieldSchema),
  checklist: z.array(ChecklistItemSchema),
  missingItems: z.array(MissingItemSchema),
  ambiguousItems: z.array(AmbiguousItemSchema),
  questions: z.array(ClarifyingQuestionSchema),
  conflicts: z.array(ConflictItemSchema),
  confirmedFieldIds: z.array(z.string().min(1)),
  unresolvedItemIds: z.array(z.string().min(1)),
  openQuestionIds: z.array(z.string().min(1)),
  verificationMeta: VerificationMetaSchema,
  // Optional additive Round 2 metadata fields.
  sources: z.array(ExportSourceSchema).optional(),
  turns: z.array(TurnRecordSchema).optional(),
  pendingConflicts: z.array(PendingConflictSchema).optional(),
  readinessBreakdown: ReadinessBreakdownSchema.optional(),
});
export type BriefExport = z.infer<typeof BriefExportSchema>;

export const SampleBriefSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  tag: z.string().min(1),
  description: z.string().min(1),
  rawText: z.string().min(1),
});
export type SampleBrief = z.infer<typeof SampleBriefSchema>;

// Real-time progress stream events emitted by POST /api/analyze (NDJSON opt-in)
export interface AnalyzeProgressSummary {
  verifiedQuotes: number;
  unverifiedQuotes: number;
  clashCount: number;
  isProjectRequest: boolean;
  hasGaps: boolean;
}

export type AnalyzePhaseEvent =
  | { type: 'phase'; phase: 'extracting' }
  | { type: 'phase'; phase: 'verifying' }
  | { type: 'phase'; phase: 'questions'; summary: AnalyzeProgressSummary }
  | { type: 'result'; data: AnalyzeResponse }
  | { type: 'error'; status: number; error: ApiError };

// ---------------------------------------------------------------------------
// Strict JSON Schema Helper (native Zod v4 `z.toJSONSchema()`)
// ---------------------------------------------------------------------------

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function enforceStrictObjectNodes(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(enforceStrictObjectNodes);
  }
  if (!isRecord(node)) {
    return node;
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties' && isRecord(value)) {
      const nextProps: Record<string, unknown> = {};
      for (const [propKey, propSchema] of Object.entries(value)) {
        nextProps[propKey] = enforceStrictObjectNodes(propSchema);
      }
      out[key] = nextProps;
    } else if (
      (key === '$defs' || key === 'definitions') &&
      isRecord(value)
    ) {
      const nextDefs: Record<string, unknown> = {};
      for (const [defKey, defSchema] of Object.entries(value)) {
        nextDefs[defKey] = enforceStrictObjectNodes(defSchema);
      }
      out[key] = nextDefs;
    } else if (
      key === 'items' ||
      key === 'prefixItems' ||
      key === 'anyOf' ||
      key === 'oneOf' ||
      key === 'allOf' ||
      key === 'not' ||
      key === 'additionalProperties'
    ) {
      out[key] = enforceStrictObjectNodes(value);
    } else {
      out[key] = value;
    }
  }

  const isObjectNode = out.type === 'object' || isRecord(out.properties);
  if (isObjectNode) {
    out.additionalProperties = false;
    if (isRecord(out.properties)) {
      const propKeys = Object.keys(out.properties);
      const existingRequired = Array.isArray(out.required)
        ? out.required.filter((k): k is string => typeof k === 'string')
        : [];
      const merged = new Set<string>([...existingRequired, ...propKeys]);
      out.required = Array.from(merged);
    } else if (!Array.isArray(out.required)) {
      out.required = [];
    }
  }

  return out;
}

const strictJsonSchemaCache = new WeakMap<z.ZodType, Record<string, unknown>>();

/**
 * Convert a Zod v4 schema into a cross-provider strict JSON Schema compatible
 * with OpenAI-compatible (`strict: true`) structured outputs (Sarvam / Adaption).
 *
 * Recursively enforces `additionalProperties: false` on every object node,
 * ensures every key in `properties` appears in `required`, strips root
 * `$schema`, and caches results by schema reference.
 */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const cached = strictJsonSchemaCache.get(schema);
  if (cached) return cached;

  const raw = z.toJSONSchema(schema);
  const strict = enforceStrictObjectNodes(raw);
  if (!isRecord(strict)) {
    throw new Error('toStrictJsonSchema expected an object JSON Schema root');
  }
  delete strict.$schema;
  strictJsonSchemaCache.set(schema, strict);
  return strict;
}
