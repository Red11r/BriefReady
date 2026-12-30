'use client';

import {
  Check,
  Copy,
  DownloadSimple,
  FileCode,
  GitBranch,
  Graph,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { InfoTip } from '@/components/header/InfoTip';
import { FallbackBadge } from '@/components/ui/FallbackBadge';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { useDialogLightDismiss } from '@/components/ui/useDialogLightDismiss';
import type { BriefAnalysis, BriefExport } from '@/lib/contracts';
import { KnowledgeGraphPreview } from './KnowledgeGraphPreview';

export interface BriefExportDrawerProps {
  open: boolean;
  onClose: () => void;
  exportData: BriefExport | null;
  analysis?: BriefAnalysis | null;
}

type DrawerTabId = 'json' | 'graph' | 'prd' | 'spec' | 'github';

const R3_HANDOFF_PREVIEWS: Record<
  'prd' | 'spec' | 'github',
  { label: string; title: string; description: string }
> = {
  prd: {
    label: 'PRD.md',
    title: 'Product Requirements Document',
    description:
      'Turns verified brief fields, confirmed checklist scope, and resolved client replies into a structured PRD with explicit open-question callouts.',
  },
  spec: {
    label: 'SPEC.md',
    title: 'Technical Handoff Specification',
    description:
      'Produces an implementation-ready engineering spec backed by verified quote IDs, platform constraints, and detected Scope-Clash resolutions.',
  },
  github: {
    label: 'GitHub Issues',
    title: 'GitHub Issues Pack',
    description:
      'Drafts one formatted issue payload per confirmed deliverable and unresolved blocker for direct backlog import (zero silent assumptions).',
  },
};

export function BriefExportDrawer({
  open,
  onClose,
  exportData,
  analysis = null,
}: BriefExportDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTabId>('json');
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
    ? `Structured JSON (schema v${exportData.schemaVersion}) with explicit IDs linking fields, source quotes, gaps, clarifying questions, and client replies.`
    : 'Structured JSON export linking fields, source quotes, gaps, and clarifying questions by ID.';

  const tabs: ReadonlyArray<{
    id: DrawerTabId;
    label: string;
    r3?: boolean;
  }> = [
    { id: 'json', label: 'brief.json' },
    { id: 'graph', label: 'Graph', r3: true },
    { id: 'prd', label: 'PRD.md', r3: true },
    { id: 'spec', label: 'SPEC.md', r3: true },
    { id: 'github', label: 'GitHub Issues', r3: true },
  ];

  const isHandoffPreview =
    activeTab === 'prd' || activeTab === 'spec' || activeTab === 'github';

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
      className="export-drawer my-0 ml-auto mr-0 h-dvh max-h-dvh w-full max-w-2xl border-l border-line-strong bg-surface p-0 text-ink shadow-2xl"
    >
      <div className="flex h-full w-full flex-col">
        {/* Clean single-row header matching the workspace h-14 ribbon */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              id="brief-export-drawer-title"
              className="truncate font-display text-base font-medium tracking-[-0.02em] text-ink"
            >
              Export &amp; Handoff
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

        {/* Live + Round 3 preview tabs */}
        <div
          role="tablist"
          aria-label="Export views"
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-surface-muted/40 px-4 py-2"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  isSelected
                    ? 'bg-accent text-accent-fg'
                    : tab.r3
                      ? 'text-ink-subtle hover:bg-surface hover:text-ink-muted'
                      : 'text-ink-muted hover:bg-surface hover:text-ink'
                }`}
              >
                {tab.id === 'json' && (
                  <FileCode size={13} aria-hidden="true" />
                )}
                {tab.id === 'graph' && (
                  <Graph size={13} aria-hidden="true" />
                )}
                {tab.id === 'github' && (
                  <GitBranch size={13} aria-hidden="true" />
                )}
                <span>{tab.label}</span>
                {tab.r3 && (
                  <span
                    className={`rounded-full px-1.5 py-0.25 text-[9.5px] font-semibold leading-none ${
                      isSelected
                        ? 'bg-accent-fg/18 text-accent-fg'
                        : 'border border-badge-ai-border bg-badge-ai-bg text-badge-ai-fg'
                    }`}
                  >
                    R3
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Action strip for live brief.json tab */}
        {exportData && activeTab === 'json' && (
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

        {/* Active tab body */}
        <div className="min-h-0 flex-1 overflow-auto overscroll-none bg-void">
          {!exportData ? (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <p className="text-sm text-ink-muted">
                Analyze a brief to preview and export{' '}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                  brief.json
                </code>
                .
              </p>
            </div>
          ) : activeTab === 'json' ? (
            <pre
              tabIndex={0}
              className="min-h-full px-5 py-4 font-mono text-[12px] leading-[1.65] text-ink/90 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              {formattedJson}
            </pre>
          ) : activeTab === 'graph' && analysis ? (
            <KnowledgeGraphPreview analysis={analysis} />
          ) : isHandoffPreview ? (
            <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-badge-ai-border bg-badge-ai-bg px-3 py-1 text-[11px] font-medium text-badge-ai-fg">
                <Sparkle size={12} weight="fill" aria-hidden="true" />
                <span>Planned for Round 3</span>
              </span>
              <h3 className="mt-4 font-display text-lg font-medium tracking-[-0.02em] text-ink">
                {R3_HANDOFF_PREVIEWS[activeTab].title}
              </h3>
              <p className="mt-2 max-w-sm text-xs leading-relaxed text-ink-muted">
                {R3_HANDOFF_PREVIEWS[activeTab].description}
              </p>
              <p className="mt-5 text-[11px] text-ink-subtle">
                Available in Round 2:{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('json')}
                  className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  brief.json
                </button>
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
