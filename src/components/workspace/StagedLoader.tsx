'use client';

import {
  CheckCircle,
  CircleDashed,
  ListChecks,
  MagnifyingGlass,
  ShieldCheck,
  Sparkle,
  X,
} from '@phosphor-icons/react';

export interface StagedLoaderProps {
  stage: 0 | 1 | 2 | 3;
  onCancel: () => void;
  maskedCount: number;
}

const STAGES = [
  {
    id: 0 as const,
    label: 'Masking PII',
    detail: 'Completed locally in your browser before sending.',
    Icon: ShieldCheck,
  },
  {
    id: 1 as const,
    label: 'Extracting facts',
    detail: 'Pulling structured claims, gaps, and exact verbatim quotes.',
    Icon: Sparkle,
  },
  {
    id: 2 as const,
    label: 'Verifying quotes',
    detail: 'Checking every quote deterministically and flagging scope clashes.',
    Icon: MagnifyingGlass,
  },
  {
    id: 3 as const,
    label: 'Generating questions',
    detail: 'Ranking blocker A/B/C questions from verified gaps only.',
    Icon: ListChecks,
  },
] as const;

export function StagedLoader({
  stage,
  onCancel,
  maskedCount,
}: StagedLoaderProps) {
  const current = STAGES[stage];

  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto w-full max-w-xl"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div>
          <h2 className="font-display text-3xl font-medium tracking-[-0.025em] text-ink">
            {current.label}…
          </h2>
          <p className="mt-2 text-xs text-ink-muted">
            {maskedCount > 0 ? (
              <span className="tabular-nums">
                {maskedCount} PII {maskedCount === 1 ? 'item' : 'items'} masked
                locally before sending.{' '}
              </span>
            ) : null}
            Client timeout safeguard: 24s.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-transparent px-3.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <X size={13} weight="bold" aria-hidden="true" />
          <span>Cancel</span>
        </button>
      </div>

      <ol className="divide-y divide-line">
        {STAGES.map(({ id, label, detail, Icon }) => {
          const isComplete = id < stage;
          const isActive = id === stage;

          return (
            <li
              key={id}
              aria-current={isActive ? 'step' : undefined}
              className={`flex min-h-[4.25rem] items-start gap-3.5 py-4 transition-opacity ${
                isActive || isComplete ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <span className="mt-0.5 shrink-0">
                {isComplete ? (
                  <CheckCircle
                    size={18}
                    weight="fill"
                    aria-hidden="true"
                    className="text-badge-verified-fg"
                  />
                ) : isActive ? (
                  <Icon
                    size={18}
                    weight="duotone"
                    aria-hidden="true"
                    className="animate-pulse text-ink motion-reduce:animate-none"
                  />
                ) : (
                  <CircleDashed
                    size={18}
                    weight="regular"
                    aria-hidden="true"
                    className="text-ink-subtle"
                  />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{label}</span>
                  <span className="min-w-[4.5rem] shrink-0 text-right text-[11px] font-medium text-ink-muted">
                    {isComplete ? 'Done' : isActive ? 'In progress' : 'Pending'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">{detail}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
