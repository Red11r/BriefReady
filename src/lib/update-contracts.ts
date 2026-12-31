import { z } from 'zod';
import { AnalyzeRequestSchema, FieldKeySchema, SpanSchema } from './contracts';

// Context references are temporary. Project IDs and prior answers stay in the browser.
export const UpdateRequestSchema = z.strictObject({
  entry: AnalyzeRequestSchema,
  context: z
    .array(
      z.strictObject({
        ref: z.string().regex(/^r\d{1,3}$/),
        kind: z.enum(['question', 'missing', 'ambiguous', 'checklist']),
        label: z.string().min(1).max(400),
      }),
    )
    .max(60),
});
export type UpdateRequest = z.infer<typeof UpdateRequestSchema>;

const RawChangeSchema = z.strictObject({
  kind: z.enum(['field', 'include', 'exclude', 'answer', 'tentative', 'missing']),
  field: FieldKeySchema.nullable(),
  value: z.string(),
  quote: z.string(),
  targets: z.array(z.string()),
  correction: z.boolean(),
});
export const ChangeSetSchema = z.strictObject({ changes: z.array(RawChangeSchema) });
export type ChangeSet = z.infer<typeof ChangeSetSchema>;

export const VerifiedUpdateChangeSchema = z.object({
  kind: z.enum(['field', 'include', 'exclude', 'answer']),
  field: FieldKeySchema.nullable(),
  value: z.string(),
  quote: z.string(),
  targets: z.array(z.string()),
  correction: z.boolean(),
  span: SpanSchema,
});
export type VerifiedUpdateChange = z.infer<typeof VerifiedUpdateChangeSchema>;

export const NeedsReviewItemSchema = z.object({
  quote: z.string(),
  reason: z.string(),
  span: SpanSchema,
});
export type NeedsReviewItem = z.infer<typeof NeedsReviewItemSchema>;

export const NewMissingItemSchema = z.object({
  field: FieldKeySchema.nullable(),
  label: z.string(),
  quote: z.string(),
  span: SpanSchema,
});
export type NewMissingItem = z.infer<typeof NewMissingItemSchema>;

export const UpdateResponseSchema = z.object({
  changes: z.array(VerifiedUpdateChangeSchema),
  needsReview: z.array(NeedsReviewItemSchema),
  newMissing: z.array(NewMissingItemSchema),
});
export type UpdateResponse = z.infer<typeof UpdateResponseSchema>;
