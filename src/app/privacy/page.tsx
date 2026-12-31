import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  PrivacyTocNav,
  type PrivacyTocItem,
} from '@/components/privacy/PrivacyTocNav';

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'How BriefReady masks client PII, verifies quotes deterministically, stores sessions locally, and routes optional LLM calls.',
};

const TOC_ITEMS: readonly PrivacyTocItem[] = [
  { href: '#local', id: 'local', num: '01', label: 'What stays local' },
  { href: '#checks', id: 'checks', num: '02', label: 'Plain code vs. AI' },
  { href: '#routing', id: 'routing', num: '03', label: 'How AI routes' },
  { href: '#providers', id: 'providers', num: '04', label: 'Provider caveats' },
  { href: '#storage', id: 'storage', num: '05', label: 'Sessions & storage' },
];

const LOCAL_PROTECTIONS = [
  {
    title: 'Emails & strict phones',
    state: 'ON by default',
    tone: 'text-badge-verified-fg',
    detail:
      'Replaced with offset-safe reversible placeholders right in your browser before /api/analyze is called. Original values stay local.',
  },
  {
    title: 'Web links (URLs)',
    state: 'Opt-in',
    tone: 'text-ink-muted',
    detail:
      'Off by default because links can carry project or scope context. Flip Link masking anytime inside Settings.',
  },
  {
    title: 'Brief updates',
    state: 'On submit',
    tone: 'text-ink-muted',
    detail: 'Only the new message and matching context such as open question prompts and labels go to extraction. They use the same masking settings. Prior messages stay in this tab.',
  },
  {
    title: 'Phase B retries',
    state: 'Re-masked',
    tone: 'text-badge-override-fg',
    detail:
      'Whenever you retry question generation, outgoing gap text is re-masked client-side before leaving the browser again.',
  },
] as const;

const DETERMINISTIC_ITEMS = [
  'Client-side PII masking & reversible restore',
  'Exact & normalized quote offset verification',
  'Unmatched quote downgrade to Unverified',
  '4 deterministic Scope-Clash rules',
  'Readiness % scoring',
  'WhatsApp / Email templates & brief.json export',
] as const;

const AI_ITEMS = [
  'Phase A: extracts structured claims from PII-masked text fenced as untrusted data',
  'Phase B: ranks A/B/C blocker questions from verified structured gaps only',
  'Text updates use your masking settings. Check for any sensitive details before submitting.',
  'Never receives raw chat text, spans, or raw conflict claims in Phase B',
] as const;

const NORMAL_CHAIN = [
  {
    step: '1',
    provider: 'Groq',
    models: ['openai/gpt-oss-120b'],
  },
  {
    step: '2',
    provider: 'Adaption Labs',
    models: ['qwen4-35b-a3b', 'deepseek-v4.1-flash-1017'],
  },
  {
    step: '3',
    provider: 'Groq',
    models: ['openai/gpt-oss-20b'],
  },
  {
    step: '4',
    provider: 'Gemini',
    models: ['gemini-3.5-flash-lite'],
  },
] as const;

const OVERFLOW_CHAIN = ['Adaption Labs', 'Gemini', 'Groq'] as const;

const PHASE_B_CHAIN = ['Adaption Labs', 'Gemini', 'Groq'] as const;

const PROVIDERS = [
  {
    name: 'Groq',
    badge: 'No-training default',
    icon: 'check' as const,
    tone: 'border-badge-verified-border bg-badge-verified-bg text-badge-verified-fg',
    cardBorder: 'border-line hover:border-line-strong',
    cardBg: 'bg-surface-muted/45',
    summary: 'No-training default with abuse logs retained for up to 30 days.',
    role: 'Primary on normal briefs (< 8,000 chars) and fallback across both phases.',
  },
  {
    name: 'Adaption Labs',
    badge: 'Caveat · Feb 2026 policy',
    icon: 'warning' as const,
    tone: 'border-badge-unverified-border bg-badge-unverified-bg text-badge-unverified-fg',
    cardBorder: 'border-badge-unverified-border/60 hover:border-badge-unverified-border',
    cardBg: 'bg-badge-unverified-bg/35',
    summary:
      'Routes AI inputs and outputs through third-party sub-processors (e.g., Google Cloud AI, Fireworks, Together.ai, AWS AI, FriendliAI) with no explicit zero-data-retention or general API non-training clause stated. Retention up to 3 months post-account termination.',
    role: 'Secondary on normal briefs, primary on overflow briefs (≥ 8,000 chars) and Phase B.',
  },
  {
    name: 'Gemini Free Tier',
    badge: 'Caveat · Free tier',
    icon: 'warning' as const,
    tone: 'border-badge-unverified-border bg-badge-unverified-bg text-badge-unverified-fg',
    cardBorder: 'border-badge-unverified-border/60 hover:border-badge-unverified-border',
    cardBg: 'bg-badge-unverified-bg/35',
    summary:
      'Google may review or use prompts to improve models. By default only verified structured gaps reach Phase B.',
    role: 'Oversized or fallback Phase A briefs reach Gemini only when earlier providers are absent or fail.',
  },
] as const;

