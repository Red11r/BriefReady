'use client';

import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle,
  CircleDashed,
  Lightning,
  ShieldCheck,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useWorkspace } from '@/components/workspace/WorkspaceProvider';
import { maskPii } from '@/lib/pii';
import { hinglishWhatsappSample } from '@/lib/samples/hinglish-whatsapp';

type SampleMode = 'hinglish-whatsapp' | 'contradictory-email';
type StepTone = 'override' | 'verified' | 'unverified' | 'clash' | 'missing';

interface PreviewStep {
  id: string;
  shortLabel: string;
  tag: string;
  title: string;
  before: string;
  after: string;
  operator: 'arrow' | 'conflict' | 'blocked';
  note: string;
  tone: StepTone;
  sourceQuote: string | null;
}

const STEP_DURATION_MS = 4600;

const TONE_STYLE: Record<
  StepTone,
  {
    text: string;
    bg: string;
    border: string;
    bar: string;
  }
> = {
  override: {
    text: 'text-badge-override-fg',
    bg: 'bg-badge-override-bg',
    border: 'border-badge-override-border',
    bar: 'bg-badge-override-fg',
  },
  verified: {
    text: 'text-badge-verified-fg',
    bg: 'bg-badge-verified-bg',
    border: 'border-badge-verified-border',
    bar: 'bg-badge-verified-fg',
  },
  unverified: {
    text: 'text-badge-unverified-fg',
    bg: 'bg-badge-unverified-bg',
    border: 'border-badge-unverified-border',
    bar: 'bg-badge-unverified-fg',
  },
  clash: {
    text: 'text-badge-clash-fg',
    bg: 'bg-badge-clash-bg',
    border: 'border-badge-clash-border',
    bar: 'bg-badge-clash-fg',
  },
  missing: {
    text: 'text-ink-muted',
    bg: 'bg-ink/8',
    border: 'border-line-strong',
    bar: 'bg-ink',
  },
};

function ToneIcon({ tone }: { tone: StepTone }) {
  if (tone === 'override') {
    return <ShieldCheck size={14} weight="fill" aria-hidden="true" />;
  }
  if (tone === 'verified') {
    return <CheckCircle size={14} weight="fill" aria-hidden="true" />;
  }
  if (tone === 'unverified') {
    return <WarningCircle size={14} weight="bold" aria-hidden="true" />;
  }
  if (tone === 'clash') {
    return <Lightning size={14} weight="fill" aria-hidden="true" />;
  }
  return <CircleDashed size={14} weight="bold" aria-hidden="true" />;
}

const WHATSAPP_STEPS: readonly PreviewStep[] = [
  {
    id: 'hw-mask',
    shortLabel: 'Hide info',
    tag: 'Hidden',
    title: 'Private info hidden',
    before: 'rohan.demo@example.com',
    after: '[EMAIL_1]',
    operator: 'arrow',
    note: 'Emails and phone numbers are swapped out before anything leaves your device.',
    tone: 'override',
    sourceQuote: 'rohan.demo@example.com',
  },
  {
    id: 'hw-verify',
    shortLabel: 'Verify',
    tag: 'Checked',
    title: 'Really in the chat',
    before: '“Razorpay”',
    after: 'Kept in brief',
    operator: 'arrow',
    note: 'This matches the exact message, so it goes straight into your spec.',
    tone: 'verified',
    sourceQuote: 'Razorpay',
  },
  {
    id: 'hw-catch',
    shortLabel: 'Catch fake',
    tag: 'Flagged',
    title: 'Made-up item caught',
    before: '“Instagram sync”',
    after: 'Not in chat',
    operator: 'blocked',
    note: 'Absent from the message — flagged so you never quote work nobody asked for.',
    tone: 'unverified',
    sourceQuote: null,
  },
  {
    id: 'hw-tbc',
    shortLabel: 'Missing',
    tag: 'Missing',
    title: 'Left blank on purpose',
    before: 'Budget',
    after: 'Ask client',
    operator: 'arrow',
    note: 'No price or deadline was shared, so nothing gets guessed.',
    tone: 'missing',
    sourceQuote: 'Budget dekhte hain',
  },
];

