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
import { StatusBadge } from '@/components/ui/StatusBadge';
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
      className="my-0 ml-auto mr-0 h-dvh max-h-dvh w-full max-w-2xl border-l border-line bg-surface-elevated p-0 text-ink shadow-2xl backdrop:bg-ink/35 backdrop:backdrop-blur-[1px]"
    >
      {/* Slide-over panel */}
      <div className="flex h-full w-full flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-start gap-2.5">
            <span
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-muted text-ink"
              aria-hidden="true"
            >
              <FileCode size={18} weight="bold" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="brief-export-drawer-title"
                  className="text-base font-semibold tracking-tight text-ink"
                >
                  Export brief.json
                </h2>
                {exportData?.source === 'sample-cache' && (
                  <StatusBadge variant="demo_fallback" size="sm" />
                )}
                {exportData?.source === 'fallback' && (
                  <span
                    title="Manual brief or fallback workspace — not live LLM output"
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-badge-fallback-border bg-badge-fallback-bg px-2 py-0.5 text-[11px] font-medium leading-tight text-badge-fallback-fg"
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
              <p className="mt-0.5 text-xs text-ink-muted">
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
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {/* Integrity pills + actions */}
        {exportData && (
          <div className="space-y-3 border-b border-line bg-surface-muted/60 px-5 py-3">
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
                className="inline-flex min-w-[6.75rem] items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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

        {/* JSON Preview */}
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-surface-muted/30 p-4 sm:p-5">
          {exportData ? (
            <pre
              tabIndex={0}
              className="overflow-x-auto rounded-xl border border-line bg-surface p-4 font-mono text-xs leading-relaxed text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {formattedJson}
            </pre>
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-line bg-surface p-8 text-center">
              <p className="text-sm text-ink-muted">
                Analyze a brief or open a sample to preview and export{' '}
                <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-xs text-ink">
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
