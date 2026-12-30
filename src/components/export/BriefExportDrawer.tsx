'use client';

import {
  Check,
  Copy,
  DownloadSimple,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { InfoTip } from '@/components/header/InfoTip';
import { FallbackBadge } from '@/components/ui/FallbackBadge';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { useDialogLightDismiss } from '@/components/ui/useDialogLightDismiss';
import type { BriefExport } from '@/lib/contracts';

export interface BriefExportDrawerProps {
  open: boolean;
  onClose: () => void;
  exportData: BriefExport | null;
}

export function BriefExportDrawer({
  open,
  onClose,
  exportData,
}: BriefExportDrawerProps) {
  const { copied, copyError, copy, reset: resetCopy } = useCopyFeedback(2000);
  const [downloaded, setDownloaded] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const downloadTimerRef = useRef<number | null>(null);

  const formattedJson = useMemo(() => {
    if (!exportData) return '';
    return JSON.stringify(exportData, null, 2);
  }, [exportData]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      resetCopy();
      setDownloaded(false);
    }
  }, [open, resetCopy]);

  useDialogLightDismiss(dialogRef, open, onClose);

  useEffect(() => {
    return () => {
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
    };
  }, []);

  function handleCopy() {
    void copy(formattedJson);
  }

  function handleDownload() {
    if (!formattedJson) return;
    const blob = new Blob([formattedJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'brief.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setDownloaded(true);
    if (downloadTimerRef.current !== null) {
      window.clearTimeout(downloadTimerRef.current);
    }
    downloadTimerRef.current = window.setTimeout(() => {
      setDownloaded(false);
    }, 2000);
  }

  const infoContent = exportData
    ? `Structured JSON (schema v${exportData.schemaVersion}) with explicit IDs linking fields, source quotes, gaps, and clarifying questions.`
    : 'Structured JSON export linking fields, source quotes, gaps, and clarifying questions by ID.';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="brief-export-drawer-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="export-drawer my-0 ml-auto mr-0 h-dvh max-h-dvh w-full max-w-xl border-l border-line-strong bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="flex h-full w-full flex-col">
        {/* Clean single-row header matching the workspace h-14 ribbon */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              id="brief-export-drawer-title"
              className="truncate font-display text-base font-medium tracking-[-0.02em] text-ink"
            >
              Export brief.json
            </h2>
            <InfoTip label="About brief.json export" content={infoContent} />
            {exportData?.source === 'fallback' && (
              <FallbackBadge label="Fallback" />
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close export drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {/* Sleek single action + summary strip */}
        {exportData && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <div className="flex items-center gap-2 text-xs tabular-nums text-ink-subtle">
              <span>{exportData.confirmedFieldIds.length} confirmed</span>
              <span aria-hidden="true">·</span>
              <span>{exportData.unresolvedItemIds.length} unresolved</span>
              <span aria-hidden="true">·</span>
              <span>{exportData.openQuestionIds.length} open</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-line px-3 text-xs font-medium text-ink transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out)] hover:border-line-strong hover:bg-surface-muted active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="grid items-center">
                  <span
                    aria-hidden={copied}
                    className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[opacity,transform,filter] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity motion-reduce:duration-150 ${
                      copied
                        ? 'scale-95 opacity-0 blur-[1px] motion-reduce:scale-100 motion-reduce:blur-none'
                        : 'scale-100 opacity-100 blur-0'
                    }`}
                  >
                    <Copy size={13} aria-hidden="true" />
                    <span>Copy</span>
                  </span>
                  <span
                    aria-hidden={!copied}
                    className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[opacity,transform,filter] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity motion-reduce:duration-150 ${
                      copied
                        ? 'scale-100 opacity-100 blur-0'
                        : 'scale-95 opacity-0 blur-[1px] motion-reduce:scale-100 motion-reduce:blur-none'
                    }`}
                  >
                    <Check
                      size={13}
                      weight="bold"
                      aria-hidden="true"
                      className="text-badge-verified-fg"
                    />
                    <span>Copied</span>
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex h-8 items-center justify-center rounded-lg bg-accent px-3 text-xs font-semibold text-accent-fg transition-[opacity,transform] duration-150 ease-[var(--ease-out)] hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <span className="grid items-center">
                  <span
                    aria-hidden={downloaded}
                    className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[opacity,transform,filter] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity motion-reduce:duration-150 ${
                      downloaded
                        ? 'scale-95 opacity-0 blur-[1px] motion-reduce:scale-100 motion-reduce:blur-none'
                        : 'scale-100 opacity-100 blur-0'
                    }`}
                  >
                    <DownloadSimple size={13} weight="bold" aria-hidden="true" />
                    <span>Download</span>
                  </span>
                  <span
                    aria-hidden={!downloaded}
                    className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[opacity,transform,filter] duration-200 ease-[var(--ease-out)] motion-reduce:transition-opacity motion-reduce:duration-150 ${
                      downloaded
                        ? 'scale-100 opacity-100 blur-0'
                        : 'scale-95 opacity-0 blur-[1px] motion-reduce:scale-100 motion-reduce:blur-none'
                    }`}
                  >
                    <Check size={13} weight="bold" aria-hidden="true" />
                    <span>Downloaded</span>
                  </span>
                </span>
              </button>
            </div>

            <span className="sr-only" aria-live="polite">
              {copied
                ? 'JSON export copied to clipboard'
                : downloaded
                  ? 'brief.json downloaded'
                  : ''}
            </span>

            {copyError && (
              <p className="w-full text-xs text-badge-clash-fg" role="alert">
                Clipboard blocked — use Download instead.
              </p>
            )}
          </div>
        )}

        {/* Full-bleed calm code preview */}
        <div className="min-h-0 flex-1 overflow-auto overscroll-none bg-void">
          {exportData ? (
            <pre
              tabIndex={0}
              className="min-h-full px-5 py-4 font-mono text-[12px] leading-[1.65] text-ink/90 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              {formattedJson}
            </pre>
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <p className="text-sm text-ink-muted">
                Analyze a brief to preview and export{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  brief.json
                </code>
                .
              </p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