const EMAIL_STEPS: readonly PreviewStep[] = [
  {
    id: 'ce-budget',
    shortLabel: 'Budget clash',
    tag: 'Clash',
    title: 'Budget doesn’t match',
    before: '₹15,000 fixed',
    after: 'Full delivery app',
    operator: 'conflict',
    note: '₹15,000 won’t cover a Swiggy-like app, so you’re prompted to ask first.',
    tone: 'clash',
    sourceQuote: '₹15,000 fixed',
  },
  {
    id: 'ce-timeline',
    shortLabel: 'Time clash',
    tag: 'Clash',
    title: 'Deadline is too tight',
    before: 'This Friday',
    after: '3 apps + live GPS',
    operator: 'conflict',
    note: 'Shipping three apps with GPS by Friday isn’t realistic — flagged right away.',
    tone: 'clash',
    sourceQuote: 'live in production by this Friday',
  },
  {
    id: 'ce-platform',
    shortLabel: 'Verify',
    tag: 'Checked',
    title: 'Really in the email',
    before: '“iOS and Android”',
    after: 'Kept in brief',
    operator: 'arrow',
    note: 'Clear facts that appear word-for-word are marked checked automatically.',
    tone: 'verified',
    sourceQuote: 'works on both iOS and Android',
  },
  {
    id: 'ce-stack',
    shortLabel: 'Missing',
    tag: 'Missing',
    title: 'Left blank on purpose',
    before: 'Hosting & stack',
    after: 'Ask client',
    operator: 'arrow',
    note: 'The email asks for 50,000 users without naming a stack or hosting budget.',
    tone: 'missing',
    sourceQuote: 'scales to 50,000 users on day one',
  },
];

