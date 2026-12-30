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
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator';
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
    underline: string;
    bar: string;
  }
> = {
  override: {
    text: 'text-badge-override-fg',
    bg: 'bg-badge-override-bg',
    border: 'border-badge-override-border',
    underline: 'border-badge-override-fg/75',
    bar: 'bg-badge-override-fg',
  },
  verified: {
    text: 'text-badge-verified-fg',
    bg: 'bg-badge-verified-bg',
    border: 'border-badge-verified-border',
    underline: 'border-badge-verified-fg/70',
    bar: 'bg-badge-verified-fg',
  },
  unverified: {
    text: 'text-badge-unverified-fg',
    bg: 'bg-badge-unverified-bg',
    border: 'border-badge-unverified-border',
    underline: 'border-dashed border-badge-unverified-fg/75',
    bar: 'bg-badge-unverified-fg',
  },
  clash: {
    text: 'text-badge-clash-fg',
    bg: 'bg-badge-clash-bg',
    border: 'border-badge-clash-border',
    underline: 'border-badge-clash-fg/85',
    bar: 'bg-badge-clash-fg',
  },
  missing: {
    text: 'text-ink-muted',
    bg: 'bg-ink/8',
    border: 'border-line-strong',
    underline: 'border-ink-muted/65',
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
    before: 'email & phone',
    after: '[EMAIL_1], [PHONE_1]',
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

  const mark = (
    text: string,
    targetQuote: string | readonly string[],
  ): ReactNode => {
    const isHit =
      activeStep.sourceQuote !== null &&
      (typeof targetQuote === 'string'
        ? activeStep.sourceQuote === targetQuote
        : targetQuote.includes(activeStep.sourceQuote));
    return (
      <span
        className={`rounded-[2px] box-decoration-clone border-b py-[1px] transition-[background-color,color,border-color] duration-300 ease-[var(--ease-out)] ${
          isHit
            ? `${tone.bg} ${tone.text} ${tone.underline}`
            : 'border-transparent bg-transparent'
        }`}
      >
        {text}
      </span>
    );
  };

  if (mode === 'hinglish-whatsapp') {
    const showMasked = activeStep.id !== 'hw-mask';
    const isMaskStep = activeStep.id === 'hw-mask';
    return (
      <div className="space-y-2.5 text-[13.5px] leading-[1.68] text-ink-muted">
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
        <p className="space-y-1.5 font-mono text-[11.5px] leading-relaxed text-ink-subtle">
          <span className="block">
            {mark(
              showMasked ? maskedEmail : 'rohan.demo@example.com',
              isMaskStep ? ['rohan.demo@example.com'] : [],
            )}
          </span>
          <span className="block">
            {mark(
              showMasked ? maskedPhone : '+91 98765 43210',
              isMaskStep ? ['rohan.demo@example.com'] : [],
            )}
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-[13.5px] leading-[1.68] text-ink-muted">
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
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [stepIndex, setStepIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);

  const tabListRef = useRef<HTMLDivElement | null>(null);
  const waTabRef = useRef<HTMLButtonElement | null>(null);
  const emailTabRef = useRef<HTMLButtonElement | null>(null);
  const activeTabRef = mode === 'hinglish-whatsapp' ? waTabRef : emailTabRef;
  const tabIndicator = useSlidingIndicator(
    tabListRef,
    activeTabRef,
    mode,
    'x',
  );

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

  const advanceStep = useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex(stepIndex + 1);
    } else {
      const nextMode: SampleMode =
        mode === 'hinglish-whatsapp'
          ? 'contradictory-email'
          : 'hinglish-whatsapp';
      setSlideDir(nextMode === 'contradictory-email' ? 1 : -1);
      setMode(nextMode);
      setStepIndex(0);
    }
    setCycleKey((k) => k + 1);
  }, [stepIndex, steps.length, mode]);

  const handleModeChange = useCallback(
    (nextMode: SampleMode) => {
      if (nextMode === mode) return;
      setSlideDir(nextMode === 'contradictory-email' ? 1 : -1);
      setMode(nextMode);
      setStepIndex(0);
      setCycleKey((k) => k + 1);
    },
    [mode],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      let nextMode: SampleMode | null = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        nextMode =
          mode === 'hinglish-whatsapp'
            ? 'contradictory-email'
            : 'hinglish-whatsapp';
      } else if (event.key === 'Home') {
        nextMode = 'hinglish-whatsapp';
      } else if (event.key === 'End') {
        nextMode = 'contradictory-email';
      }
      if (!nextMode) return;
      event.preventDefault();
      handleModeChange(nextMode);
      (nextMode === 'hinglish-whatsapp' ? waTabRef : emailTabRef).current?.focus();
    },
    [handleModeChange, mode],
  );

  const handleStepSelect = useCallback((idx: number) => {
    setStepIndex(idx);
    setCycleKey((k) => k + 1);
  }, []);

  return (
    <div
      data-pet-perch="card"
      className="overflow-hidden rounded-2xl border border-line bg-surface-muted/70 transition-colors duration-200 hover:border-line-strong"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Clean top bar */}
      <div className="flex items-center justify-between gap-4 border-b border-line px-5">
        <div
          ref={tabListRef}
          role="tablist"
          aria-label="Preview sample brief"
          className="relative flex items-center gap-5"
        >
          <button
            ref={waTabRef}
            id="trace-tab-whatsapp"
            type="button"
            role="tab"
            aria-selected={mode === 'hinglish-whatsapp'}
            aria-controls="trace-preview-panel"
            tabIndex={mode === 'hinglish-whatsapp' ? 0 : -1}
            onClick={() => handleModeChange('hinglish-whatsapp')}
            onKeyDown={handleTabKeyDown}
            className={`relative py-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              mode === 'hinglish-whatsapp'
                ? 'text-ink'
                : 'text-ink-subtle hover:text-ink-muted'
            }`}
          >
            WhatsApp chat
          </button>
          <button
            ref={emailTabRef}
            id="trace-tab-email"
            type="button"
            role="tab"
            aria-selected={mode === 'contradictory-email'}
            aria-controls="trace-preview-panel"
            tabIndex={mode === 'contradictory-email' ? 0 : -1}
            onClick={() => handleModeChange('contradictory-email')}
            onKeyDown={handleTabKeyDown}
            className={`relative py-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              mode === 'contradictory-email'
                ? 'text-ink'
                : 'text-ink-subtle hover:text-ink-muted'
            }`}
          >
            Client email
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
          onClick={() => handleSelectSample(mode, true)}
          className="group inline-flex shrink-0 items-center gap-1 py-3 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <span className="underline decoration-line-strong underline-offset-4 transition-colors group-hover:decoration-ink">
            Try sample
          </span>
          <ArrowUpRight
            size={13}
            weight="bold"
            aria-hidden="true"
            className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
          />
        </button>
      </div>

      {/* Fixed-height split stage: exact 50/50 seam aligned with footer bar */}
      <div
        id="trace-preview-panel"
        role="tabpanel"
        aria-labelledby={
          mode === 'hinglish-whatsapp'
            ? 'trace-tab-whatsapp'
            : 'trace-tab-email'
        }
        className="grid grid-cols-1 md:h-[260px] md:grid-cols-2 lg:h-[304px] xl:h-[280px]"
      >
        {/* Left: Client message */}
        <div className="flex min-h-[196px] flex-col justify-center border-b border-line px-6 py-5 md:min-h-0 md:border-b-0 md:border-r">
          <div
            key={mode}
            className="trace-source-enter"
            style={
              {
                '--trace-slide-x': `${slideDir * 10}px`,
              } as CSSProperties
            }
          >
            <HighlightedSource
              activeStep={activeStep}
              mode={mode}
              maskedEmail={maskedEmail}
              maskedPhone={maskedPhone}
            />
          </div>
        </div>

        {/* Right: Single plain-English takeaway */}
        <div className="flex min-h-[196px] flex-col justify-center bg-void/45 px-6 py-5 md:min-h-0">
          <div
            key={`${mode}-${activeStep.id}`}
            className="trace-panel-enter flex flex-col gap-3.5"
          >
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
              className={`group relative flex min-h-[54px] flex-col justify-center overflow-hidden border-b border-r border-line px-4 py-3 text-left transition-[background-color,scale] duration-150 ease-[var(--ease-out)] active:scale-[0.99] last:border-r-0 sm:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink motion-reduce:active:scale-100 ${
                isActive ? 'bg-surface/75' : 'hover:bg-surface/40'
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none select-none absolute right-2.5 top-1/2 -translate-y-1/2 font-display text-[2.65rem] font-medium leading-[0.82] tracking-[-0.05em] tabular-nums transition-colors ${
                  isActive
                    ? 'text-ink/[0.11]'
                    : 'text-ink/[0.06] group-hover:text-ink/[0.09]'
                }`}
              >
                0{idx + 1}
              </span>
              <span
                className={`relative z-10 text-xs font-medium transition-colors ${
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
                    onAnimationEnd={(event) => {
                      if (
                        !reducedMotion &&
                        event.animationName === 'traceStepProgress'
                      ) {
                        advanceStep();
                      }
                    }}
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
