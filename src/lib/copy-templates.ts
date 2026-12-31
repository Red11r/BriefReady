/**
 * Pure client follow-up message formatters for WhatsApp and Email.
 *
 * Zero React imports, zero API keys, zero network calls.
 * Always passes dynamic text through `restorePlaceholders` when `piiEntries`
 * are supplied so no `[EMAIL_1]` / `[PHONE_1]` placeholder leaks out.
 */
import { PROJECT_TYPE_LABELS } from './constants';
import type { ClarifyingQuestion, ProjectType } from './contracts';
import { restorePlaceholders, type PiiEntry } from './pii';
import { isQuestionResolved } from './readiness';

export interface FollowUpCopyOptions {
  projectTitle?: string;
  projectType?: ProjectType | null;
  piiEntries?: readonly PiiEntry[];
  intro?: string;
}

function resolveContextLabel(options?: FollowUpCopyOptions): string {
  const title = options?.projectTitle?.trim();
  if (title) return title;
  if (options?.projectType) {
    return `your ${PROJECT_TYPE_LABELS[options.projectType].toLowerCase()} brief`;
  }
  return 'your brief';
}

function maybeRestore(text: string, piiEntries?: readonly PiiEntry[]): string {
  if (!piiEntries || piiEntries.length === 0) return text;
  return restorePlaceholders(text, piiEntries);
}

function getOpenQuestionsSorted(
  questions: readonly ClarifyingQuestion[],
): ClarifyingQuestion[] {
  return [...questions]
    .filter((q) => !q.dismissed && !q.review && !isQuestionResolved(q))
    .sort((a, b) => a.rank - b.rank);
}

function prepareFollowUp(
  questions: readonly ClarifyingQuestion[],
  options: FollowUpCopyOptions,
  defaultIntro: string,
) {
  const r = (text: string) => maybeRestore(text, options.piiEntries);
  const contextLabel = r(resolveContextLabel(options));
  const open = getOpenQuestionsSorted(questions);
  const intro = options.intro?.trim() ? r(options.intro.trim()) :
    open.some(q => !q.options.length)
      ? 'Could you confirm these details? A short reply for each point is fine.'
      : defaultIntro;
  return { r, contextLabel, open, intro };
}

/**
 * Format blocker-ranked open questions as a concise WhatsApp follow-up message.
 */
export function formatWhatsAppFollowUp(
  questions: readonly ClarifyingQuestion[],
  options: FollowUpCopyOptions = {},
): string {
  const { r, contextLabel, open, intro } = prepareFollowUp(
    questions,
    options,
    'Could you reply with A, B, or C for each point below so we can lock scope?',
  );

  if (open.length === 0) {
    return `*Quick update — ${contextLabel}*\n\nNo open clarifying questions left right now.`;
  }

  const blocks = open.map((question, idx) => {
    const header = `*${idx + 1}. ${r(question.prompt)}*`;
    const optionLines = question.options.map(
      (opt) => `${opt.label}) ${r(opt.text)}`,
    );
    return [header, ...optionLines].join('\n');
  });

  return [
    `*Quick questions to finalize ${contextLabel}*`,
    intro,
    ...blocks,
    'Thanks — short replies work great.',
  ].join('\n\n');
}

/**
 * Format blocker-ranked open questions as a clean Email follow-up message
 * with a `Subject:` line and A/B/C bullets.
 */
export function formatEmailFollowUp(
  questions: readonly ClarifyingQuestion[],
  options: FollowUpCopyOptions = {},
): string {
  const { r, contextLabel, open, intro } = prepareFollowUp(
    questions,
    options,
    'Before we finalize the brief and estimate, could you confirm the following points? Replying with A, B, or C for each is plenty.',
  );

  if (open.length === 0) {
    return [
      `Subject: Clarifying questions — ${contextLabel}`,
      '',
      'Hi,',
      '',
      `There are no open clarifying questions remaining for ${contextLabel} right now.`,
      '',
      'Thanks,',
    ].join('\n');
  }

  const blocks = open.map((question, idx) => {
    const line = `• ${idx + 1}. ${r(question.prompt)}`;
    const optionLines = question.options.map(
      (opt) => `  - ${opt.label}: ${r(opt.text)}`,
    );
    return [line, ...optionLines].join('\n');
  });

  return [
    `Subject: Quick questions to finalize ${contextLabel}`,
    '',
    'Hi,',
    '',
    intro,
    '',
    blocks.join('\n\n'),
    '',
    'Thanks,',
  ].join('\n');
}