function HighlightedSource({
  activeStep,
  mode,
  maskedEmail,
  maskedPhone,
}: {
  activeStep: PreviewStep;
  mode: SampleMode;
  maskedEmail: string;
  maskedPhone: string;
}) {
  const tone = TONE_STYLE[activeStep.tone];

  const mark = (text: string, targetQuote: string): ReactNode => {
    const isHit = activeStep.sourceQuote === targetQuote;
    if (!isHit) return text;
    return (
      <mark
        className={`rounded px-1 py-0.5 font-medium ${tone.bg} ${tone.text} ring-1 ${tone.border}`}
      >
        {text}
      </mark>
    );
  };

  if (mode === 'hinglish-whatsapp') {
    const showMasked = activeStep.id !== 'hw-mask';
    return (
      <div className="space-y-2.5 text-[13.5px] leading-[1.65] text-ink-muted">
        <p>
          Bhai ek mast sa site chahiye apni sneaker reselling shop ke liye.
        </p>
        <p>
          Customers shoes browse karein, WhatsApp pe message karein, aur{' '}
          {mark('Razorpay', 'Razorpay')} se payment ho jaye.
        </p>
        <p>
          {mark('Budget dekhte hain', 'Budget dekhte hain')} pehle design
          dikhao, deadline ka koi scene nahi abhi.
        </p>
        <p className="font-mono text-[11.5px] leading-relaxed text-ink-subtle">
          <span className="block">
            {mark(
              showMasked ? maskedEmail : 'rohan.demo@example.com',
              'rohan.demo@example.com',
            )}
          </span>
          <span className="block">
            {showMasked ? maskedPhone : '+91 98765 43210'}
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-[13.5px] leading-[1.65] text-ink-muted">
      <p>
        We need a full Swiggy-like food delivery clone with rider GPS tracking
        and live order updates.
      </p>
      <p>
        Must be{' '}
        {mark(
          'live in production by this Friday',
          'live in production by this Friday',
        )}{' '}
        for our investor demo.
      </p>
      <p>
        Total budget is {mark('₹15,000 fixed', '₹15,000 fixed')}. Make sure it{' '}
        {mark(
          'scales to 50,000 users on day one',
          'scales to 50,000 users on day one',
        )}{' '}
        and {mark('works on both iOS and Android', 'works on both iOS and Android')}.
      </p>
    </div>
  );
}

export function TracePreview() {
  const { handleSelectSample } = useWorkspace();
  const [mode, setMode] = useState<SampleMode>('hinglish-whatsapp');
  const [stepIndex, setStepIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);

  const steps = mode === 'hinglish-whatsapp' ? WHATSAPP_STEPS : EMAIL_STEPS;
  const activeStep = steps[stepIndex] ?? steps[0];
  const tone = TONE_STYLE[activeStep.tone];

  const maskedHinglish = useMemo(
    () =>
      maskPii(hinglishWhatsappSample.rawText, {
        maskEmails: true,
        maskPhones: true,
      }),
    [],
  );

  const maskedEmail =
    maskedHinglish.piiEntries.find((e) => e.kind === 'email')?.placeholder ??
    '[EMAIL_1]';
  const maskedPhone =
    maskedHinglish.piiEntries.find((e) => e.kind === 'phone')?.placeholder ??
    '[PHONE_1]';

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (isPaused || reducedMotion) return;
    const timer = window.setTimeout(() => {
      setStepIndex((prev) => (prev + 1) % steps.length);
      setCycleKey((k) => k + 1);
    }, STEP_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [stepIndex, isPaused, reducedMotion, steps.length, mode]);

  const handleModeChange = useCallback((nextMode: SampleMode) => {
    setMode(nextMode);
    setStepIndex(0);
    setCycleKey((k) => k + 1);
  }, []);

  const handleStepSelect = useCallback((idx: number) => {
    setStepIndex(idx);
    setCycleKey((k) => k + 1);
  }, []);

  return (
    <div
      className="overflow-hidden rounded-2xl border border-line bg-surface-muted/70"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Clean top bar */}
      <div className="flex items-center justify-between gap-4 border-b border-line px-5">
        <div
          role="tablist"
          aria-label="Preview sample brief"
          className="flex items-center gap-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'hinglish-whatsapp'}
            onClick={() => handleModeChange('hinglish-whatsapp')}
            className={`relative py-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              mode === 'hinglish-whatsapp'
                ? 'text-ink'
                : 'text-ink-subtle hover:text-ink-muted'
            }`}
          >
            WhatsApp chat
            {mode === 'hinglish-whatsapp' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[1.5px] bg-ink"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'contradictory-email'}
            onClick={() => handleModeChange('contradictory-email')}
            className={`relative py-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              mode === 'contradictory-email'
                ? 'text-ink'
                : 'text-ink-subtle hover:text-ink-muted'
            }`}
          >
            Client email
            {mode === 'contradictory-email' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[1.5px] bg-ink"
              />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleSelectSample(mode, true)}
          className="inline-flex shrink-0 items-center gap-1 py-3 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <span>Try sample</span>
          <ArrowUpRight size={13} weight="bold" aria-hidden="true" />
        </button>
      </div>

      {/* Fixed-height split stage: exact 50/50 seam aligned with footer bar */}
      <div className="grid grid-cols-1 md:h-[312px] md:grid-cols-2">
        {/* Left: Client message */}
        <div className="flex min-h-[210px] flex-col justify-center gap-4 border-b border-line p-6 md:min-h-0 md:border-b-0 md:border-r">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-subtle">
            Client sent
          </span>
          <HighlightedSource
            activeStep={activeStep}
            mode={mode}
            maskedEmail={maskedEmail}
            maskedPhone={maskedPhone}
          />
        </div>

        {/* Right: Single plain-English takeaway */}
        <div className="flex min-h-[210px] flex-col justify-center gap-4 bg-void/45 p-6 md:min-h-0">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${tone.text}`}
          >
            <ToneIcon tone={activeStep.tone} />
            <span>{activeStep.tag}</span>
          </span>

          <h3 className="font-display text-2xl font-medium tracking-[-0.02em] text-ink">
            {activeStep.title}
          </h3>

          <div className="flex flex-wrap items-center gap-2 border-y border-line py-2.5 font-mono text-[11.5px]">
            <span className="truncate text-ink-muted">{activeStep.before}</span>
            {activeStep.operator === 'arrow' && (
              <ArrowRight
                size={13}
                aria-hidden="true"
                className={`shrink-0 ${tone.text}`}
              />
            )}
            {activeStep.operator === 'conflict' && (
              <span
                aria-label="conflicts with"
                className={`shrink-0 font-semibold ${tone.text}`}
              >
                vs
              </span>
            )}
            {activeStep.operator === 'blocked' && (
              <X
                size={13}
                weight="bold"
                aria-hidden="true"
                className={`shrink-0 ${tone.text}`}
              />
            )}
            <span className={`truncate font-medium ${tone.text}`}>
              {activeStep.after}
            </span>
          </div>

          <p className="text-[13.5px] leading-relaxed text-ink-muted">
            {activeStep.note}
          </p>
        </div>
      </div>

      {/* 4-step interactive bar with visible filling progress line */}
      <div
        role="group"
        aria-label="Walkthrough steps"
        className="grid grid-cols-2 border-t border-line sm:grid-cols-4"
      >
        {steps.map((step, idx) => {
          const isActive = idx === stepIndex;
          const stepTone = TONE_STYLE[step.tone];

          return (
            <button
              key={step.id}
              type="button"
              onClick={() => handleStepSelect(idx)}
              aria-pressed={isActive}
              className={`group relative flex flex-col gap-0.5 border-b border-r border-line px-4 py-3 text-left transition-colors last:border-r-0 sm:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                isActive ? 'bg-surface/75' : 'hover:bg-surface/40'
              }`}
            >
              <span className="font-mono text-[10px] tabular-nums text-ink-subtle">
                0{idx + 1}
              </span>
              <span
                className={`text-xs font-medium transition-colors ${
                  isActive
                    ? 'text-ink'
                    : 'text-ink-muted group-hover:text-ink'
                }`}
              >
                {step.shortLabel}
              </span>

              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-line/60"
              >
                {isActive && (
                  <span
                    key={`${mode}-${step.id}-${cycleKey}`}
                    className={`block h-full w-full origin-left ${stepTone.bar} ${
                      reducedMotion ? '' : 'trace-progress-bar'
                    }`}
                    style={{
                      animationDuration: `${STEP_DURATION_MS}ms`,
                      animationPlayState: isPaused ? 'paused' : 'running',
                    }}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
