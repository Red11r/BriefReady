'use client';

import { ArrowRight, Heart, ShieldCheck } from '@phosphor-icons/react';
import Link from 'next/link';
import {
  HowItWorksInfographic,
  ReadinessInfographic,
} from '@/components/landing/LandingInfographics';
import { TracePreview } from '@/components/landing/TracePreview';

export interface LandingViewProps {
  hasActiveSession?: boolean;
}

export function LandingView({
  hasActiveSession = false,
}: LandingViewProps) {
  return (
    <main className="relative flex-1 bg-void text-ink">
      {/* Opening hero — calm 2-column composition with zero-CLS interactive walkthrough */}
      <section className="relative flex min-h-[100dvh] items-center overflow-hidden px-6 pb-16 pt-24 sm:px-10 sm:pb-20 lg:pt-28">
        <div
          aria-hidden="true"
          className="hero-grid pointer-events-none absolute inset-0"
        />

        <div className="page-enter relative z-10 mx-auto grid w-full max-w-[1440px] gap-12 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center xl:gap-14">
          <div className="max-w-xl">
            <h1 className="font-display text-[clamp(2.35rem,3.6vw,4.15rem)] font-medium leading-[0.98] tracking-[-0.03em] text-ink">
              Nothing assumed.
              <br />
              Everything traced.
            </h1>
            <p className="mt-6 max-w-md text-base font-light leading-relaxed text-ink-muted sm:text-lg">
              Turn messy WhatsApp threads and client emails into verified specs,
              missing items, and blocker questions — ready in under 30 seconds.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-6">
              <Link
                href="/workspace"
                className="group inline-flex items-center gap-3 rounded-full bg-accent px-8 py-4 text-base font-semibold text-accent-fg shadow-xl transition-transform duration-200 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
              >
                <span>
                  {hasActiveSession ? 'Resume workspace' : 'Start a brief'}
                </span>
                <ArrowRight
                  size={18}
                  weight="bold"
                  aria-hidden="true"
                  className="transition-transform duration-200 group-hover:translate-x-1"
                />
              </Link>

              <a
                href="#pipeline"
                className="text-sm font-medium text-ink-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
              >
                How it works
              </a>
            </div>
          </div>

          <div className="w-full min-w-0">
            <TracePreview />
          </div>
        </div>
      </section>

      {/* Section 2 — Single plain-English 3-step explainer */}
      <section
        id="pipeline"
        aria-label="How BriefReady works"
        className="scroll-mt-20 border-t border-line px-6 py-20 sm:px-10 sm:py-24"
      >
        <div className="mx-auto max-w-[1440px]">
          <HowItWorksInfographic />
        </div>
      </section>

      {/* Section 3 — Compact Readiness explainer */}
      <section
        id="samples"
        aria-label="Readiness scoring"
        className="scroll-mt-20 border-t border-line px-6 py-20 sm:px-10 sm:py-24"
      >
        <div className="mx-auto max-w-[1440px]">
          <ReadinessInfographic />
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

          <Link
            href="/privacy"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface/85 pl-[7px] pr-[9px] text-[13px] font-medium text-ink transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out)] hover:border-line-strong hover:bg-surface active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <ShieldCheck
              size={16}
              weight="regular"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <span className="text-trim">Privacy &amp; AI Disclosure</span>
          </Link>
        </div>
      </footer>
    </main>
  );
}
