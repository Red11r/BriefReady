import { FieldKeySchema, type OptionEffect, type QuestionOption } from './contracts';

export const fieldLabels = {
  goal: 'Goal',
  audience: 'Audience',
  platform: 'Platform',
  budget: 'Budget',
  timeline: 'Timeline',
  deliverables: 'Deliverables',
  tech_stack: 'Tech stack',
  constraints: 'Constraints',
};

export const tentative =
  /\b(?:maybe|perhaps|possibly|probably|not sure|might|tbd|tbc|undecided|decide later|no fixed|dekhte|shayad|pata nahi)\b|शायद|देखते/i;
export const negative =
  /\b(?:no|not|without|exclude|remove|skip|drop|avoid|never|don['’]t|nahi|nahin|mat)\b|नहीं/i;

type Targets = {
  fields: ReadonlyArray<{ id: string; key: string }>;
  missingItems: ReadonlyArray<{ id: string; field: string }>;
  checklist: ReadonlyArray<{ id: string; label: string }>;
  conflicts: ReadonlyArray<{ id: string }>;
};

export function fieldForGap(a: Targets, id: string) {
  if (id.startsWith('missing-core-')) {
    const parsed = FieldKeySchema.safeParse(id.slice('missing-core-'.length));
    if (parsed.success) return parsed.data;
  }
  const key =
    a.missingItems.find((m) => m.id === id)?.field ?? a.fields.find((f) => f.id === id)?.key;
  return FieldKeySchema.safeParse(key).data;
}

// The same conservative mapping runs for generated options, edits and legacy samples.
// Never parse the impact explanation or assume all contextual links are commitments.
export function optionEffects(
  a: Targets,
  links: string[],
  option: QuestionOption,
): OptionEffect[] {
  const text = option.text.trim();
  if (tentative.test(text) || a.conflicts.some((c) => links.includes(c.id))) return [];
  const targets = links.filter(
    (id) =>
      fieldForGap(a, id) ||
      a.checklist.some((c) => c.id === id) ||
      a.missingItems.some((m) => m.id === id),
  );
  if (targets.length === 0 && links.length === 1) {
    return [{ target: links[0], action: 'answer', value: text }];
  }
  if (targets.length !== 1) return [];
  const target = targets[0];
  const key = fieldForGap(a, target);
  const value = text.split(/\s+—\s+/)[0].trim();
  if (key) {
    if (key === 'budget' && !/[0-9]/.test(value)) return [];
    return [{ target, action: 'set', value }];
  }
  const item = a.checklist.find((c) => c.id === target);
  if (item) {
    if (/^(?:no\b|not needed|remove|exclude|skip|drop|without|nahi)/i.test(text))
      return [{ target, action: 'exclude', value: item.label }];
    if (/^(?:yes\b|include|keep|add)/i.test(text) && !negative.test(text))
      return [{ target, action: 'include', value: item.label }];
    return [];
  }
  return links.length === 1 ? [{ target, action: 'answer', value: text }] : [];
}
