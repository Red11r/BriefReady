'use client';

import {
  ArrowRight,
  ClipboardText,
  ListChecks,
  ShieldCheck,
} from '@phosphor-icons/react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { BADGE_VARIANTS, MAX_BRIEF_CHARS } from '@/lib/constants';
import { SAMPLES } from '@/lib/samples';

export interface LandingSkeletonProps {
  onSelectSample: (sampleId: string) => void;
}

const STEPS = [
  {
    Icon: ClipboardText,
    title: '1. Paste messy client chats',
    description:
      'Drop WhatsApp threads, Hinglish notes, or long email chains. Emails and phone numbers are masked in the browser before any network call.',
  },
  {
    Icon: ShieldCheck,
    title: '2. Verify every claim',
    description:
      'Quotes are checked deterministically against the source text. Unverifiable claims downgrade to Unverified instead of turning green.',
  },
  {
    Icon: ListChecks,
    title: '3. Resolve blockers fast',
    description:
      'Missing details surface in a dedicated Missing/TBC list alongside blocker-ranked A/B/C questions ready to share back.',
  },
] as const;

export function LandingSkeleton({ onSelectSample }: LandingSkeletonProps) {
  const maxCharsLabel = MAX_BRIEF_CHARS.toLocaleString('en-US');

  return (
    <div className="min-h-screen bg-surface-muted text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-fg">
              BR
            </span>
            <div>
              <span className="block text-sm font-semibold tracking-tight text-ink">
                BriefReady
              </span>
              <span className="block text-[11px] text-ink-muted">
                Client brief clarity workspace
              </span>
            </div>
          </div>

          <StatusBadge variant="demo_fallback" size="sm" />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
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
          className="mt-10 grid gap-4 md:grid-cols-3"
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
          className="mt-10 rounded-xl border border-line bg-surface p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="paste-heading"
                className="text-sm font-semibold text-ink"
              >
                Paste a client brief
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Live paste analysis arrives in Phase 4. Explore the full
                3-pane skeleton using any sample brief below.
              </p>
            </div>
            <span className="tabular-nums text-xs font-medium text-ink-muted">
              0 / {maxCharsLabel}
            </span>
          </div>

          <textarea
            disabled
            readOnly
            rows={4}
            value=""
            aria-label="Client brief paste input (preview disabled in Phase 1)"
            placeholder="WhatsApp thread, email chain, or raw project notes — live PII masking & analysis coming in Phase 4…"
            className="mt-3 w-full resize-none rounded-lg border border-line bg-surface-muted px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted/80 focus:outline-none disabled:cursor-not-allowed"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-ink-muted">
              Client-side PII masking (default ON) · Hard cap {maxCharsLabel}{' '}
              characters
            </span>
            <button
              type="button"
              disabled
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg opacity-50"
            >
              <span>Analyze brief (Phase 4)</span>
              <ArrowRight size={14} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </section>

        <section aria-labelledby="samples-heading" className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="samples-heading"
                className="text-base font-semibold text-ink"
              >
                Try a frozen sample brief
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Opens immediately in the 3-pane workspace with cached demo
                fixtures labeled Demo fallback.
              </p>
            </div>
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

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <span className="tabular-nums text-[11px] text-ink-muted">
                    {sample.response.analysis.spans.length} spans ·{' '}
                    {sample.response.analysis.missingItems.length} missing ·{' '}
                    {sample.response.analysis.questions.length} questions
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-ink group-hover:underline">
                    Open workspace
                    <ArrowRight size={13} weight="bold" aria-hidden="true" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section
          aria-label="Status badge legend"
          className="mt-10 rounded-xl border border-line bg-surface p-4"
        >
          <p className="text-xs font-medium text-ink-muted">
            Provenance & status legend (color + icon + label)
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {BADGE_VARIANTS.map((variant) => (
              <StatusBadge key={variant} variant={variant} size="sm" />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
