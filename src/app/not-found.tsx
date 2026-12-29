import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="relative flex flex-1 flex-col">
      <main className="page-enter relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-20">
        <p className="font-display text-7xl font-semibold leading-none tracking-[-0.03em] text-ink sm:text-8xl">
          404
        </p>

        <h1 className="mt-5 font-display text-3xl font-medium tracking-[-0.025em] text-ink sm:text-4xl">
          This link isn&apos;t in the brief
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-ink-muted sm:text-base">
          The page you requested doesn&apos;t exist—or it pointed to an expired
          route. BriefReady stores briefs in session memory only, never in URLs.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Back to BriefReady
          </Link>
          <Link
            href="/workspace"
            className="inline-flex items-center justify-center rounded-full border border-line-strong bg-transparent px-6 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Open workspace
          </Link>
          <Link
            href="/privacy"
            className="px-2 text-sm text-ink-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Privacy &amp; AI Disclosure
          </Link>
        </div>
      </main>
    </div>
  );
}
