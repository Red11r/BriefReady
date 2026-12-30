'use client';

import { ArrowLeft } from '@phosphor-icons/react';

export interface NonProjectStateProps {
  onBackToEditor: () => void;
}

const DEADPAN_RECEIPT = [
  { label: 'Budget', value: 'vibes only' },
  { label: 'Timeline', value: '???' },
  { label: 'Deliverables', value: 'suspiciously absent' },
  { label: 'Assumptions made', value: '0 (tempting, though)' },
] as const;

export function NonProjectState({ onBackToEditor }: NonProjectStateProps) {
  return (
    <main
      aria-labelledby="non-project-heading"
      className="page-enter relative flex w-full flex-1 items-center overflow-hidden px-6 py-14 sm:px-10"
    >
      <div
        aria-hidden="true"
        className="hero-glow pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="hero-grid pointer-events-none absolute inset-0"
      />

      <div className="relative z-10 mx-auto grid w-full max-w-5xl items-center gap-12 md:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-16">
        {/* Left: clear, lightly witty copy & animated CTA */}
        <div>
          <h2
            id="non-project-heading"
            className="font-display text-3xl font-medium leading-[1.08] tracking-[-0.03em] text-ink sm:text-[2.35rem]"
          >
            This doesn&apos;t look like a project brief.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
            We squinted hard, found zero scope, and refused to make stuff up.
            Head back to the editor and throw us a real client request.
          </p>

          <div className="mt-8">
            <button
              type="button"
              onClick={onBackToEditor}
              className="group inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-fg transition-transform duration-150 ease-[var(--ease-out)] hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:hover:scale-100"
            >
              <ArrowLeft
                size={15}
                weight="bold"
                aria-hidden="true"
                className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
              />
              <span>Back to editor</span>
            </button>
          </div>
        </div>

        {/* Right: playful forensic inspection ticket that straightens on hover */}
        <div
          aria-hidden="true"
          className="group/card relative mx-auto w-full max-w-[23rem] py-2"
        >
          {/* Back sheet tilted opposite */}
          <div className="absolute inset-x-3 bottom-2 top-5 rotate-[2.2deg] rounded-2xl border border-line/65 bg-surface-muted/40 transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:rotate-[0.6deg] motion-reduce:transition-none" />

          {/* Main slightly tilted receipt card */}
          <div
            data-pet-perch="card-tilted"
            className="relative -rotate-[1.4deg] overflow-hidden rounded-2xl border border-line-strong/85 bg-surface-muted/95 shadow-2xl transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:rotate-0 motion-reduce:transition-none"
          >
            {/* Playful top inspection scene */}
            <div className="relative flex flex-col items-center justify-center border-b border-dashed border-line-strong/75 bg-void/45 px-5 py-7">
              {/* Minimalist squinting paper + magnifying glass doodle */}
              <svg
                width="148"
                height="86"
                viewBox="0 0 148 86"
                fill="none"
                className="text-ink"
              >
                {/* Tiny floating sparkle / confusion marks */}
                <path
                  d="M28 24c0-3 4-3 4 0 0 2-2 2.5-2 4.5M30 33.5v.5"
                  stroke="currentColor"
                  strokeOpacity="0.45"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <circle
                  cx="118"
                  cy="22"
                  r="1.5"
                  fill="currentColor"
                  fillOpacity="0.35"
                />
                <circle
                  cx="126"
                  cy="31"
                  r="2.2"
                  stroke="currentColor"
                  strokeOpacity="0.3"
                  strokeWidth="1.2"
                />

                {/* Ground shadow */}
                <ellipse
                  cx="72"
                  cy="78"
                  rx="29"
                  ry="3.5"
                  fill="currentColor"
                  fillOpacity="0.08"
                />

                {/* Blank document sheet with dog-eared corner */}
                <path
                  d="M46 13h36l13 13v45a5 5 0 0 1-5 5H46a5 5 0 0 1-5-5V18a5 5 0 0 1 5-5Z"
                  fill="var(--color-surface)"
                  stroke="currentColor"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                />
                <path
                  d="M82 13v9a4 4 0 0 0 4 4h9"
                  stroke="currentColor"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />

                {/* Deadpan confused face on the blank paper */}
                <circle cx="59" cy="43" r="2.2" fill="currentColor" fillOpacity="0.78" />
                <circle cx="77" cy="43" r="2.2" fill="currentColor" fillOpacity="0.78" />
                {/* One skeptical raised eyebrow */}
                <path
                  d="M54 36.5c2-1 5-1 7-.2M72.5 35.5c2.2-2.2 5.8-2.2 8-.5"
                  stroke="currentColor"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                {/* Tiny flat/unsure mouth */}
                <path
                  d="M62 54.5c3-1.4 6.5-1.2 10.5.3"
                  stroke="currentColor"
                  strokeOpacity="0.65"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />

                {/* Magnifying glass handle & ring tilted over corner */}
                <g className="origin-[92px_52px] transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:translate-x-1 group-hover/card:-translate-y-0.5 group-hover/card:rotate-[-6deg] motion-reduce:transition-none">
                  <path
                    d="M99.5 60.5 110 71"
                    stroke="currentColor"
                    strokeOpacity="0.7"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <circle
                    cx="91"
                    cy="52"
                    r="11"
                    fill="var(--color-void)"
                    fillOpacity="0.55"
                    stroke="currentColor"
                    strokeOpacity="0.82"
                    strokeWidth="2"
                  />
                  <path
                    d="M86 48a7 7 0 0 1 6.5-2.5"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </g>
              </svg>
            </div>

            {/* Deadpan forensic receipt */}
            <div className="divide-y divide-line px-5 py-1">
              {DEADPAN_RECEIPT.map((row) => (
                <div
                  key={row.label}
                  className="flex items-baseline justify-between gap-4 py-2.5 text-xs"
                >
                  <span className="font-medium text-ink-muted">
                    {row.label}
                  </span>
                  <span className="text-right font-mono text-[11px] text-ink-subtle">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
