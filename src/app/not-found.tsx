import Link from 'next/link';
import { PetSceneMarker } from '@/components/pets/PetSceneMarker';

const ROUTE_RECEIPT = [
  { label: 'Status', value: '404' },
  { label: 'In the brief', value: 'nope' },
  { label: 'Stored in URL', value: 'never' },
  { label: 'Guesses made', value: '0' },
] as const;

export default function NotFound() {
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <PetSceneMarker scene="not-found" />
      <div
        aria-hidden="true"
        className="hero-glow pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="hero-grid pointer-events-none absolute inset-0"
      />
      <main
        aria-labelledby="not-found-heading"
        className="page-enter relative z-10 mx-auto flex w-full max-w-5xl flex-1 items-center px-6 py-16 sm:px-10"
      >
        <div className="grid w-full items-center gap-12 md:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-16">
          {/* Left: clear message & recovery actions */}
          <div>
            <h1
              id="not-found-heading"
              className="font-display text-3xl font-medium leading-[1.08] tracking-[-0.03em] text-ink sm:text-[2.6rem]"
            >
              This link isn&rsquo;t in the brief.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
              The page you asked for wandered off — or never existed. BriefReady
              keeps custom briefs in session memory only, never in URLs.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/"
                className="group inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-fg transition-transform duration-150 ease-[var(--ease-out)] hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:hover:scale-100"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 256 256"
                  fill="none"
                  aria-hidden="true"
                  className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                >
                  <path
                    d="M216 128H40m72-72-72 72 72 72"
                    stroke="currentColor"
                    strokeWidth="22"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Back to home</span>
              </Link>

              <Link
                href="/workspace"
                className="inline-flex items-center justify-center rounded-full border border-line-strong bg-transparent px-6 py-3 text-sm font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                Open workspace
              </Link>
            </div>
          </div>

          {/* Right: matching stacked tilted 404 ticket */}
          <div
            aria-hidden="true"
            className="group/card relative mx-auto w-full max-w-[23rem] py-2"
          >
            {/* Opposite-tilted back sheet */}
            <div className="absolute inset-x-3 bottom-2 top-5 rotate-[2.2deg] rounded-2xl border border-line/65 bg-surface-muted/40 transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:rotate-[0.6deg] motion-reduce:transition-none" />

            <div
              data-pet-perch="card-tilted"
              className="relative -rotate-[1.4deg] overflow-hidden rounded-2xl border border-line-strong/85 bg-surface-muted/95 shadow-2xl transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:rotate-0 motion-reduce:transition-none"
            >
              {/* Top broken-path / lost 404 doodle */}
              <div className="relative flex items-center justify-center border-b border-dashed border-line-strong/75 bg-void/45 px-5 py-7">
                <svg
                  width="196"
                  height="96"
                  viewBox="0 0 196 96"
                  fill="none"
                  className="text-ink"
                >
                  {/* Little origin dot */}
                  <circle
                    cx="26"
                    cy="62"
                    r="4"
                    fill="var(--color-surface)"
                    stroke="currentColor"
                    strokeOpacity="0.65"
                    strokeWidth="1.6"
                  />

                  {/* Winding dashed trail that ends in confusion */}
                  <path
                    d="M30 62c22 0 24-30 50-30s20 34 48 34c11 0 18-6 23-13"
                    stroke="currentColor"
                    strokeOpacity="0.4"
                    strokeWidth="1.6"
                    strokeDasharray="4 5"
                    strokeLinecap="round"
                  />

                  {/* Subtle 404 carved cleanly in the background sky */}
                  <text
                    x="98"
                    y="54"
                    textAnchor="middle"
                    fill="currentColor"
                    fillOpacity="0.1"
                    className="font-display text-[56px] font-semibold tracking-[-0.04em]"
                  >
                    404
                  </text>

                  {/* Tiny confused document / pin that fell off the path */}
                  <g className="origin-[156px_42px] transition-transform duration-300 ease-[var(--ease-out)] group-hover/card:-translate-y-1 group-hover/card:rotate-[6deg] motion-reduce:transition-none">
                    <path
                      d="M144 26h20l8 8v22a4 4 0 0 1-4 4h-24a4 4 0 0 1-4-4V30a4 4 0 0 1 4-4Z"
                      fill="var(--color-surface)"
                      stroke="currentColor"
                      strokeOpacity="0.45"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M164 26v6a2 2 0 0 0 2 2h6"
                      stroke="currentColor"
                      strokeOpacity="0.45"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    {/* Eyes & tiny 'o' mouth */}
                    <circle
                      cx="151"
                      cy="43"
                      r="1.7"
                      fill="currentColor"
                      fillOpacity="0.78"
                    />
                    <circle
                      cx="161"
                      cy="43"
                      r="1.7"
                      fill="currentColor"
                      fillOpacity="0.78"
                    />
                    <circle
                      cx="156"
                      cy="50"
                      r="1.9"
                      stroke="currentColor"
                      strokeOpacity="0.65"
                      strokeWidth="1.4"
                    />
                  </g>

                  {/* Broken destination X */}
                  <path
                    d="M132 76l7 7m0-7-7 7"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  {/* Floating question mark */}
                  <path
                    d="M178 18c0-3.2 4.8-3.2 4.8 0 0 2.1-2.4 2.7-2.4 4.8M180.4 27.5v.5"
                    stroke="currentColor"
                    strokeOpacity="0.48"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  {/* Small ambient dot */}
                  <circle
                    cx="54"
                    cy="24"
                    r="1.6"
                    fill="currentColor"
                    fillOpacity="0.28"
                  />
                </svg>
              </div>

              {/* Deadpan route receipt */}
              <div className="divide-y divide-line px-5 py-1">
                {ROUTE_RECEIPT.map((row) => (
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
    </div>
  );
}
