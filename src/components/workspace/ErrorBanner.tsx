'use client';

import {
  ArrowCounterClockwise,
  Database,
  NotePencil,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';

export interface ErrorBannerProps {
  message: string;
  retryable?: boolean;
  onRetry: () => void;
  onStartManual: () => void;
  onTrySample: () => void;
  onDismiss?: () => void;
}

export function ErrorBanner({
  message,
  retryable = true,
  onRetry,
  onStartManual,
  onTrySample,
  onDismiss,
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-badge-clash-border bg-badge-clash-bg p-4 text-badge-clash-fg"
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
            className="rounded-md p-1 text-badge-clash-fg transition-colors hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-clash-fg"
          >
            <X size={14} weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {retryable ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onStartManual}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <NotePencil size={13} weight="regular" aria-hidden="true" />
          <span>Start manual brief</span>
        </button>

        <button
          type="button"
          onClick={onTrySample}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Database size={13} weight="regular" aria-hidden="true" />
          <span>Try a sample</span>
        </button>
      </div>
    </div>
  );
}
