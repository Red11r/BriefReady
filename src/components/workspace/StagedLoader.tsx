'use client';

import {
  CheckCircle,
  CircleDashed,
  ListChecks,
  MagnifyingGlass,
  MinusCircle,
  Sparkle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { CLIENT_ABORT_MS } from '@/lib/constants';
import type { PhaseBStatus } from '@/lib/contracts';

export type AnalysisStage =
  | 'extracting'
  | 'verifying'
  | 'questions'
  | 'done';

export interface LoaderVerifySummary {
  verifiedQuotes: number;
  unverifiedQuotes: number;
  clashCount: number;
}

export interface LoaderState {
  stage: AnalysisStage;
  extractDurationMs: number | null;
  verifySummary: LoaderVerifySummary | null;
  phaseBStatus: PhaseBStatus | null;
  questionCount: number | null;
  isProjectRequest: boolean | null;
  isExiting: boolean;
}

export const INITIAL_LOADER_STATE: LoaderState = {
  stage: 'extracting',
  extractDurationMs: null,
  verifySummary: null,
  phaseBStatus: null,
  questionCount: null,
  isProjectRequest: null,
  isExiting: false,
};

export interface StagedLoaderProps {
  loaderState: LoaderState;
  onCancel: () => void;
  maskedCount: number;
}

type PipelineStepId = 'extracting' | 'verifying' | 'questions';

const STEPS: ReadonlyArray<{
  id: PipelineStepId;
  label: string;
  detail: string;
  Icon: typeof Sparkle;
}> = [
  {
    id: 'extracting',
    label: 'Extracting facts',
    detail: 'Pulling structured claims, gaps, and exact verbatim quotes.',
    Icon: Sparkle,
  },
  {
    id: 'verifying',
    label: 'Verifying quotes & clashes',
    detail: 'Checking every quote deterministically and running scope-clash rules.',
    Icon: MagnifyingGlass,
  },
  {
    id: 'questions',
    label: 'Generating blocker questions',
    detail: 'Ranking A/B/C follow-up questions from the brief and open gaps.',
    Icon: ListChecks,
  },
];

const STAGE_ORDER: Record<AnalysisStage, number> = {
  extracting: 0,
  verifying: 1,
  questions: 2,
  done: 3,
};

const MAX_SECONDS = Math.round(CLIENT_ABORT_MS / 1_000);
const VERIFY_ANIM_MS = 650;

function formatVerifySummary(summary: LoaderVerifySummary): string {
  const parts: string[] = [`${summary.verifiedQuotes} verified`];
  if (summary.unverifiedQuotes > 0) {
    parts.push(`${summary.unverifiedQuotes} unverified`);
  }
  if (summary.clashCount > 0) {
    parts.push(
      `${summary.clashCount} ${summary.clashCount === 1 ? 'clash' : 'clashes'}`,
    );
  }
  return parts.join(' · ');
}

function getSegmentFill(
  stepId: PipelineStepId,
  stage: AnalysisStage,
  stageElapsedMs: number,
  phaseBStatus: PhaseBStatus | null,
): number {
  const stepIdx = STAGE_ORDER[stepId];
  const activeIdx = STAGE_ORDER[stage];

  if (stepIdx < activeIdx) {
    return 1;
  }
  if (stepIdx > activeIdx) {
    return 0;
  }

  // Active step starts from a small visible sliver and progresses live
  if (stepId === 'extracting') {
    return 0.06 + 0.86 * (1 - Math.exp(-stageElapsedMs / 3_800));
  }
  if (stepId === 'verifying') {
    const t = Math.max(0, Math.min(1, stageElapsedMs / VERIFY_ANIM_MS));
    return 0.08 + 0.9 * (1 - (1 - t) ** 2.1);
  }
  if (phaseBStatus === 'skipped') {
    return 1;
  }
  return 0.08 + 0.84 * (1 - Math.exp(-stageElapsedMs / 2_800));
}

function getHeadingText(loaderState: LoaderState): string {
  if (loaderState.stage === 'extracting') return 'Extracting facts…';
  if (loaderState.stage === 'verifying') return 'Verifying quotes…';
  if (loaderState.stage === 'questions') return 'Generating questions…';
  if (loaderState.isProjectRequest === false) return 'Not a project brief';
  return 'Brief ready';
}

function getReassuranceNote(
  loaderState: LoaderState,
  elapsedSec: number,
): string {
  if (loaderState.stage === 'done') {
    if (loaderState.isProjectRequest === false) {
      return 'No project request detected — opening guidance view.';
    }
    if (loaderState.phaseBStatus === 'failed') {
      return 'Facts verified. Questions can be retried inside the workspace.';
    }
    return 'All checks complete — opening workspace.';
  }
  if (loaderState.stage === 'verifying') {
    return 'Running deterministic substring & scope-clash verification.';
  }
  if (loaderState.stage === 'questions') {
    return 'Ranking follow-up questions from the brief and open gaps.';
  }
  if (elapsedSec >= 13) {
    return 'Still extracting — trying backup provider before the timeout safeguard.';
  }
  if (elapsedSec >= 6) {
    return 'Taking a moment — larger or messier briefs need an extra pass.';
  }
  return 'Reading client text and mapping exact verbatim quotes.';
}

export function StagedLoader({
  loaderState,
  onCancel,
  maskedCount,
}: StagedLoaderProps) {
  const {
    stage,
    extractDurationMs,
    verifySummary,
    phaseBStatus,
    questionCount,
    isExiting,
  } = loaderState;

  const startedAtRef = useRef<number>(0);
  const stageStartedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stageElapsedMs, setStageElapsedMs] = useState(0);

  const isAllDone = stage === 'done';
  const activeIdx = STAGE_ORDER[stage];

  useEffect(() => {
    const now = Date.now();
    startedAtRef.current = now;
    stageStartedAtRef.current = now;
    setElapsedMs(0);
    setStageElapsedMs(0);

    timerRef.current = window.setInterval(() => {
      const tick = Date.now();
      setElapsedMs(Math.min(CLIENT_ABORT_MS, tick - startedAtRef.current));
      setStageElapsedMs(Math.max(0, tick - stageStartedAtRef.current));
    }, 60);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    stageStartedAtRef.current = Date.now();
    setStageElapsedMs(0);

    if (isAllDone && timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [stage, isAllDone]);

  const elapsedSec = elapsedMs / 1_000;
  const elapsedLabel = `${elapsedSec.toFixed(1)}s`;
  const headingText = getHeadingText(loaderState);
  const reassurance = getReassuranceNote(loaderState, elapsedSec);

  const overallPercent = isAllDone
    ? 100
    : Math.round(
        (STEPS.reduce(
          (sum, step) =>
            sum + getSegmentFill(step.id, stage, stageElapsedMs, phaseBStatus),
          0,
        ) /
          STEPS.length) *
          100,
      );

  return (
    <section
      data-pet-perch="card"
      data-exiting={isExiting ? 'true' : 'false'}
      aria-label={isAllDone ? 'Brief analysis complete' : 'Analyzing brief'}
      aria-busy={!isAllDone}
      className="loader-container mx-auto w-full max-w-xl"
    >
      {/* Top: what's happening + elapsed time readout */}
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            {isAllDone ? (
              <CheckCircle
                key="done-icon"
                size={22}
                weight="fill"
                aria-hidden="true"
                className="loader-check-pop shrink-0 text-badge-verified-fg"
              />
            ) : (
              <span
                key="spin-icon"
                aria-hidden="true"
                className="loader-ring inline-block h-4 w-4 shrink-0 rounded-full border-[1.75px] border-line-strong border-t-ink"
              />
            )}
            <h2
              key={stage}
              role="status"
              aria-live="polite"
              className="loader-stage-enter font-display text-3xl font-medium tracking-[-0.025em] text-ink"
            >
              {headingText}
            </h2>
          </div>

          <p
            key={reassurance}
            className="loader-copy-enter mt-2 min-h-[1.25rem] text-xs leading-relaxed text-ink-muted"
          >
            {maskedCount > 0 ? (
              <span className="font-medium text-ink tabular-nums">
                {maskedCount} {maskedCount === 1 ? 'item' : 'items'} masked
                locally ·{' '}
              </span>
            ) : null}
            <span>{reassurance}</span>
          </p>
        </div>

        <span
          aria-live="off"
          aria-label={`Elapsed time ${elapsedLabel} of ${MAX_SECONDS} seconds`}
          className="min-w-[5.5rem] shrink-0 text-right font-mono text-xs text-ink-subtle tabular-nums"
        >
          <span
            className={`font-medium transition-colors duration-250 ease-[var(--ease-out)] ${
              isAllDone ? 'text-badge-verified-fg' : 'text-ink'
            }`}
          >
            {elapsedLabel}
          </span>
          <span aria-hidden="true"> / {MAX_SECONDS}s</span>
        </span>
      </div>

      {/* Middle: 3-segment progress bar aligned 1:1 with the 3 real server stages */}
      <div
        role="progressbar"
        aria-label="Analysis progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={overallPercent}
        aria-valuetext={`${headingText} (${elapsedLabel} elapsed)`}
        className="mt-6 grid grid-cols-3 gap-2 border-b border-line pb-6"
      >
        {STEPS.map(({ id }) => {
          const stepIdx = STAGE_ORDER[id];
          const isComplete = stepIdx < activeIdx;
          const isActive = stepIdx === activeIdx;
          const isQuestionsSkipped =
            id === 'questions' && isComplete && phaseBStatus === 'skipped';
          const isQuestionsFailed =
            id === 'questions' && isComplete && phaseBStatus === 'failed';
          const fill = getSegmentFill(id, stage, stageElapsedMs, phaseBStatus);

          return (
            <div
              key={id}
              className="relative h-1.5 overflow-hidden rounded-full bg-surface-muted ring-1 ring-inset ring-line"
            >
              <div
                className={`h-full w-full origin-left rounded-full motion-reduce:transition-none ${
                  isQuestionsSkipped
                    ? 'bg-line-strong transition-[transform,background-color] duration-280 ease-[var(--ease-out)]'
                    : isQuestionsFailed
                      ? 'bg-badge-unverified-fg transition-[transform,background-color] duration-280 ease-[var(--ease-out)]'
                      : isComplete
                        ? 'bg-badge-verified-fg transition-[transform,background-color] duration-280 ease-[var(--ease-out)]'
                        : isActive
                          ? 'loader-shimmer bg-ink transition-[transform,background-color] duration-150 ease-linear'
                          : 'bg-transparent transition-[transform,background-color] duration-200 ease-[var(--ease-out)]'
                }`}
                style={{
                  transform: `scaleX(${fill})`,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Real 3-stage pipeline checklist */}
      <ol className="divide-y divide-line">
        {STEPS.map(({ id, label, detail, Icon }) => {
          const stepIdx = STAGE_ORDER[id];
          const isComplete = stepIdx < activeIdx;
          const isActive = stepIdx === activeIdx;
          const isSkipped =
            id === 'questions' && isComplete && phaseBStatus === 'skipped';
          const isFailed =
            id === 'questions' && isComplete && phaseBStatus === 'failed';

          let statusLabel = 'Pending';
          let statusClass = 'text-ink-subtle';

          if (isActive) {
            statusLabel = 'In progress';
            statusClass = 'text-ink';
          } else if (isComplete) {
            if (id === 'extracting') {
              statusLabel =
                extractDurationMs !== null
                  ? `Done · ${(extractDurationMs / 1_000).toFixed(1)}s`
                  : 'Done';
              statusClass = 'text-badge-verified-fg';
            } else if (id === 'verifying') {
              statusLabel = verifySummary
                ? formatVerifySummary(verifySummary)
                : 'Done';
              statusClass = 'text-badge-verified-fg';
            } else if (isSkipped) {
              statusLabel =
                loaderState.isProjectRequest === false
                  ? 'Not needed'
                  : 'Skipped';
              statusClass = 'text-ink-subtle';
            } else if (isFailed) {
              statusLabel = 'Retry in workspace';
              statusClass = 'text-badge-unverified-fg';
            } else {
              statusLabel =
                questionCount !== null
                  ? `${questionCount} ${questionCount === 1 ? 'question' : 'questions'}`
                  : 'Done';
              statusClass = 'text-badge-verified-fg';
            }
          }

          return (
            <li
              key={id}
              aria-current={isActive ? 'step' : undefined}
              className={`flex min-h-[4.5rem] items-start gap-3.5 py-4 transition-opacity duration-250 ease-[var(--ease-out)] ${
                isActive
                  ? 'opacity-100'
                  : isComplete
                    ? isSkipped
                      ? 'opacity-65'
                      : 'opacity-95'
                    : 'opacity-45'
              }`}
            >
              <span className="relative mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center">
                {isSkipped ? (
                  <MinusCircle
                    key="skipped"
                    size={18}
                    weight="regular"
                    aria-hidden="true"
                    className="loader-check-pop text-ink-subtle"
                  />
                ) : isFailed ? (
                  <WarningCircle
                    key="failed"
                    size={18}
                    weight="bold"
                    aria-hidden="true"
                    className="loader-check-pop text-badge-unverified-fg"
                  />
                ) : isComplete ? (
                  <CheckCircle
                    key="done"
                    size={18}
                    weight="fill"
                    aria-hidden="true"
                    className="loader-check-pop text-badge-verified-fg"
                  />
                ) : isActive ? (
                  <Icon
                    key="active"
                    size={17}
                    weight="duotone"
                    aria-hidden="true"
                    className="loader-stage-enter text-ink"
                  />
                ) : (
                  <CircleDashed
                    key="pending"
                    size={18}
                    weight="regular"
                    aria-hidden="true"
                    className="text-ink-subtle"
                  />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-sm font-medium text-ink">{label}</span>
                  <span
                    key={statusLabel}
                    className={`loader-copy-enter shrink-0 text-right font-mono text-[11px] font-medium tabular-nums ${statusClass}`}
                  >
                    {statusLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">{detail}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Bottom: prominent cancel control separated cleanly from progress readout */}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <p className="text-xs text-ink-subtle">
          Auto-aborts at {MAX_SECONDS}s if a provider stalls.
        </p>

        <button
          type="button"
          onClick={onCancel}
          disabled={isAllDone}
          aria-hidden={isAllDone}
          tabIndex={isAllDone ? -1 : 0}
          className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-[color,background-color,border-color,transform,opacity] duration-180 ease-[var(--ease-out)] hover:border-badge-clash-border hover:bg-badge-clash-bg hover:text-badge-clash-fg active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
            isAllDone
              ? 'pointer-events-none translate-y-1 opacity-0'
              : 'translate-y-0 opacity-100'
          }`}
        >
          <X size={14} weight="bold" aria-hidden="true" />
          <span>Cancel analysis</span>
        </button>
      </div>
    </section>
  );
}
