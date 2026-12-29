import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy & AI Disclosure — BriefReady',
  description:
    'How BriefReady masks client PII, verifies quotes deterministically, stores sessions locally, and routes optional LLM calls.',
};

export default function PrivacyPage() {
  return (
    <div className="relative flex-1">
      <main className="page-enter relative z-10 mx-auto w-full max-w-3xl px-6 py-14 sm:py-20">
        <header className="border-b border-line pb-10">
          <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
            How BriefReady handles your data
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Zero login, zero database, and no brief text in URLs. Every run
            stays in browser memory and{' '}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
              sessionStorage
            </code>{' '}
            until you click <strong>Clear session</strong>.
          </p>
        </header>

        <div className="divide-y divide-line">
          <section className="py-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
              Client-side PII masking before network calls
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              Emails and strict phone numbers are masked directly in your
              browser before{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                /api/analyze
              </code>{' '}
              is called (default ON; URL masking is opt-in). Placeholders are
              restored locally so original values stay in your session. Phase B
              question retries re-mask outgoing gap text before leaving the
              browser.
            </p>
          </section>

          <section className="py-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
              Deterministic checks (zero LLM)
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              PII masking, exact/normalized quote verification (downgrading
              unmatched quotes to <strong>Unverified</strong>), the 4
              Scope-Clash rules, Readiness %, WhatsApp/Email copy templates, and{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                brief.json
              </code>{' '}
              export all run deterministically with no AI model involved.
            </p>
          </section>

          <section className="py-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
              Live LLM routing &amp; data boundaries
            </h2>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-ink-muted">
              <p>
                <strong className="font-medium text-ink">
                  Phase A (Extraction, &le;&nbsp;13s):
                </strong>{' '}
                Normal briefs (&lt;&nbsp;8,000 chars) route Groq{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  openai/gpt-oss-120b
                </code>{' '}
                &rarr; Adaption Labs{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  qwen4-35b-a3b
                </code>{' '}
                /{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  deepseek-v4.1-flash-1017
                </code>{' '}
                &rarr; Groq fallback{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  openai/gpt-oss-20b
                </code>{' '}
                &rarr; Gemini{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  gemini-3.5-flash-lite
                </code>
                . Overflow briefs (&ge;&nbsp;8,000 chars) start with Adaption
                Labs, then Gemini, then Groq.
              </p>
              <p>
                <strong className="font-medium text-ink">
                  Phase B (A/B/C Questions, &le;&nbsp;7s):
                </strong>{' '}
                Receives <strong>verified structured gaps only</strong>—no raw
                chat text, source spans, raw field values, or raw conflict
                claims.
              </p>
            </div>
          </section>

          <section className="py-8">
            <div
              role="note"
              className="rounded-2xl border border-badge-unverified-border bg-badge-unverified-bg p-5"
            >
              <h2 className="font-display text-lg font-medium text-badge-unverified-fg">
                Third-party provider privacy caveats
              </h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink/90">
                <li>
                  <strong className="text-badge-unverified-fg">
                    Adaption Labs
                  </strong>{' '}
                  (Feb 24, 2026 Privacy Policy): routes AI inputs/outputs
                  through third-party sub-processors (e.g., Google Cloud AI,
                  Fireworks, Together.ai, AWS AI, FriendliAI) with no explicit
                  zero-data-retention or general API non-training clause stated;
                  retention up to 3 months post-account termination.
                </li>
                <li>
                  <strong className="text-badge-unverified-fg">
                    Gemini Free Tier:
                  </strong>{' '}
                  Google may review or use prompts to improve models. By default
                  only verified structured gaps reach Phase B; oversized or
                  fallback briefs reach Gemini only when earlier providers are
                  absent or fail.
                </li>
                <li>
                  <strong className="text-badge-unverified-fg">Groq:</strong>{' '}
                  no-training default (&le;&nbsp;30-day abuse logs).
                </li>
              </ul>
            </div>
          </section>

          <section className="py-8">
            <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
              Routes &amp; safe sharing
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              All client briefs live only on{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                /workspace
              </code>{' '}
              inside your browser&apos;s{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                sessionStorage
              </code>
              . Sample prompts can be loaded directly inside the workspace and
              never put brief text into URLs.
            </p>
          </section>
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-line pt-8">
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
        </div>
      </main>
    </div>
  );
}
