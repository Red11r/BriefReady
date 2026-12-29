'use client';

import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Prohibit,
  X,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useMemo } from 'react';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { computeReadiness } from '@/lib/readiness';
import { oneLinerSample } from '@/lib/samples/one-liner';
import { richBriefSample } from '@/lib/samples/rich-brief';

const STEPS = [
  {
    number: '1',
    title: 'Hide private info',
    where: 'In your browser',
    body: 'Before anything leaves your computer, client emails and phone numbers are swapped for safe placeholders.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2 text-ink-muted">
          <span className="truncate">rohan.demo@example.com</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-badge-override-fg"
          />
          <span className="shrink-0 font-medium text-badge-override-fg">
            [EMAIL_1]
          </span>
        </div>
        <div className="flex items-center gap-2 text-ink-muted">
          <span className="truncate">+91 98765 43210</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-badge-override-fg"
          />
          <span className="shrink-0 font-medium text-badge-override-fg">
            [PHONE_1]
          </span>
        </div>
      </div>
    ),
  },
  {
    number: '2',
    title: 'Check every claim',
    where: 'Plain code, no AI',
    body: 'AI reads the masked message and pulls out facts. Then simple code checks if each quote is really in the chat — made-up items get flagged.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2">
          <Check
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-verified-fg"
          />
          <span className="text-ink">&ldquo;Razorpay&rdquo;</span>
          <span className="text-ink-subtle">— in chat</span>
        </div>
        <div className="flex items-center gap-2">
          <X
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-unverified-fg"
          />
          <span className="text-ink-muted">&ldquo;Instagram sync&rdquo;</span>
          <span className="text-badge-unverified-fg">— not found</span>
        </div>
      </div>
    ),
  },
  {
    number: '3',
    title: 'Ask what’s missing',
    where: 'Raw chat not sent',
    body: 'Only the list of missing or clashing points goes to write quick A/B/C questions for your client — never the full conversation.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2 text-ink">
          <span className="text-ink-muted">Budget missing</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-ink-subtle"
          />
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line-strong text-[10.5px]">
              A
            </span>
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line text-[10.5px] text-ink-muted">
              B
            </span>
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line text-[10.5px] text-ink-subtle">
              C
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2 text-ink-subtle">
          <Prohibit
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-clash-fg"
          />
          <span className="line-through decoration-ink-subtle/50">
            Full chat &amp; contact info
          </span>
        </div>
      </div>
    ),
  },
] as const;

export function HowItWorksInfographic() {
  return (
    <div>
      <div className="max-w-2xl">
        <h2 className="font-display text-[clamp(2.2rem,4.5vw,3.8rem)] font-medium leading-[1.03] tracking-[-0.03em] text-ink">
          How it works in 3 steps.
        </h2>
        <p className="mt-4 text-base leading-relaxed text-ink-muted sm:text-lg">
          AI helps read messy messages, but plain code double-checks every claim
          before you trust it.
        </p>
      </div>

      <div className="mt-12 grid border-y border-line md:grid-cols-3 md:divide-x md:divide-line">
        {STEPS.map((step) => (
          <div
            key={step.number}
            className="flex flex-col justify-between gap-7 border-b border-line py-8 last:border-b-0 md:border-b-0 md:px-8 md:first:pl-0 md:last:pr-0"
          >
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
                <span className="font-medium text-ink">Step {step.number}</span>
                <span className="text-ink-subtle">{step.where}</span>
              </div>

              <div>
                <h3 className="font-display text-2xl font-medium tracking-[-0.02em] text-ink">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
                  {step.body}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface-muted/55 p-4">
              {step.example}
            </div>
          </div>
        ))}
      </div>

      <p className="mt-6 text-sm text-ink-muted">
        Want the technical details and AI provider rules?{' '}
        <Link
          href="/privacy"
          className="group inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <span>Privacy &amp; AI Disclosure</span>
          <ArrowUpRight
            size={13}
            weight="bold"
            aria-hidden="true"
            className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
          />
        </Link>
      </p>
    </div>
  );
}

export function ReadinessInfographic() {
  const { handleSelectSample } = useWorkspace();
  const contrastPairs = useMemo(() => {
    const low = computeReadiness(
      oneLinerSample.response.analysis,
      oneLinerSample.response.analysis.detectedProjectType,
    );
    const high = computeReadiness(
      richBriefSample.response.analysis,
      richBriefSample.response.analysis.detectedProjectType,
    );
    return [
      {
        id: oneLinerSample.id,
        label: '1-line prompt',
        note: `${low.openBlockers} open blockers`,
        score: low.score,
        barColor: 'bg-ink-muted',
      },
      {
        id: richBriefSample.id,
        label: 'Complete brief',
        note: 'All key fields verified',
        score: high.score,
        barColor: 'bg-badge-verified-fg',
      },
    ];
  }, []);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center lg:gap-16">
      <div className="max-w-md">
        <h2 className="font-display text-[clamp(2rem,3.4vw,2.75rem)] font-medium leading-[1.06] tracking-[-0.025em] text-ink">
          Readiness tracks evidence, not length.
        </h2>
        <p className="mt-4 text-sm leading-relaxed text-ink-muted sm:text-base">
          Only verified quotes and user overrides raise the score. Unverified
          claims and Scope-Clashes hold it back until you resolve them.
        </p>
      </div>

      {/* Compact 2-bar contrast visual */}
      <div className="divide-y divide-line rounded-2xl border border-line bg-surface-muted/55 px-6">
        {contrastPairs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectSample(item.id, true)}
            className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-5 py-5 text-left transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium text-ink">{item.label}</span>
                <span className="text-xs text-ink-muted">{item.note}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  className={`h-full rounded-full ${item.barColor}`}
                  style={{ width: `${item.score}%` }}
                />
              </div>
            </div>

            <span className="font-display text-2xl font-medium tabular-nums tracking-[-0.03em] text-ink">
              {item.score}%
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
