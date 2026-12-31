/**
 * BriefReady frozen contracts (Zod v4) — pure TypeScript, zero React imports.
 *
 * Uses native `z.toJSONSchema()` (no `zod-to-json-schema`).
 * Cross-provider strict schemas (`PhaseAExtractionSchema`, `PhaseBQuestionsSchema`)
 * keep every field required (`.nullable()`, never `.optional()`), avoid
 * `z.date()` / `z.map()` / `z.set()`, and set `additionalProperties: false`
 * on every object node via `toStrictJsonSchema()`.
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

export const ResponseSourceSchema = z.enum(['live', 'sample-cache', 'fallback']);
export type ResponseSource = z.infer<typeof ResponseSourceSchema>;

export const PhaseBStatusSchema = z.enum(['ok', 'skipped', 'failed']);
export type PhaseBStatus = z.infer<typeof PhaseBStatusSchema>;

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

export const ConflictTypeSchema = z.enum([
  'budget_vs_scope',
  'timeline_vs_scope',
  'platform_vs_constraint',
  'other',
]);
export type ConflictType = z.infer<typeof ConflictTypeSchema>;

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
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

export const OptionEffectSchema = z.object({
  target: z.string(),
  action: z.enum(['set', 'include', 'exclude', 'answer']),
  value: z.string(),
});
export type OptionEffect = z.infer<typeof OptionEffectSchema>;

export const QuestionOptionSchema = z.object({
  effects: z.array(OptionEffectSchema).optional(),
  id: z.string().min(1),
  label: QuestionOptionLabelSchema,
  text: z.string().min(1),
  impact: z.string().min(1),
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
  whyItMatters: z.string().min(1),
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

export const PhaseBQuestionOptionSchema = z.object({
  id: z.string(),
  label: QuestionOptionLabelSchema,
  text: z.string(),
  impact: z.string(),
});
export type PhaseBQuestionOption = z.infer<typeof PhaseBQuestionOptionSchema>;

export const PhaseBQuestionSchema = z.object({
  id: z.string(),
  rank: z.number().int(),
  prompt: z.string(),
  whyItMatters: z.string(),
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
  .superRefine((request, ctx) => {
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
  })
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

export const AnalyzeResponseSchema = z.object({
  analysis: BriefAnalysisSchema,
  verificationMeta: VerificationMetaSchema,
  source: ResponseSourceSchema,
  phaseBStatus: PhaseBStatusSchema,
});
export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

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
  phase: z.enum(['phase_a', 'phase_b']).nullable(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// Bounded item schemas for Phase B retry to prevent oversized request payloads.
const BoundedIdSchema = z.string().min(1).max(200);
const BoundedTextSchema = z.string().min(1).max(2_000);

const QuestionsRequestFieldSchema = z
  .object({
    id: BoundedIdSchema,
    key: FieldKeySchema,
    label: BoundedTextSchema,
    hasValue: z.boolean().optional(),
    origin: OriginSchema,
    spanIds: z.array(BoundedIdSchema).max(50),
  })
  .strict();

const QuestionsRequestChecklistItemSchema = z
  .object({
    id: BoundedIdSchema,
    label: BoundedTextSchema,
    category: BoundedTextSchema,
    origin: OriginSchema,
    spanIds: z.array(BoundedIdSchema).max(50),
    status: ChecklistStatusSchema,
  })
  .strict();

const QuestionsRequestMissingItemSchema = z
  .object({
    id: BoundedIdSchema,
    field: BoundedTextSchema,
    label: BoundedTextSchema,
    reason: BoundedTextSchema,
    severity: SeveritySchema,
  })
  .strict();

const QuestionsRequestAmbiguousItemSchema = z
  .object({
    id: BoundedIdSchema,
    term: BoundedTextSchema,
    reason: BoundedTextSchema,
    spanId: BoundedIdSchema.nullable(),
    origin: OriginSchema,
  })
  .strict();

const QuestionsRequestConflictItemSchema = z
  .object({
    id: BoundedIdSchema,
    type: ConflictTypeSchema,
    title: BoundedTextSchema,
    summary: BoundedTextSchema,
    severity: SeveritySchema,
  })
  .strict();

// Strictly forbids `rawText`, `spans`, `fields[].value`, and `conflicts[].rawClaims`
// so Phase B retry enforces zero raw chat exposure at the API schema boundary.
export const QuestionsRequestSchema = z
  .object({
    projectType: ProjectTypeSchema.nullable(),
    fields: z.array(QuestionsRequestFieldSchema).max(100),
    checklist: z.array(QuestionsRequestChecklistItemSchema).max(100),
    missingItems: z.array(QuestionsRequestMissingItemSchema).max(100),
    ambiguousItems: z.array(QuestionsRequestAmbiguousItemSchema).max(100),
    conflicts: z.array(QuestionsRequestConflictItemSchema).max(100),
  })
  .strict();
export type QuestionsRequest = z.infer<typeof QuestionsRequestSchema>;

export const QuestionsResponseSchema = z.object({
  questions: z.array(ClarifyingQuestionSchema),
  phaseBStatus: PhaseBStatusSchema,
});
export type QuestionsResponse = z.infer<typeof QuestionsResponseSchema>;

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
