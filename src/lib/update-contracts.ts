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

const ChangeSchema = z.strictObject({
  kind: z.enum(['field', 'include', 'exclude', 'answer', 'tentative', 'missing']),
  field: FieldKeySchema.nullable(),
  value: z.string(),
  quote: z.string(),
  targets: z.array(z.string()),
  correction: z.boolean(),
});
export const ChangeSetSchema = z.strictObject({ changes: z.array(ChangeSchema) });
export type ChangeSet = z.infer<typeof ChangeSetSchema>;
export const UpdateResponseSchema = z.object({
  changes: z.array(ChangeSchema.extend({ span: SpanSchema })),
});
export type UpdateChange = z.infer<typeof UpdateResponseSchema>['changes'][number];
