import { z } from 'zod';
import type { BriefAnalysis } from './contracts';
import { MAX_BRIEF_CHARS } from './constants';
import { activeGaps, isQuestionResolved } from './readiness';
import { maskPii, type MaskPiiOptions, type PiiEntry } from './pii';
import type { UpdateRequest } from './update-contracts';

export const DraftSchema = z.object({
  text: z.string().max(MAX_BRIEF_CHARS),
  /** Staged mention tags keyed by `questionId -> optionId`. */
  choices: z.record(z.string(), z.string()),
});
export type Draft = z.infer<typeof DraftSchema>;

export const newDraft = (): Draft => ({
  text: '',
  choices: {},
});

export const SourceEntrySchema = z.object({
  id: z.string(),
  label: z.string().optional(),
  text: z.string().max(MAX_BRIEF_CHARS),
});
export type SourceEntry = z.infer<typeof SourceEntrySchema>;

export const SourcesSchema = z.array(SourceEntrySchema);
export type Sources = z.infer<typeof SourcesSchema>;

export interface SourceRange {
  id: string;
  label: string;
  text: string;
  start: number;
  end: number;
}

export function sourceDivider(index: number): string {
  return index === 0 ? '' : `\n\n— Update ${index} —\n`;
}

export function sourceText(entries: Sources): string {
  return entries
    .map(({ text }, i) => sourceDivider(i) + text)
    .join('');
}

/**
 * Compute exact UTF-16 ranges for each submitted source entry inside `sourceText(entries)`
 * so the Source Pane can render clean separate sections while keeping span offsets exact.
 */
export function buildSourceRanges(entries: Sources): SourceRange[] {
  const ranges: SourceRange[] = [];
  let cursor = 0;
  entries.forEach((entry, i) => {
    const divider = sourceDivider(i);
    cursor += divider.length;
    const start = cursor;
    const end = start + entry.text.length;
    ranges.push({
      id: entry.id,
      label: entry.label ?? (i === 0 ? 'Original brief' : `Update ${i}`),
      text: entry.text,
      start,
      end,
    });
    cursor = end;
  });
  return ranges;
}

export function prepareUpdate(
  analysis: BriefAnalysis,
  text: string,
  privacy: MaskPiiOptions & { existingEntries?: readonly PiiEntry[] },
  projectType: UpdateRequest['entry']['projectType'],
) {
  const { maskedText, piiEntries } = maskPii(text, privacy);
  const active = activeGaps(analysis);
  const ids = new Map<string, string>();
  const context: UpdateRequest['context'] = [];

  function add(kind: UpdateRequest['context'][number]['kind'], id: string, label: string) {
    if (context.length >= 60 || !label.trim()) return;
    const ref = 'r' + context.length;
    ids.set(ref, id);
    context.push({
      ref,
      kind,
      label: maskPii(label, { ...privacy, existingEntries: piiEntries }).maskedText.slice(0, 400),
    });
  }

  for (const q of active.questions) {
    if (!q.dismissed && !isQuestionResolved(q)) {
      const optionHint = q.options.length
        ? ` [Options: ${q.options.map((o) => o.text).join('; ')}]`
        : '';
      add('question', q.id, `${q.prompt}${optionHint}`);
    }
  }
  for (const m of active.missingItems) add('missing', m.id, m.label);
  for (const a of active.ambiguousItems) {
    if (
      active.spans.some(
        (span) => span.id === a.spanId && span.verificationStatus !== 'unverified',
      )
    ) {
      add('ambiguous', a.id, a.term);
    }
  }
  for (const c of active.checklist) add('checklist', c.id, c.label);

  const body: UpdateRequest = {
    entry: {
      rawText: maskedText,
      piiCount: piiEntries.length,
      originalTextLength: text.length,
      projectType,
    },
    context,
  };
  return { body, ids, piiEntries };
}
