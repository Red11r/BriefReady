'use client';

import {
  Cpu,
  LockSimple,
  ShieldWarning,
  Sparkle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';

export interface AiDisclosureModalProps {
  open: boolean;
  onClose: () => void;
}

export function AiDisclosureModal({ open, onClose }: AiDisclosureModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="ai-disclosure-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl border border-line bg-surface-elevated p-0 text-ink shadow-xl backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex max-h-[85vh] flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="space-y-0.5">
            <h2
              id="ai-disclosure-title"
              className="text-base font-semibold tracking-tight text-ink"
            >
              AI Transparency &amp; Privacy Disclosure
            </h2>
            <p className="text-xs text-ink-muted">
              What runs deterministically in code vs. what is sent to free-tier LLMs.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI disclosure"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="space-y-4 overflow-y-auto overscroll-contain break-words px-5 py-4 text-sm leading-relaxed text-ink">
          {/* Section 1: Deterministic code */}
          <section className="rounded-xl border border-line bg-surface-muted/60 p-4">
            <div className="mb-2 flex items-center gap-2">
              <Cpu size={16} weight="bold" aria-hidden="true" className="text-ink" />
              <h3 className="text-sm font-semibold text-ink">
                Deterministic Code (Zero LLM)
              </h3>
            </div>
            <ul className="list-disc space-y-1.5 pl-5 text-xs text-ink-muted">
              <li>
                <strong className="font-medium text-ink">Browser-side PII masking:</strong>{' '}
                Emails and strict phone formats are masked locally before{' '}
                <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                  /api/analyze
                </code>{' '}
                is called (URL masking is opt-in). Offset-safe reversible placeholders restore values locally.
              </li>
              <li>
                <strong className="font-medium text-ink">Quote verification:</strong>{' '}
                Exact and normalized offset checks map quotes back to source text. Any unverifiable quote is automatically downgraded to{' '}
                <strong className="font-medium text-badge-unverified-fg">Unverified</strong>{' '}
                (<code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px]">needs_review</code>) and excluded from confirmed Readiness counts.
              </li>
              <li>
                <strong className="font-medium text-ink">Scope-Clash rules:</strong>{' '}
                4 rule-based checks flag budget-vs-scope, timeline-vs-scope, platform-vs-constraint, and internal budget contradictions while preserving raw claims verbatim.
              </li>
              <li>
                <strong className="font-medium text-ink">Readiness %, state, &amp; exports:</strong>{' '}
                Weighted Readiness scoring, <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px]">user_override</code> transitions, flat valid{' '}
                <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px]">brief.json</code> serialization, and WhatsApp/Email follow-up templates are pure TypeScript.
              </li>
            </ul>
          </section>

          {/* Section 2: LLM Inference split */}
          <section className="rounded-xl border border-line bg-surface p-4">
            <div className="mb-2 flex items-center gap-2">
              <Sparkle
                size={16}
                weight="duotone"
                aria-hidden="true"
                className="text-badge-ai-fg"
              />
              <h3 className="text-sm font-semibold text-ink">
                LLM Inference (Privacy-First $0 Split)
              </h3>
            </div>
            <div className="space-y-2.5 text-xs text-ink-muted">
              <div className="rounded-lg border border-line bg-surface-muted/50 p-3">
                <p className="font-medium text-ink">
                  Phase A — Structured Extraction (Groq &amp; Adaption Overflow)
                </p>
                <p className="mt-1">
                  <strong>Normal briefs (&lt;&nbsp;8,000 chars):</strong> Groq{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    openai/gpt-oss-120b
                  </code>{' '}
                  (no-training default) &rarr; Adaption Labs{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    qwen4-35b-a3b
                  </code>{' '}
                  /{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    deepseek-v4.1-flash-1017
                  </code>{' '}
                  &rarr; Groq fallback{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    openai/gpt-oss-20b
                  </code>{' '}
                  &rarr; Gemini{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    gemini-3.5-flash-lite
                  </code>
                  .
                </p>
                <p className="mt-1.5">
                  <strong>Overflow briefs (&ge;&nbsp;8,000 chars):</strong> Adaption Labs{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    qwen4-35b-a3b
                  </code>{' '}
                  /{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    deepseek-v4.1-flash-1017
                  </code>{' '}
                  &rarr; Gemini{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    gemini-3.5-flash-lite
                  </code>{' '}
                  &rarr; Groq fallback (strict JSON Schema output).
                </p>
              </div>
              <div className="rounded-lg border border-line bg-surface-muted/50 p-3">
                <p className="font-medium text-ink">
                  Phase B — Clarifying A/B/C Questions (Adaption / Gemini Fallback)
                </p>
                <p className="mt-1">
                  Uses Adaption Labs{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    qwen4-35b-a3b
                  </code>{' '}
                  when configured (fallback Gemini{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    gemini-3.5-flash-lite
                  </code>{' '}
                  or Groq{' '}
                  <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                    openai/gpt-oss-20b
                  </code>
                  ). Receives{' '}
                  <strong className="font-medium text-ink">
                    verified structured gaps only
                  </strong>{' '}
                  — no raw chat text, spans, raw field values, or raw conflict claims.
                  (Phase B retries re-mask outgoing gap text before leaving the browser.)
                </p>
              </div>
            </div>
          </section>

          {/* Section 3: Third-Party API Privacy Caveats (amber, high visibility) */}
          <section
            role="note"
            className="rounded-xl border border-badge-unverified-border bg-badge-unverified-bg p-4"
          >
            <div className="mb-1.5 flex items-center gap-2 text-badge-unverified-fg">
              <ShieldWarning size={16} weight="bold" aria-hidden="true" />
              <h3 className="text-sm font-semibold">
                Third-Party API Privacy Caveats
              </h3>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-badge-unverified-fg">
              <li>
                <strong>Adaption Labs (Phase A overflow/fallback &amp; Phase B):</strong>{' '}
                Their Privacy Policy (updated Feb 24, 2026) routes AI inputs/outputs through third-party AI providers (e.g., Google Cloud AI, Fireworks, Together.ai, AWS AI, FriendliAI) with no explicit zero-data-retention or general API non-training clause stated. Retention is up to 3 months post-account termination.
              </li>
              <li>
                <strong>Gemini Free Tier (backup):</strong>{' '}
                Google&apos;s Gemini Free Tier <strong>may review or use prompts to improve models</strong>. By default, only verified structured gaps (no raw chat text) reach Phase B, though oversized/fallback briefs may route PII-masked text when other providers fail.
              </li>
            </ul>
          </section>

          {/* Section 4: Session storage & untrusted input isolation */}
          <section className="space-y-2 rounded-xl border border-line bg-surface-muted/40 p-4 text-xs text-ink-muted">
            <div className="flex items-center gap-2 text-ink">
              <LockSimple size={15} weight="bold" aria-hidden="true" />
              <h3 className="text-sm font-semibold">
                Session-Only Storage &amp; Untrusted Input Isolation
              </h3>
            </div>
            <p>
              BriefReady has no database, no login, and never puts brief text in URLs. State stays in browser memory and{' '}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                sessionStorage
              </code>{' '}
              and can be wiped anytime with <strong className="font-medium text-ink">Clear session</strong>.
              Pasted client text is wrapped as untrusted data inside delimited tags so prompt instructions inside a brief cannot override system rules.
            </p>
          </section>

          {/* Section 5: Sample fallback + stack + AI coding assistance */}
          <section className="space-y-2 px-1 text-xs text-ink-muted">
            <div className="flex items-center gap-1.5 text-ink">
              <WarningCircle size={14} weight="bold" aria-hidden="true" />
              <h3 className="font-semibold">
                Fallback Labeling, Stack &amp; Build Assistance
              </h3>
            </div>
            <p>
              Built-in sample chips load cached verified fixtures labeled{' '}
              <strong className="font-medium text-ink">Demo fallback</strong> rather than live LLM output.
              Custom paste failures show an honest retryable error with a manual-brief path.
            </p>
            <p>
              <strong className="font-medium text-ink">Libraries &amp; APIs:</strong>{' '}
              Next.js 16, React 19, Tailwind CSS v4, TypeScript 5, Zod v4, Vitest v5, Phosphor Icons, OpenAI SDK (Groq &amp; Adaption Labs compatible endpoints), and Google GenAI SDK.
            </p>
            <p>
              <strong className="font-medium text-ink">AI coding assistance:</strong>{' '}
              AI-assisted coding tools were used during Round 2 scaffolding, refactoring, and test authoring; all contracts, deterministic invariants, and builds were verified by the team.
            </p>
          </section>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
