import { z } from 'zod';
import type { BriefAnalysis, ClarifyingQuestion } from './contracts';
import { MAX_BRIEF_CHARS } from './constants';
import { activeGaps, isQuestionResolved } from './readiness';
import { maskPii, type MaskPiiOptions } from './pii';
import type { UpdateRequest } from './update-contracts';

const CopiedQuestionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  options: z.array(z.object({ id: z.string(), label: z.string(), text: z.string() })),
});
export const DraftSchema = z.object({
  text: z.string().max(MAX_BRIEF_CHARS),
  choices: z.record(z.string(), z.string()),
  copied: z.array(CopiedQuestionSchema),
  ambiguousNumbers: z.array(z.number()),
});
export type Draft = z.infer<typeof DraftSchema>;
export const newDraft = (): Draft => ({
  text: '',
  choices: {},
  copied: [],
  ambiguousNumbers: [],
});
export const SourcesSchema = z.array(
  z.object({ id: z.string(), text: z.string().max(MAX_BRIEF_CHARS) }),
);
export type Sources = z.infer<typeof SourcesSchema>;

export function sourceText(entries: Sources) {
  return entries
    .map(({ text }, i) => (i ? '\n\n— Update ' + i + ' —\n' + text : text))
    .join('');
}

export function snapshotCopy(draft: Draft, questions: ClarifyingQuestion[]): Draft {
  const copied = questions
    .filter((q) => !q.dismissed && !q.review && !isQuestionResolved(q))
    .sort((a, b) => a.rank - b.rank)
    .map(({ id, prompt, options }) => ({
      id,
      prompt,
      options: options.map(({ id, label, text }) => ({ id, label, text })),
    }));
  const ambiguous = new Set(draft.ambiguousNumbers);
  draft.copied.forEach((previous, index) => {
    if (JSON.stringify(previous) !== JSON.stringify(copied[index])) ambiguous.add(index + 1);
  });
  return { ...draft, copied, ambiguousNumbers: [...ambiguous] };
}

export function readNumberedAnswers(draft: Draft, analysis: BriefAnalysis) {
  const choices = new Map(Object.entries(draft.choices));
  const numbers = new Map<string, { start: number; token: string }>();
  const invalid: string[] = [];
  const disputed = new Set<number>();
  // Restrict matching to a list of option codes. Never parse product codes in prose.
  const text = draft.text.trim();
  if (!/^(?:\d{1,2}\s*[.)-]?\s*[abc](?:[\s,;]+|$))+$/i.test(text)) {
    return { choices, numbers, invalid, text };
  }
  for (const match of text.matchAll(/(\d{1,2})\s*[.)-]?\s*([abc])/gi)) {
    const index = Number(match[1]);
    const saved = draft.copied[index - 1];
    const question = saved && analysis.questions.find((q) => q.id === saved.id);
    const opt = saved?.options.find((o) => o.label === match[2].toUpperCase());
    if (
      !question ||
      question.dismissed ||
      question.prompt !== saved.prompt ||
      !opt ||
      !question.options.some(
        (o) => o.id === opt.id && o.text === opt.text && o.label === opt.label,
      ) ||
      draft.ambiguousNumbers.includes(index) ||
      disputed.has(index) ||
      (choices.has(question.id) && choices.get(question.id) !== opt.id) ||
      (isQuestionResolved(question) && question.selectedOptionId !== opt.id)
    ) {
      invalid.push(match[0]);
      disputed.add(index);
      if (question && choices.has(question.id)) {
        if (numbers.has(question.id)) invalid.push(numbers.get(question.id)!.token);
        choices.delete(question.id);
        numbers.delete(question.id);
      }
      continue;
    }
    if (!choices.has(question.id))
      numbers.set(question.id, { start: match.index, token: match[0] });
    choices.set(question.id, opt.id);
  }
  return { choices, numbers, invalid, text: '' };
}

export function prepareUpdate(
  analysis: BriefAnalysis,
  text: string,
  privacy: MaskPiiOptions,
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
    context.push({ ref, kind, label: maskPii(label, privacy).maskedText.slice(0, 400) });
  }
  for (const q of active.questions) {
    if (!q.dismissed && !q.review && !isQuestionResolved(q)) add('question', q.id, q.prompt);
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
