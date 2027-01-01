'use client';

import {
  ArrowCounterClockwise,
  Database,
  NotePencil,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';
import { InfoTip } from '@/components/header/InfoTip';

export interface ErrorBannerProps {
  message: string;
  retryable?: boolean;
  onRetry: () => void;
  onTrySample: () => void;
  onStartManual?: () => void;
  onDismiss?: () => void;
}

export function ErrorBanner({
  message,
  retryable = true,
  onRetry,
  onTrySample,
  onStartManual,
  onDismiss,
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      data-pet-perch="card"
      className="rounded-2xl border border-badge-clash-border bg-badge-clash-bg p-4 text-badge-clash-fg"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <WarningOctagon
            size={18}
            weight="fill"
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <div>
            <p className="text-xs font-semibold">Live analysis failed</p>
            <p className="mt-1 text-xs leading-relaxed text-ink">{message}</p>
          </div>
        </div>

        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error"
            className="rounded-full p-1 text-badge-clash-fg transition-colors hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-clash-fg"
          >
            <X size={14} weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {retryable ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onTrySample}
          className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface/60 px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <Database size={13} weight="regular" aria-hidden="true" />
          <span>Try a sample</span>
        </button>

        {onStartManual ? (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={onStartManual}
              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface/60 px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <NotePencil size={13} weight="regular" aria-hidden="true" />
              <span>Start manual brief</span>
            </button>
            <InfoTip
              label="About manual brief"
              content="Opens an empty brief with your text saved in Source so you can fill fields manually without AI extraction."
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
