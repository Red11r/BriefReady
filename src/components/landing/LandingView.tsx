'use client';

import { ArrowDown, ArrowRight, ShieldCheck, Heart } from '@phosphor-icons/react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  HowItWorksInfographic,
  OutputPreviewInfographic,
  ReadinessInfographic,
} from '@/components/landing/LandingInfographics';
import { TracePreview } from '@/components/landing/TracePreview';

export function LandingView() {
  return (
    <main className="relative flex-1 bg-void text-ink">
      {/* Opening hero — calm 2-column composition with zero-CLS interactive walkthrough */}
      <section className="relative flex min-h-[100dvh] items-center overflow-hidden px-6 pb-16 pt-24 sm:px-10 sm:pb-20 lg:pt-28">
        <div
          aria-hidden="true"
          className="hero-glow pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="hero-grid hero-grid-parallax pointer-events-none absolute inset-0"
        />

        <div className="relative z-10 mx-auto grid w-full max-w-[1440px] gap-12 lg:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)] lg:items-center xl:gap-14">
          <div className="max-w-2xl">
            <h1
              className="hero-stagger font-display text-[clamp(2.5rem,4.6vw,4.5rem)] font-medium leading-[1.02] tracking-[-0.03em] text-ink"
              style={
                {
                  '--hero-delay': '0ms',
                  '--hero-dur': '600ms',
                  '--hero-y': '14px',
                } as CSSProperties
              }
            >
              Nothing assumed.
              <br />
              Everything traced.
            </h1>
            <p
              className="hero-stagger mt-6 max-w-lg text-base leading-relaxed text-ink-muted sm:text-lg"
              style={
                {
                  '--hero-delay': '70ms',
                  '--hero-dur': '520ms',
                  '--hero-y': '10px',
                } as CSSProperties
              }
            >
              Turn messy WhatsApp threads and client emails into verified specs,
              missing items, and blocker questions — ready in under 30 seconds.
            </p>

            <div
              className="hero-stagger mt-9 flex flex-wrap items-center gap-6"
              style={
                {
                  '--hero-delay': '130ms',
                  '--hero-dur': '480ms',
                  '--hero-y': '8px',
                } as CSSProperties
              }
            >
              <Link
                href="/workspace"
                data-pet-perch="cta"
                className="group inline-flex items-center gap-3 rounded-full bg-accent px-8 py-4 text-base font-semibold text-accent-fg shadow-xl transition-[scale,box-shadow] duration-200 ease-[var(--ease-out)] hover:scale-[1.02] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
              >
                <span>Open workspace</span>
                <ArrowRight
                  size={18}
                  weight="bold"
                  aria-hidden="true"
                  className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                />
              </Link>
            </div>
          </div>

          <div className="hero-preview-enter w-full min-w-0">
            <TracePreview />
          </div>
        </div>

        {/* Quiet fold cue linking hero directly into #pipeline */}
        <div
          className="hero-stagger pointer-events-none absolute inset-x-0 bottom-3 hidden justify-center lg:flex"
          style={
            {
              '--hero-delay': '220ms',
              '--hero-dur': '460ms',
              '--hero-y': '8px',
            } as CSSProperties
          }
        >
          <a
            href="#pipeline"
            data-pet-perch="cta"
            aria-label="Scroll to How it works"
            className="group pointer-events-auto inline-flex items-center gap-2 rounded-full px-5 py-3 font-mono text-[10.5px] tracking-[0.04em] text-ink-subtle transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span>See how it works</span>
            <ArrowDown
              size={12}
              aria-hidden="true"
              className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:translate-y-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
            />
          </a>
        </div>
      </section>

      {/* Section 2 — Single plain-English 3-step explainer */}
      <section
        id="pipeline"
        aria-label="How BriefReady works"
        className="border-t border-line bg-surface-muted/30 px-6 py-20 sm:px-10 sm:py-24"
      >
        <div className="mx-auto max-w-[1440px]">
          <HowItWorksInfographic />
        </div>
      </section>

      {/* Section 3 — All 4 real built-in samples + Readiness contrast */}
      <section
        id="samples"
        aria-label="Readiness scoring and sample briefs"
        className="scroll-mt-20 border-t border-line bg-void px-6 py-20 sm:px-10 sm:py-24"
      >
        <div className="mx-auto max-w-[1440px]">
          <ReadinessInfographic />
        </div>
      </section>

      {/* Section 4 — Real generated WhatsApp / Email follow-up preview */}
      <section
        id="output"
        aria-label="Client follow-up output preview"
        className="scroll-mt-20 border-t border-line bg-surface-muted/30 px-6 py-20 sm:px-10 sm:py-24"
      >
        <div className="mx-auto max-w-[1440px]">
          <OutputPreviewInfographic />
        </div>
      </section>

      {/* Calm closing footer */}
      <footer className="px-6 sm:px-10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-6 border-t border-line py-10 sm:py-12 md:flex-row md:items-center">
          <div>
            <h2 className="-ml-[0.09em] font-display text-3xl font-medium tracking-[-0.025em] text-ink sm:text-4xl">
              Ready when the client hits send.
            </h2>
            <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-muted">
              <span className="text-trim">Made with</span>
              <Heart
                size={14}
                weight="fill"
                aria-hidden="true"
                className="shrink-0 [color:light-dark(#e0525c,#e88d92)]"
              />
              <span className="sr-only">love</span>
              <span className="text-trim">
                by <strong className="font-semibold">Team Unstable</strong>
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/privacy"
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-transparent pl-[11px] pr-[13px] text-sm font-medium text-ink transition-[background-color,border-color,scale] duration-150 ease-[var(--ease-out)] hover:bg-surface active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              <ShieldCheck
                size={16}
                weight="regular"
                aria-hidden="true"
                className="shrink-0 text-ink-muted"
              />
              <span>Privacy &amp; AI Disclosure</span>
            </Link>

            <Link
              href="/workspace"
              className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-[scale] duration-150 ease-[var(--ease-out)] hover:scale-[1.02] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
            >
              Open workspace
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
