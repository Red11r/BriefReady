'use client';

import {
  ArrowRight,
  ClipboardText,
  ListChecks,
  NotePencil,
  ShieldCheck,
  WarningCircle,
} from '@phosphor-icons/react';
import { useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  BADGE_VARIANTS,
  MAX_BRIEF_CHARS,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
} from '@/lib/constants';
import type { ProjectType } from '@/lib/contracts';
import { maskPii } from '@/lib/pii';
import { SAMPLES } from '@/lib/samples';

export interface LandingViewProps {
  draftText: string;
  onDraftChange: (text: string) => void;
  projectType: ProjectType | null;
  onProjectTypeChange: (projectType: ProjectType | null) => void;
  piiEnabled: boolean;
  maskUrls: boolean;
  maskNames: boolean;
  onAnalyze: () => void;
  onSelectSample: (sampleId: string) => void;
  onStartManual: () => void;
  errorBanner?: ReactNode;
}

const STEPS = [
  {
    Icon: ClipboardText,
    title: '1. Paste messy client chats',
    description:
      'Drop WhatsApp threads, Hinglish notes, or long email chains. Emails and phone numbers are masked in your browser before any network call.',
  },
  {
    Icon: ShieldCheck,
    title: '2. Verify every claim',
    description:
      'Quotes are checked deterministically against source text. Unverifiable claims downgrade to Unverified instead of turning green.',
  },
  {
    Icon: ListChecks,
    title: '3. Resolve blockers fast',
    description:
      'Missing details stay in Missing/TBC alongside blocker-ranked A/B/C questions ready to copy back to your client.',
  },
] as const;