export default function PrivacyPage() {
  return (
    <div className="relative flex-1 bg-void text-ink">
      <main className="px-6 pb-16 pt-12 sm:px-10 sm:pb-20 sm:pt-16">
        <div className="mx-auto w-full max-w-[1440px]">
        {/* Full-width editorial hero with clean 3-layer trust schematic */}
        <header className="grid gap-10 border-b border-line pb-14 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-center lg:gap-16 lg:pb-16">
          <div className="max-w-xl">
            <h1
              className="hero-stagger font-display text-[clamp(2.2rem,3.6vw,3.4rem)] font-medium leading-[1.03] tracking-[-0.03em] text-ink"
              style={
                {
                  '--hero-delay': '0ms',
                  '--hero-dur': '600ms',
                  '--hero-y': '14px',
                } as CSSProperties
              }
            >
              How BriefReady handles your data.
            </h1>
            <p
              className="hero-stagger mt-5 max-w-lg text-base leading-relaxed text-ink-muted sm:text-lg"
              style={
                {
                  '--hero-delay': '70ms',
                  '--hero-dur': '520ms',
                  '--hero-y': '10px',
                } as CSSProperties
              }
            >
              No accounts, no backend database, and brief text never goes into
              the URL. Everything stays in this browser tab until you clear it.
            </p>
          </div>

          {/* Technically accurate 2-zone boundary diagram: Browser -> masked on send -> AI */}
          <div
            aria-hidden="true"
            data-pet-perch="card"
            className="hero-preview-enter relative w-full overflow-hidden rounded-2xl border border-line bg-surface-muted/40 p-5 sm:p-6"
          >
            {/* Subtle dot-grid texture echoing the landing hero */}
            <div
              className="pointer-events-none absolute inset-0 opacity-45"
              style={{
                backgroundImage:
                  'radial-gradient(color-mix(in oklab, var(--color-ink) 14%, transparent) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            />

            <div className="relative">
              {/* Zone 1: strictly inside the user's browser */}
              <div className="rounded-xl border border-line-strong/70 bg-void/75 p-4 backdrop-blur-xs">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-subtle">
                  Your browser
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <span className="font-display text-sm font-medium text-ink">
                    Raw brief &amp; contacts
                  </span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 256 256"
                    fill="none"
                    className="shrink-0 text-badge-verified-fg"
                  >
                    <path
                      d="M40 112V56a8 8 0 0 1 8-8h160a8 8 0 0 1 8 8v56c0 96-88 120-88 120s-88-24-88-120Z"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinejoin="round"
                    />
                    <path
                      d="m92 128 24 24 48-48"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>

              {/* Boundary crossing seam */}
              <div className="my-3.5 flex items-center gap-3 px-1">
                <span className="h-px flex-1 border-t border-dashed border-line-strong" />
                <span className="shrink-0 font-mono text-[10px] tracking-[0.04em] text-ink-subtle">
                  masked on send
                </span>
                <span className="h-px flex-1 border-t border-dashed border-line-strong" />
              </div>

              {/* Zone 2: external AI calls (outside the browser) */}
              <div className="rounded-xl border border-line bg-surface-muted/65 p-4 backdrop-blur-xs">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-subtle">
                  AI providers
                </p>
                <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                  <div className="flex h-11 items-center justify-center rounded-lg border border-line-strong/65 bg-void/55 font-display text-sm font-medium tracking-[-0.015em] text-ink">
                    Phase A
                  </div>
                  <span className="font-mono text-xs text-ink-subtle">+</span>
                  <div className="flex h-11 items-center justify-center rounded-lg border border-line-strong/65 bg-void/55 font-display text-sm font-medium tracking-[-0.015em] text-ink">
                    Phase B
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Two-column body: sticky section index + rich full-width content */}
        <div
          className="hero-stagger mt-12 grid gap-12 lg:mt-16 lg:grid-cols-[minmax(0,220px)_minmax(0,1fr)] lg:gap-16"
          style={
            {
              '--hero-delay': '160ms',
              '--hero-dur': '560ms',
              '--hero-y': '12px',
            } as CSSProperties
          }
        >
          <aside className="hidden lg:block">
            <PrivacyTocNav items={TOC_ITEMS} />
          </aside>

          <div className="min-w-0 divide-y divide-line">
            {/* 01 — Client-side PII masking */}
            <section id="local" className="scroll-mt-24 pb-14">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="step-numeral-parallax pointer-events-none select-none absolute -top-2 right-0 font-display text-[clamp(4.75rem,8vw,7.25rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums sm:-top-3"
                >
                  01
                </span>
                <div className="relative z-10">
                  <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                    What stays local
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                    Sensitive contact details are masked inside your browser before
                    any request leaves your device, then restored locally so you
                    still read the natural brief.
                  </p>
                </div>
              </div>

              <div className="mt-8 grid border-y border-line md:grid-cols-4 md:divide-x md:divide-line">
                {LOCAL_PROTECTIONS.map((item) => (
                  <div
                    key={item.title}
                    className="flex flex-col gap-3 border-b border-line py-6 last:border-b-0 md:border-b-0 md:px-6 md:first:pl-0 md:last:pr-0"
                  >
                    <span className={`font-mono text-[11px] font-medium ${item.tone}`}>
                      {item.state}
                    </span>
                    <h3 className="font-display text-lg font-medium tracking-[-0.015em] text-ink">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-ink-muted">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 02 — Deterministic checks vs bounded AI */}
            <section id="checks" className="scroll-mt-24 py-14">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="step-numeral-parallax pointer-events-none select-none absolute -top-2 right-0 font-display text-[clamp(4.75rem,8vw,7.25rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums sm:-top-3"
                >
                  02
                </span>
                <div className="relative z-10">
                  <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                    Plain code vs. AI
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                    Every trust check, score, and export runs in pure deterministic
                    TypeScript — AI never gets the final word on whether a quote is
                    real.
                  </p>
                </div>
              </div>

              <div className="privacy-card-reveal mt-8 overflow-hidden rounded-2xl border border-line bg-surface-muted/45 transition-colors duration-200 hover:border-line-strong">
                <div className="grid md:grid-cols-2 md:divide-x md:divide-line">
                  <div className="p-6 sm:p-7">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-medium text-badge-verified-fg">
                        Deterministic code
                      </span>
                      <span className="text-ink-subtle">Zero LLM</span>
                    </div>
                    <ul className="mt-4 divide-y divide-line border-t border-line">
                      {DETERMINISTIC_ITEMS.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 py-2.5 text-sm text-ink/90"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 256 256"
                            fill="none"
                            aria-hidden="true"
                            className="mt-1 shrink-0 text-badge-verified-fg"
                          >
                            <path
                              d="M216 72 104 184l-56-56"
                              stroke="currentColor"
                              strokeWidth="24"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border-t border-line bg-void/40 p-6 sm:p-7 md:border-t-0">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-medium text-ink">
                        Bounded AI phases
                      </span>
                      <span className="text-ink-subtle">Strict JSON</span>
                    </div>
                    <ul className="mt-4 divide-y divide-line border-t border-line">
                      {AI_ITEMS.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 py-2.5 text-sm text-ink-muted"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </section>

            {/* 03 — Live LLM routing map */}
            <section id="routing" className="scroll-mt-24 py-14">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="step-numeral-parallax pointer-events-none select-none absolute -top-2 right-0 font-display text-[clamp(4.75rem,8vw,7.25rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums sm:-top-3"
                >
                  03
                </span>
                <div className="relative z-10">
                  <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                    How AI routes
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                    Requests stay inside a hard server timeout budget of{' '}
                    <span className="font-mono text-[0.9em] text-ink">≤ 21s</span>{' '}
                    with automatic fallback across three providers if one rate-limits
                    or times out.
                  </p>
                </div>
              </div>

              <div className="mt-8 space-y-4">
                {/* Phase A card */}
                <div className="privacy-card-reveal rounded-2xl border border-line bg-surface-muted/45 p-6 transition-colors duration-200 hover:border-line-strong sm:p-7">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
                      Phase A — Extraction
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-ink-subtle">
                      Budget ≤ 13s · Input: PII-masked brief
                    </span>
                  </div>

                  <div className="mt-5 overflow-hidden rounded-xl border border-line bg-void/50">
                    <div className="border-b border-line bg-surface-muted/45 px-4 py-2 font-mono text-[11px] text-ink-subtle">
                      Normal (&lt; 8,000 chars)
                    </div>
                    <ol className="grid sm:grid-cols-2">
                      {NORMAL_CHAIN.map((node, idx) => {
                        const isPrimary = node.step === '1';
                        const borderClasses = [
                          idx < 3 ? 'border-b border-line' : '',
                          idx < 2 ? 'sm:border-b' : 'sm:border-b-0',
                          idx % 2 === 0 ? 'sm:border-r sm:border-line' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');

                        return (
                          <li
                            key={node.step}
                            className={`flex ${borderClasses}`}
                          >
                            <div
                              className={`flex w-11 shrink-0 items-center justify-center border-r border-line font-display text-lg font-medium tabular-nums ${
                                isPrimary
                                  ? 'bg-ink text-void'
                                  : 'text-ink-subtle'
                              }`}
                            >
                              {node.step}
                            </div>

                            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-4 py-3.5">
                              <span className="text-[13px] font-semibold text-ink">
                                {node.provider}
                              </span>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                {node.models.map((model, mIdx) => (
                                  <span
                                    key={model}
                                    className="inline-flex items-center gap-2"
                                  >
                                    <code className="whitespace-nowrap font-mono text-[11px] text-ink-muted">
                                      {model}
                                    </code>
                                    {mIdx < node.models.length - 1 && (
                                      <span
                                        aria-hidden="true"
                                        className="text-[11px] text-ink-subtle"
                                      >
                                        /
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 rounded-xl border border-line bg-void/50 px-4 py-2.5 text-xs">
                    <span className="font-mono text-[11px] text-ink-subtle">
                      Overflow (≥ 8,000 chars)
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {OVERFLOW_CHAIN.map((name, idx) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-2"
                        >
                          <span className="font-medium text-ink">{name}</span>
                          {idx < OVERFLOW_CHAIN.length - 1 && (
                            <span
                              aria-hidden="true"
                              className="text-ink-subtle"
                            >
                              →
                            </span>
                          )}
                        </span>
                      ))}
                    </span>
                  </div>
                </div>

                {/* Verification handoff seam echoing the hero diagram */}
                <div className="flex items-center gap-3 px-2">
                  <span className="h-px flex-1 border-t border-dashed border-line-strong" />
                  <span className="shrink-0 font-mono text-[10.5px] tracking-[0.03em] text-ink-subtle">
                    &lt; 50ms plain-code quote check
                  </span>
                  <span className="h-px flex-1 border-t border-dashed border-line-strong" />
                </div>

                {/* Phase B card */}
                <div className="privacy-card-reveal rounded-2xl border border-line bg-surface-muted/45 p-6 transition-colors duration-200 hover:border-line-strong sm:p-7">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl font-medium tracking-[-0.02em] text-ink">
                      Phase B — A/B/C Questions
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-ink-subtle">
                      Budget ≤ 7s · Input: verified gaps only
                    </span>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-ink-muted">
                    Never receives raw chat text, source spans, raw field
                    values, or raw conflict claims.
                  </p>

                  <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 rounded-xl border border-line bg-void/50 px-4 py-2.5 text-xs">
                    <span className="font-mono text-[11px] text-ink-subtle">
                      Order
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {PHASE_B_CHAIN.map((name, idx) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-2"
                        >
                          <span className="font-medium text-ink">{name}</span>
                          {idx < PHASE_B_CHAIN.length - 1 && (
                            <span
                              aria-hidden="true"
                              className="text-ink-subtle"
                            >
                              →
                            </span>
                          )}
                        </span>
                      ))}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* 04 — Third-party provider privacy caveats */}
            <section id="providers" className="scroll-mt-24 py-14">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="step-numeral-parallax pointer-events-none select-none absolute -top-2 right-0 font-display text-[clamp(4.75rem,8vw,7.25rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums sm:-top-3"
                >
                  04
                </span>
                <div className="relative z-10">
                  <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                    Provider privacy caveats
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                    BriefReady runs on free-tier providers so you can test with zero
                    login. Here are the honest data terms for each one.
                  </p>
                </div>
              </div>

              <div className="privacy-card-reveal mt-8 grid gap-4 md:grid-cols-3">
                {PROVIDERS.map((provider) => (
                  <article
                    key={provider.name}
                    className={`flex flex-col justify-between gap-5 rounded-2xl border p-5 transition-colors duration-200 ${provider.cardBorder} ${provider.cardBg}`}
                  >
                    <div>
                      <span
                        className={`inline-flex h-6 items-center gap-1.5 rounded-full border pl-[5px] pr-[8px] text-[11px] font-medium ${provider.tone}`}
                      >
                        {provider.icon === 'check' ? (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 256 256"
                            fill="none"
                            aria-hidden="true"
                            className="shrink-0"
                          >
                            <path
                              d="M216 72 104 184l-56-56"
                              stroke="currentColor"
                              strokeWidth="26"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 256 256"
                            fill="none"
                            aria-hidden="true"
                            className="shrink-0"
                          >
                            <path
                              d="M128 32 24 212h208L128 32Z"
                              stroke="currentColor"
                              strokeWidth="22"
                              strokeLinejoin="round"
                            />
                            <path
                              d="M128 104v44M128 180h.01"
                              stroke="currentColor"
                              strokeWidth="22"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                        <span>{provider.badge}</span>
                      </span>
                      <h3 className="mt-4 font-display text-xl font-medium tracking-[-0.02em] text-ink">
                        {provider.name}
                      </h3>
                      <p className="mt-2.5 text-sm leading-relaxed text-ink/88">
                        {provider.summary}
                      </p>
                    </div>
                    <p className="border-t border-line pt-3.5 text-xs leading-relaxed text-ink-muted">
                      {provider.role}
                    </p>
                  </article>
                ))}
              </div>
            </section>

            {/* 05 — Sessions & safe sharing */}
            <section id="storage" className="scroll-mt-24 pt-14">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="step-numeral-parallax pointer-events-none select-none absolute -top-2 right-0 font-display text-[clamp(4.75rem,8vw,7.25rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums sm:-top-3"
                >
                  05
                </span>
                <div className="relative z-10">
                  <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-ink sm:text-3xl">
                    Sessions &amp; safe sharing
                  </h2>
                  <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                    All client briefs live only on{' '}
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
                      /workspace
                    </code>{' '}
                    inside your browser&apos;s{' '}
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
                      sessionStorage
                    </code>
                    . Only UI preferences (
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
                      color-scheme
                    </code>{' '}
                    and{' '}
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
                      briefready.pet
                    </code>
                    ) are saved in{' '}
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
                      localStorage
                    </code>
                    . Built-in sample prompts load directly inside the workspace and
                    never put brief text into URLs.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
        </div>
      </main>

      {/* Matching closing footer */}
      <footer className="px-6 sm:px-10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-6 border-t border-line py-10 sm:py-12 md:flex-row md:items-center">
          <div>
            <h2 className="-ml-[0.09em] font-display text-3xl font-medium tracking-[-0.025em] text-ink sm:text-4xl">
              Ready when the client hits send.
            </h2>
            <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-muted">
              <span className="text-trim">Made with</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 256 256"
                fill="currentColor"
                aria-hidden="true"
                className="shrink-0 [color:light-dark(#e0525c,#e88d92)]"
              >
                <path d="M240 102c0 70-103.79 126.66-108.21 129a8 8 0 0 1-7.58 0C119.79 228.66 16 172 16 102a62.07 62.07 0 0 1 62-62c20.65 0 38.73 8.88 50 23.89C139.27 48.88 157.35 40 178 40a62.07 62.07 0 0 1 62 62Z" />
              </svg>
              <span className="sr-only">love</span>
              <span className="text-trim">
                by <strong className="font-semibold">Team Unstable</strong>
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="group inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-transparent pl-[12px] pr-[14px] text-sm font-medium text-ink transition-[background-color,scale] duration-150 ease-[var(--ease-out)] hover:bg-surface active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              <svg
                width="14"
                height="14"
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
              className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-transform duration-150 ease-[var(--ease-out)] hover:scale-[1.02] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
            >
              Open workspace
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
