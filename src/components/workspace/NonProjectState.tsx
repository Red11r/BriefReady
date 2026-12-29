'use client';

import { ArrowLeft, FileDashed } from '@phosphor-icons/react';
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
      className="page-enter mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-16"
    >
      <FileDashed
        size={32}
        weight="duotone"
        aria-hidden="true"
        className="text-ink-subtle"
      />
      <h2
        id="non-project-heading"
        className="mt-5 font-display text-3xl font-medium tracking-[-0.025em] text-ink sm:text-4xl"
      >
        This does not look like a project brief
      </h2>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-muted sm:text-base">
        To keep our zero-assumption guarantee, BriefReady did not generate
        specs, budgets, or questions from this text. Paste a client project
        request or load a sample prompt below.
      </p>

      <div className="mt-8">
        <button
          type="button"
          onClick={onBackToPaste}
          className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <ArrowLeft size={15} weight="bold" aria-hidden="true" />
          <span>Back to paste</span>
        </button>
      </div>

      <div className="mt-14 border-t border-line pt-6">
        <h3 className="text-xs font-medium text-ink-muted">
          Or try a sample prompt
        </h3>

        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
          {SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSample(sample.id)}
              className="inline-flex items-center text-sm text-ink/85 underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
            >
              {sample.title}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
