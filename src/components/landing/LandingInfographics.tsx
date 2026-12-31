'use client';

import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Prohibit,
  X,
} from '@phosphor-icons/react';
import Link from 'next/link';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import {
  formatEmailFollowUp,
  formatWhatsAppFollowUp,
} from '@/lib/copy-templates';
import type { ClarifyingQuestion } from '@/lib/contracts';

function useRevealOnScroll<T extends HTMLElement>(threshold = 0.05) {
  const ref = useRef<T | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      el.getBoundingClientRect().top < window.innerHeight
    ) {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some(
            (entry) =>
              entry.isIntersecting ||
              entry.boundingClientRect.top < window.innerHeight,
          )
        ) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: '0px 0px -24px 0px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, revealed };
}

function useCountUp(
  target: number,
  active: boolean,
  durationMs: number,
  delayMs: number,
) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!active) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(target);
      return;
    }

    let rafId = 0;
    let startTime: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsed = now - startTime - delayMs;
      if (elapsed <= 0) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const progress = Math.min(elapsed / durationMs, 1);
      // Cubic ease-out paired with var(--ease-out) bar sweep
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, delayMs, durationMs, target]);

  return value;
}

const STEPS = [
  {
    number: '1',
    title: 'Hide private info',
    body: 'Before anything leaves your computer, client emails and phone numbers are swapped for safe placeholders.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2 text-ink-muted">
          <span className="truncate">rohan.demo@example.com</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-badge-override-fg"
          />
          <span className="shrink-0 font-medium text-badge-override-fg">
            [EMAIL_1]
          </span>
        </div>
        <div className="flex items-center gap-2 text-ink-muted">
          <span className="truncate">+91 98765 43210</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-badge-override-fg"
          />
          <span className="shrink-0 font-medium text-badge-override-fg">
            [PHONE_1]
          </span>
        </div>
      </div>
    ),
  },
  {
    number: '2',
    title: 'Check every claim',
    body: 'AI reads the masked message and pulls out facts. Then simple code checks if each quote is really in the chat — made-up items get flagged.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2">
          <Check
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-verified-fg"
          />
          <span className="text-ink">&ldquo;Razorpay&rdquo;</span>
          <span className="text-ink-subtle">— in chat</span>
        </div>
        <div className="flex items-center gap-2">
          <X
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-unverified-fg"
          />
          <span className="text-ink-muted">&ldquo;Instagram sync&rdquo;</span>
          <span className="text-badge-unverified-fg">— not found</span>
        </div>
      </div>
    ),
  },
  {
    number: '3',
    title: 'Ask what’s missing',
    body: 'Only the list of missing or clashing points goes to write quick A/B/C questions for your client — never the full conversation.',
    example: (
      <div className="space-y-2 font-mono text-[11.5px]">
        <div className="flex items-center gap-2 text-ink">
          <span className="text-ink-muted">Budget missing</span>
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="shrink-0 text-ink-subtle"
          />
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line-strong text-[10.5px]">
              A
            </span>
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line text-[10.5px] text-ink-muted">
              B
            </span>
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line text-[10.5px] text-ink-subtle">
              C
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2 text-ink-subtle">
          <Prohibit
            size={13}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-badge-clash-fg"
          />
          <span className="line-through decoration-ink-subtle/50">
            Full chat &amp; contact info
          </span>
        </div>
      </div>
    ),
  },
] as const;