export function LandingView({
  draftText,
  onDraftChange,
  projectType,
  onProjectTypeChange,
  piiEnabled,
  maskUrls,
  maskNames,
  onAnalyze,
  onSelectSample,
  onStartManual,
  errorBanner,
}: LandingViewProps) {
  const charCount = draftText.length;
  const trimmedLen = draftText.trim().length;
  const isOverCap = charCount > MAX_BRIEF_CHARS;
  const isNearCap = !isOverCap && charCount >= Math.floor(MAX_BRIEF_CHARS * 0.85);
  const canSubmit = trimmedLen > 0 && !isOverCap;
  const maxCharsLabel = MAX_BRIEF_CHARS.toLocaleString('en-US');
  const radioOptions: ReadonlyArray<ProjectType | null> = [
    null,
    ...PROJECT_TYPES,
  ];
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleRadioKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % radioOptions.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + radioOptions.length) % radioOptions.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = radioOptions.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    onProjectTypeChange(radioOptions[nextIndex]);
    radioRefs.current[nextIndex]?.focus();
  }

  const piiPreviewCount = useMemo(() => {
    if (!piiEnabled || charCount === 0) return 0;
    return maskPii(draftText, {
      maskEmails: true,
      maskPhones: true,
      maskUrls,
      maskNames,
    }).counts.total;
  }, [draftText, charCount, piiEnabled, maskUrls, maskNames]);

  const counterColorClass = isOverCap
    ? 'text-badge-clash-fg font-semibold'
    : isNearCap
      ? 'text-badge-unverified-fg font-medium'
      : 'text-ink-muted';

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-muted">
          Zero login · Session-only · Deterministic quote verification
        </p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Turn messy client briefs into verified specs and blocker-ranked
          questions
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-muted sm:text-base">
          No silent assumptions. Missing facts stay flagged in Missing/TBC,
          unverifiable quotes never turn green, and conflicting claims surface
          as Scope-Clash alerts.
        </p>
      </section>

      <section
        aria-label="How BriefReady works"
        className="mt-8 grid gap-4 md:grid-cols-3"
      >
        {STEPS.map(({ Icon, title, description }) => (
          <div
            key={title}
            className="rounded-xl border border-line bg-surface p-4"
          >
            <div className="flex items-center gap-2 text-ink">
              <Icon
                size={18}
                weight="duotone"
                aria-hidden="true"
                className="shrink-0 text-ink-muted"
              />
              <h2 className="text-sm font-semibold">{title}</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {description}
            </p>
          </div>
        ))}
      </section>

      <section
        aria-labelledby="paste-heading"
        className="mt-8 rounded-xl border border-line bg-surface p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="paste-heading" className="text-sm font-semibold text-ink">
              Paste a client brief
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Client-side PII masking runs before anything leaves your browser.
            </p>
          </div>

          <div className="flex min-h-6 flex-wrap items-center gap-2">
            {piiEnabled && piiPreviewCount > 0 ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 rounded-full border border-badge-override-border bg-badge-override-bg px-2.5 py-0.5 text-[11px] font-medium text-badge-override-fg tabular-nums"
              >
                <ShieldCheck size={12} weight="fill" aria-hidden="true" />
                {piiPreviewCount}{' '}
                {piiPreviewCount === 1 ? 'item' : 'items'} will be masked before
                sending
              </span>
            ) : !piiEnabled ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-badge-unverified-border bg-badge-unverified-bg px-2.5 py-0.5 text-[11px] font-medium text-badge-unverified-fg">
                <WarningCircle size={12} weight="bold" aria-hidden="true" />
                PII masking OFF
              </span>
            ) : null}

            <span
              className={`min-w-[5.75rem] text-right tabular-nums text-xs ${counterColorClass}`}
              aria-live="polite"
            >
              {charCount.toLocaleString('en-US')} / {maxCharsLabel}
            </span>
          </div>
        </div>

        <textarea
          id="brief-paste-input"
          rows={6}
          value={draftText}
          onChange={(e) => onDraftChange(e.target.value)}
          aria-label="Client brief text"
          aria-invalid={isOverCap}
          aria-describedby={isOverCap ? 'brief-cap-warning' : undefined}
          placeholder="Paste a WhatsApp thread, Hinglish voice-note transcript, email chain, or one-line project request…"
          className={`mt-3 w-full resize-y rounded-lg border bg-surface-muted px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:bg-surface focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
            isOverCap
              ? 'border-badge-clash-border focus:ring-badge-clash-fg'
              : 'border-line focus:border-accent focus:ring-accent'
          }`}
        />

        {isOverCap ? (
          <p
            id="brief-cap-warning"
            role="alert"
            className="mt-2 flex items-center gap-1.5 rounded-lg border border-badge-clash-border bg-badge-clash-bg px-3 py-2 text-xs font-medium text-badge-clash-fg"
          >
            <WarningCircle size={14} weight="bold" aria-hidden="true" className="shrink-0" />
            Brief exceeds the {maxCharsLabel}-character hard cap by{' '}
            <span className="tabular-nums">
              {(charCount - MAX_BRIEF_CHARS).toLocaleString('en-US')}
            </span>{' '}
            characters. Trim older replies before analyzing.
          </p>
        ) : isNearCap ? (
          <p className="mt-2 flex items-center gap-1.5 rounded-lg border border-badge-unverified-border bg-badge-unverified-bg px-3 py-2 text-xs font-medium text-badge-unverified-fg">
            <WarningCircle size={14} weight="bold" aria-hidden="true" className="shrink-0" />
            Approaching the {maxCharsLabel}-character limit. Very long briefs
            (&ge;&nbsp;8,000 chars) route to Adaption Labs overflow first, with
            Gemini and Groq fallback.
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              id="project-type-label"
              className="text-xs font-medium text-ink-muted"
            >
              Project type:
            </span>
            <div
              role="radiogroup"
              aria-labelledby="project-type-label"
              className="flex flex-wrap items-center gap-1.5"
            >
              {radioOptions.map((type, idx) => {
                const selected = projectType === type;
                const label =
                  type === null ? 'Auto-detect' : PROJECT_TYPE_LABELS[type];
                return (
                  <button
                    key={type ?? 'auto'}
                    ref={(el) => {
                      radioRefs.current[idx] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => onProjectTypeChange(type)}
                    onKeyDown={(event) => handleRadioKeyDown(event, idx)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      selected
                        ? 'border-accent bg-accent text-accent-fg'
                        : 'border-line bg-surface-muted text-ink-muted hover:border-ink-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartManual}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <NotePencil size={14} weight="regular" aria-hidden="true" />
              <span>Start manual blank brief</span>
            </button>

            <button
              type="button"
              onClick={onAnalyze}
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>Analyze brief</span>
              <ArrowRight size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </div>

        {errorBanner ? <div className="mt-4">{errorBanner}</div> : null}
      </section>

      <section aria-labelledby="samples-heading" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="samples-heading" className="text-base font-semibold text-ink">
              Try a sample brief
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Loads instantly from cached fixtures labeled{' '}
              <span className="font-medium text-ink">Demo fallback</span> — zero
              API quota used.
            </p>
          </div>
          <StatusBadge variant="demo_fallback" size="sm" />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSample(sample.id)}
              className="group flex flex-col justify-between rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:border-accent hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {sample.title}
                  </span>
                  <span className="shrink-0 rounded-full border border-line bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                    {sample.tag}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                  {sample.description}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge variant="demo_fallback" size="sm" />
                  <span className="tabular-nums text-[11px] text-ink-muted">
                    {sample.response.analysis.spans.length} spans ·{' '}
                    {sample.response.analysis.missingItems.length} missing ·{' '}
                    {sample.response.analysis.questions.length} questions
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-ink group-hover:underline">
                  <span>Open sample</span>
                  <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section
        aria-label="Status badge legend"
        className="mt-8 rounded-xl border border-line bg-surface p-4"
      >
        <p className="text-xs font-medium text-ink-muted">
          Provenance &amp; status legend (color + icon + label)
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {BADGE_VARIANTS.map((variant) => (
            <StatusBadge key={variant} variant={variant} size="sm" />
          ))}
        </div>
      </section>
    </main>
  );
}
