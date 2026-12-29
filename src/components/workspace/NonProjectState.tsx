'use client';

import { ArrowLeft, ArrowRight, FileDashed } from '@phosphor-icons/react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { SAMPLES } from '@/lib/samples';

export interface NonProjectStateProps {
  onBackToPaste: () => void;
  onSelectSample: (sampleId: string) => void;
}

export function NonProjectState({
  onBackToPaste,
  onSelectSample,
}: NonProjectStateProps) {
  return (
    <main
      aria-labelledby="non-project-heading"
      className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6"
    >
      <div className="rounded-xl border border-line bg-surface p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface-muted text-ink-muted">
          <FileDashed size={22} weight="duotone" aria-hidden="true" />
        </div>
        <h2
          id="non-project-heading"
          className="mt-4 text-lg font-semibold text-ink"
        >
          This does not look like a project brief
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-ink-muted sm:text-sm">
          To keep our zero-assumption guarantee, BriefReady did not generate
          specs, budgets, or questions from this text. Paste a client project
          request or open one of the sample briefs below.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onBackToPaste}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowLeft size={14} weight="bold" aria-hidden="true" />
            <span>Back to paste</span>
          </button>
        </div>
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            Or try a sample brief
          </h3>
          <StatusBadge variant="demo_fallback" size="sm" />
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  {sample.description}
                </p>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <StatusBadge variant="demo_fallback" size="sm" />
                <span className="inline-flex items-center gap-1 text-xs font-medium text-ink group-hover:underline">
                  <span>Open sample</span>
                  <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