export function HowItWorksInfographic() {
  return (
    <div>
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end lg:gap-10">
        <h2 className="font-display text-[clamp(2.2rem,4.5vw,3.6rem)] font-medium leading-[1.03] tracking-[-0.03em] text-ink">
          How it works in 3 steps.
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-ink-muted sm:text-base lg:text-right">
          AI helps read messy messages, but plain code double-checks every claim
          before you trust it.
        </p>
      </div>

      <div className="mt-12 grid border-y border-line md:grid-cols-3 md:divide-x md:divide-line">
        {STEPS.map((step, index) => (
          <div
            key={step.number}
            className="relative flex flex-col justify-between gap-7 overflow-hidden border-b border-line py-8 last:border-b-0 md:border-b-0 md:px-8 md:first:pl-0 md:last:pr-0"
          >
            <span
              aria-hidden="true"
              className={`step-numeral-parallax pointer-events-none select-none absolute top-3 font-display text-[clamp(5.25rem,8vw,7.5rem)] font-medium leading-[0.82] tracking-[-0.05em] text-ink/[0.07] tabular-nums ${
                index === STEPS.length - 1 ? 'right-0' : 'right-0 md:right-8'
              }`}
            >
              0{step.number}
            </span>

            <div className="relative z-10 pt-2">
              <h3 className="font-display text-2xl font-medium tracking-[-0.02em] text-ink">
                {step.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
                {step.body}
              </p>
            </div>

            <div className="relative z-10 rounded-xl border border-line bg-surface-muted/55 p-4 transition-colors duration-200 hover:border-line-strong">
              {step.example}
            </div>
          </div>
        ))}
      </div>

      <p className="mt-6 text-sm text-ink-muted">
        Want the technical details and AI provider rules?{' '}
        <Link
          href="/privacy"
          className="group inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <span>Privacy &amp; AI Disclosure</span>
          <ArrowUpRight
            size={13}
            weight="bold"
            aria-hidden="true"
            className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
          />
        </Link>
      </p>
    </div>
  );
}

interface ReadinessRowProps {
  label: string;
  tag: string;
  note: string;
  score: number;
  barColor: string;
  revealed: boolean;
  delayMs: number;
  durationMs: number;
  onSelect: () => void;
}

function ReadinessRow({
  label,
  tag,
  note,
  score,
  barColor,
  revealed,
  delayMs,
  durationMs,
  onSelect,
}: ReadinessRowProps) {
  const displayScore = useCountUp(score, revealed, durationMs, delayMs);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-5 px-6 py-4 text-left transition-[background-color,scale] duration-150 ease-[var(--ease-out)] hover:bg-surface/45 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-ink">
            <span className="truncate">{label}</span>
            <span className="hidden shrink-0 font-mono text-[10.5px] font-normal text-ink-subtle sm:inline">
              {tag}
            </span>
            <ArrowUpRight
              size={12}
              weight="bold"
              aria-hidden="true"
              className="shrink-0 text-ink-subtle transition-[color,translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink group-focus-visible:text-ink motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
            />
          </span>
          <span className="shrink-0 text-xs text-ink-muted">{note}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
          <div
            data-revealed={revealed}
            className={`readiness-bar h-full rounded-full ${barColor}`}
            style={
              {
                width: `${score}%`,
                '--bar-delay': `${delayMs}ms`,
                '--bar-dur': `${durationMs}ms`,
              } as CSSProperties
            }
          />
        </div>
      </div>

      <span className="min-w-[3.2ch] text-right font-display text-2xl font-medium tabular-nums tracking-[-0.03em] text-ink">
        {displayScore}%
      </span>
    </button>
  );
}

const LANDING_SAMPLE_ROWS = [
  {
    id: 'one-liner',
    label: 'Ultra-Short 1-Liner',
    tag: 'Zero Assumptions',
    note: '4 open blockers',
    score: 18,
    barColor: 'bg-ink-muted',
    delayMs: 0,
    durationMs: 560,
  },
  {
    id: 'contradictory-email',
    label: 'Contradictory Email',
    tag: 'Scope-Clash',
    note: '2 Scope-Clashes',
    score: 52,
    barColor: 'bg-badge-clash-fg',
    delayMs: 70,
    durationMs: 650,
  },
  {
    id: 'hinglish-whatsapp',
    label: 'Hinglish WhatsApp',
    tag: 'Slang + PII Demo',
    note: '1 unverified claim',
    score: 55,
    barColor: 'bg-badge-unverified-fg',
    delayMs: 140,
    durationMs: 740,
  },
  {
    id: 'rich-brief',
    label: 'Rich Website Brief',
    tag: 'High Readiness',
    note: 'All key fields verified',
    score: 98,
    barColor: 'bg-badge-verified-fg',
    delayMs: 210,
    durationMs: 830,
  },
] as const;

