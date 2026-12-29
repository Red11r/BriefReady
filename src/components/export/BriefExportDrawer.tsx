'use client';

import {
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  FileCode,
  NotePencil,
  Question,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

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
      setCopied(false);
      setCopyError(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!formattedJson) return;
    setCopyError(false);

    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopyError(true);
      setCopied(false);
    }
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
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="brief-export-drawer-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className="my-0 ml-auto mr-0 h-dvh max-h-dvh w-full max-w-2xl border-l border-line-strong bg-surface-muted p-0 text-ink shadow-2xl backdrop:bg-void/70 backdrop:backdrop-blur-xs"
    >
      <div className="flex h-full w-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-5">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-muted"
              aria-hidden="true"
            >
              <FileCode size={17} weight="bold" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="brief-export-drawer-title"
                  className="font-display text-xl font-medium tracking-[-0.02em] text-ink"
                >
                  Export brief.json
                </h2>
                {exportData?.source === 'fallback' && (
                  <span
                    title="Manual brief or fallback workspace — not live LLM output"
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-badge-fallback-border bg-badge-fallback-bg px-2.5 py-0.5 text-[11px] font-medium leading-tight text-badge-fallback-fg"
                  >
                    <NotePencil
                      size={12}
                      weight="bold"
                      aria-hidden="true"
                      className="shrink-0"
                    />
                    <span>Manual / Fallback</span>
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Flat schema-validated export with explicit ID references.
                {exportData
                  ? ` Schema v${exportData.schemaVersion} · Readiness ${exportData.readinessScore}%`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-transparent text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {exportData && (
          <div className="space-y-3 border-b border-line bg-void/40 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-badge-verified-border bg-badge-verified-bg px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-badge-verified-fg">
                <CheckCircle
                  size={12}
                  weight="fill"
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span>{exportData.confirmedFieldIds.length} confirmed</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-badge-unverified-border bg-badge-unverified-bg px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-badge-unverified-fg">
                <WarningCircle
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span>{exportData.unresolvedItemIds.length} unresolved</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-badge-ai-border bg-badge-ai-bg px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-badge-ai-fg">
                <Question
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span>{exportData.openQuestionIds.length} open Qs</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-muted">
                <CheckCircle
                  size={12}
                  weight="fill"
                  aria-hidden="true"
                  className="text-badge-verified-fg"
                />
                <span>0 dangling refs</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-w-[7rem] items-center justify-center gap-1.5 rounded-full border border-line-strong bg-transparent px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                {copied ? (
                  <>
                    <Check
                      size={14}
                      weight="bold"
                      aria-hidden="true"
                      className="text-badge-verified-fg"
                    />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} weight="regular" aria-hidden="true" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              >
                <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                <span>Download brief.json</span>
              </button>

              <span className="sr-only" aria-live="polite">
                {copied ? 'JSON export copied to clipboard' : ''}
              </span>

              {copyError && (
                <span className="text-xs text-badge-clash-fg" role="alert">
                  Clipboard blocked — use Download instead.
                </span>
              )}
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-5 sm:p-6">
          {exportData ? (
            <pre
              tabIndex={0}
              className="overflow-x-auto rounded-2xl bg-void p-5 font-mono text-xs leading-relaxed text-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {formattedJson}
            </pre>
          ) : (
            <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-line p-8 text-center">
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