const PREVIEW_QUESTIONS: readonly ClarifyingQuestion[] = [
  {
    id: 'preview-q-1',
    rank: 1,
    prompt:
      'Which ballpark budget bracket fits this sneaker site so we scope the design appropriately?',
    whyItMatters:
      'Budget decides whether a lightweight catalog + Razorpay link or a custom storefront makes sense.',
    linkedGapIds: [],
    options: [
      {
        id: 'preview-q-1-a',
        label: 'A',
        text: 'Under ₹25,000 — clean single-page catalog with WhatsApp & Razorpay payment link',
        impact: 'Keeps cost low and skips cart/account backend.',
      },
      {
        id: 'preview-q-1-b',
        label: 'B',
        text: '₹25,000–₹60,000 — multi-page catalog, size filters, and Razorpay checkout',
        impact: 'Supports full browsing and direct online checkout.',
      },
      {
        id: 'preview-q-1-c',
        label: 'C',
        text: '₹60,000+ — custom storefront with inventory admin panel',
        impact: 'Adds seller dashboard and stock tracking.',
      },
    ],
    selectedOptionId: null,
    resolvedValue: null,
  },
  {
    id: 'preview-q-2',
    rank: 2,
    prompt: 'When do you want the initial design preview and live launch ready?',
    whyItMatters:
      'Design-first review needs a clear date so work can be scheduled without drifting.',
    linkedGapIds: [],
    options: [
      {
        id: 'preview-q-2-a',
        label: 'A',
        text: 'Within 2 weeks (fast MVP launch)',
        impact: 'Prioritizes template speed over bespoke animations.',
      },
      {
        id: 'preview-q-2-b',
        label: 'B',
        text: '3–4 weeks (design review in week 1, build in weeks 2–4)',
        impact: 'Allows a dedicated design approval checkpoint.',
      },
      {
        id: 'preview-q-2-c',
        label: 'C',
        text: 'No fixed date yet — schedule design preview first, decide launch later',
        impact: 'Quotes design sprint separately from development.',
      },
    ],
    selectedOptionId: null,
    resolvedValue: null,
  },
];

export function ReadinessInfographic() {
  const { handleSelectSample } = useWorkspace();
  const { ref, revealed } = useRevealOnScroll<HTMLDivElement>(0.12);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:items-center lg:gap-14">
      <div className="max-w-md">
        <h2 className="font-display text-[clamp(2rem,3.4vw,2.75rem)] font-medium leading-[1.06] tracking-[-0.025em] text-ink">
          Readiness tracks evidence, not length.
        </h2>
        <p className="mt-4 text-sm leading-relaxed text-ink-muted sm:text-base">
          Only verified quotes and user overrides raise the score. Click any of
          the 4 built-in briefs to inspect it inside the workspace.
        </p>
      </div>

      {/* All 4 real built-in samples — sweeps & counts up when scrolled into view */}
      <div
        ref={ref}
        data-pet-perch="card"
        className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface-muted/55 transition-colors duration-200 hover:border-line-strong"
      >
        {LANDING_SAMPLE_ROWS.map((item) => (
          <ReadinessRow
            key={item.id}
            label={item.label}
            tag={item.tag}
            note={item.note}
            score={item.score}
            barColor={item.barColor}
            revealed={revealed}
            delayMs={item.delayMs}
            durationMs={item.durationMs}
            onSelect={() => handleSelectSample(item.id, true)}
          />
        ))}
      </div>
    </div>
  );
}

export function OutputPreviewInfographic() {
  const { handleSelectSample } = useWorkspace();
  const [format, setFormat] = useState<'whatsapp' | 'email'>('whatsapp');
  const { copied, copy } = useCopyFeedback(1800);

  const preRef = useRef<HTMLPreElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const waTabRef = useRef<HTMLButtonElement | null>(null);
  const emailTabRef = useRef<HTMLButtonElement | null>(null);
  const activeTabRef = format === 'whatsapp' ? waTabRef : emailTabRef;
  const tabIndicator = useSlidingIndicator(
    tabListRef,
    activeTabRef,
    format,
    'x',
  );

  useEffect(() => {
    if (preRef.current) {
      preRef.current.scrollTop = 0;
    }
  }, [format]);

  const previewText = useMemo(() => {
    const options = {
      projectTitle: 'sneaker shop site',
      projectType: 'website' as const,
      piiEntries: [],
    };
    return format === 'whatsapp'
      ? formatWhatsAppFollowUp(PREVIEW_QUESTIONS, options)
      : formatEmailFollowUp(PREVIEW_QUESTIONS, options);
  }, [format]);

  const handleCopy = () => {
    void copy(previewText);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    let next: 'whatsapp' | 'email' | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      next = format === 'whatsapp' ? 'email' : 'whatsapp';
    } else if (event.key === 'Home') {
      next = 'whatsapp';
    } else if (event.key === 'End') {
      next = 'email';
    }
    if (!next) return;
    event.preventDefault();
    setFormat(next);
    (next === 'whatsapp' ? waTabRef : emailTabRef).current?.focus();
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:items-center lg:gap-14">
      <div className="max-w-md">
        <h2 className="font-display text-[clamp(2rem,3.4vw,2.75rem)] font-medium leading-[1.06] tracking-[-0.025em] text-ink">
          Copy. Paste. Lock scope.
        </h2>
        <p className="mt-4 text-sm leading-relaxed text-ink-muted sm:text-base">
          Every missing item and Scope-Clash turns into blocker-ranked A/B/C
          questions formatted straight for WhatsApp or email — plus a clean{' '}
          <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-ink">
            brief.json
          </code>{' '}
          export.
        </p>
        <button
          type="button"
          onClick={() => handleSelectSample('hinglish-whatsapp', true)}
          className="group mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <span>Try this sample in workspace</span>
          <ArrowUpRight
            size={14}
            weight="bold"
            aria-hidden="true"
            className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
          />
        </button>
      </div>

      {/* Real formatted output preview from formatWhatsAppFollowUp / formatEmailFollowUp */}
      <div className="overflow-hidden rounded-2xl border border-line bg-void/80 transition-colors duration-200 hover:border-line-strong">
        <div className="flex items-center justify-between gap-4 border-b border-line bg-surface-muted/50 px-5">
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Follow-up message format"
            className="relative flex items-center gap-5"
          >
            <button
              ref={waTabRef}
              id="output-tab-whatsapp"
              type="button"
              role="tab"
              aria-selected={format === 'whatsapp'}
              aria-controls="output-preview-panel"
              tabIndex={format === 'whatsapp' ? 0 : -1}
              onClick={() => setFormat('whatsapp')}
              onKeyDown={handleTabKeyDown}
              className={`relative py-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                format === 'whatsapp'
                  ? 'text-ink'
                  : 'text-ink-subtle hover:text-ink-muted'
              }`}
            >
              WhatsApp
            </button>
            <button
              ref={emailTabRef}
              id="output-tab-email"
              type="button"
              role="tab"
              aria-selected={format === 'email'}
              aria-controls="output-preview-panel"
              tabIndex={format === 'email' ? 0 : -1}
              onClick={() => setFormat('email')}
              onKeyDown={handleTabKeyDown}
              className={`relative py-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                format === 'email'
                  ? 'text-ink'
                  : 'text-ink-subtle hover:text-ink-muted'
              }`}
            >
              Email
            </button>

            {tabIndicator && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 left-0 h-[1.5px] bg-ink transition-[transform,width] duration-250 ease-[var(--ease-out)]"
                style={{
                  width: `${tabIndicator.size}px`,
                  transform: `translate3d(${tabIndicator.offset}px, 0, 0)`,
                }}
              />
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface/75 pl-[7px] pr-[9px] text-[11px] font-medium text-ink transition-[background-color,border-color,scale] duration-150 ease-[var(--ease-out)] hover:border-line-strong hover:bg-surface active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {copied ? (
              <>
                <Check
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className="text-badge-verified-fg"
                />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={12} aria-hidden="true" className="text-ink-muted" />
                <span>Copy</span>
              </>
            )}
          </button>
          <span className="sr-only" aria-live="polite">
            {copied ? 'Follow-up preview copied to clipboard' : ''}
          </span>
        </div>

        <pre
          ref={preRef}
          id="output-preview-panel"
          role="tabpanel"
          aria-labelledby={
            format === 'whatsapp' ? 'output-tab-whatsapp' : 'output-tab-email'
          }
          tabIndex={0}
          className="output-preview-scroller h-[260px] overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.65] text-ink/85 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink md:h-[280px]"
        >
          <span key={format} className="trace-panel-enter block px-5 py-4">
            {previewText}
          </span>
        </pre>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-muted/35 px-5 py-2.5 font-mono text-[10.5px] text-ink-subtle">
          <span>Generated from Hinglish WhatsApp sample</span>
          <span>Exports: WhatsApp · Email · brief.json</span>
        </div>
      </div>
    </div>
  );
}
