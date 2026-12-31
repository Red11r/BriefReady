'use client';

import {
  Check,
  Copy,
  DownloadSimple,
  FileCode,
  GitBranch,
  Graph,
  Lock,
  ShieldCheck,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCopyFeedback } from '@/components/ui/useCopyFeedback';
import { useDialogLightDismiss } from '@/components/ui/useDialogLightDismiss';
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator';
import type {
  BriefAnalysis,
  ProjectType,
  ResponseSource,
  SourceEntry,
  TurnRecord,
  VerificationMeta,
} from '@/lib/contracts';
import {
  computeKnowledgeGraphSummary,
  serializeBriefExport,
} from '@/lib/graph';
import type { ReadinessBreakdown } from '@/lib/readiness';

type ExportTabId = 'json' | 'graph' | 'prd' | 'spec' | 'issues';

export interface BriefExportDrawerProps {
  open: boolean;
  onClose: () => void;
  analysis: BriefAnalysis;
  verificationMeta: VerificationMeta;
  source: ResponseSource;
  projectType: ProjectType | null;
  readiness: ReadinessBreakdown;
  sources: readonly SourceEntry[];
  turns: readonly TurnRecord[];
  dismissedGapIds: readonly string[];
  projectTitle: string;
}

const TABS: ReadonlyArray<{
  id: ExportTabId;
  label: string;
  round3?: boolean;
}> = [
  { id: 'json', label: 'brief.json' },
  { id: 'graph', label: 'Knowledge Graph', round3: true },
  { id: 'prd', label: 'PRD.md', round3: true },
  { id: 'spec', label: 'SPEC.md', round3: true },
  { id: 'issues', label: 'GitHub Issues', round3: true },
];

export function BriefExportDrawer({
  open,
  onClose,
  analysis,
  verificationMeta,
  source,
  projectType,
  readiness,
  sources,
  turns,
  dismissedGapIds,
  projectTitle,
}: BriefExportDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const modeGroupRef = useRef<HTMLDivElement | null>(null);
  const maskedBtnRef = useRef<HTMLButtonElement | null>(null);
  const originalBtnRef = useRef<HTMLButtonElement | null>(null);
  const [activeTab, setActiveTab] = useState<ExportTabId>('json');
  const [sourceMode, setSourceMode] = useState<'masked' | 'original'>('masked');
  const jsonCopy = useCopyFeedback();

  const activeModeBtnRef =
    sourceMode === 'masked' ? maskedBtnRef : originalBtnRef;
  const modeIndicator = useSlidingIndicator(
    modeGroupRef,
    activeModeBtnRef,
    `${sourceMode}-${open}-${activeTab}`,
    'x',
  );

  useDialogLightDismiss(dialogRef, open, onClose);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const exportedJson = useMemo(() => {
    const payload = serializeBriefExport({
      analysis,
      verificationMeta,
      source,
      projectType,
      readinessScore: readiness.score,
      sources,
      sourceMode,
      turns,
      readinessBreakdown: readiness,
      dismissedGapIds,
    });
    return JSON.stringify(payload, null, 2);
  }, [
    analysis,
    dismissedGapIds,
    projectType,
    readiness,
    source,
    sourceMode,
    sources,
    turns,
    verificationMeta,
  ]);

  const graphSummary = useMemo(
    () => computeKnowledgeGraphSummary(analysis),
    [analysis],
  );

  function handleDownloadJson() {
    const blob = new Blob([exportedJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = (projectTitle || 'briefready')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    link.href = url;
    link.download = `${slug || 'briefready'}-brief.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Export brief and Round 3 previews"
      className="export-drawer fixed inset-y-0 left-auto right-0 m-0 flex h-dvh w-full max-w-2xl flex-col border-l border-line bg-surface-muted text-ink shadow-2xl open:flex"
    >
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-void px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <FileCode
            size={18}
            weight="duotone"
            aria-hidden="true"
            className="shrink-0 text-ink-muted"
          />
          <h2 className="truncate font-display text-[16px] font-medium leading-none tracking-[-0.015em] text-ink">
            <span className="text-trim">Export brief</span>
          </h2>
          <span className="inline-flex h-5 items-center rounded-full border border-line bg-surface-muted px-2 font-mono text-[10.5px] leading-none text-ink-muted">
            <span className="text-trim">v1.0</span>
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close export drawer"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <X size={16} weight="bold" aria-hidden="true" />
        </button>
      </header>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Export format"
        className="flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-void/60 px-5"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12px] font-medium leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                tab.round3 ? 'pl-3 pr-2' : 'px-3'
              } ${
                isActive
                  ? 'bg-accent text-accent-fg'
                  : 'text-ink-muted hover:bg-surface hover:text-ink'
              }`}
            >
              <span className="text-trim">{tab.label}</span>
              {tab.round3 ? (
                <span
                  className={`inline-flex h-[18px] items-center justify-center rounded-full px-1.5 font-mono text-[9.5px] font-semibold leading-none ${
                    isActive
                      ? 'bg-accent-fg/15 text-accent-fg'
                      : 'border border-line bg-surface-muted text-ink-subtle'
                  }`}
                >
                  <span className="text-trim">R3</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {activeTab === 'json' ? (
          <div className="flex h-full min-h-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Privacy export toggle with stretchy sliding indicator */}
              <div
                ref={modeGroupRef}
                role="group"
                aria-label="Export PII mode"
                className="relative inline-flex items-center rounded-full border border-line bg-void p-0.5 text-[11.5px]"
              >
                {modeIndicator && modeIndicator.size > 0 ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0.5 left-0 top-0.5 rounded-full bg-surface shadow-sm transition-[transform,width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                    style={{
                      width: `${modeIndicator.size}px`,
                      transform: `translate3d(${modeIndicator.offset}px, 0, 0)`,
                    }}
                  />
                ) : null}
                <button
                  ref={maskedBtnRef}
                  type="button"
                  aria-pressed={sourceMode === 'masked'}
                  onClick={() => setSourceMode('masked')}
                  title="Source text uses PII placeholders ([EMAIL_1], [PHONE_1])"
                  className={`relative z-10 inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-medium leading-none transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                    sourceMode === 'masked'
                      ? 'text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <ShieldCheck size={13} weight="fill" aria-hidden="true" className="shrink-0" />
                  <span className="text-trim">Masked</span>
                </button>
                <button
                  ref={originalBtnRef}
                  type="button"
                  aria-pressed={sourceMode === 'original'}
                  onClick={() => setSourceMode('original')}
                  title="Includes original unmasked source text"
                  className={`relative z-10 inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-medium leading-none transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                    sourceMode === 'original'
                      ? 'text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span className="text-trim">Original</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void jsonCopy.copy(exportedJson, true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-medium leading-none text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  {jsonCopy.copied ? (
                    <Check size={13} weight="bold" className="text-badge-verified-fg" aria-hidden="true" />
                  ) : (
                    <Copy size={13} weight="bold" aria-hidden="true" />
                  )}
                  <span>{jsonCopy.copied ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold leading-none text-accent-fg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <DownloadSimple size={13} weight="bold" aria-hidden="true" />
                  <span>Download</span>
                </button>
              </div>
            </div>

            <pre className="min-h-[20rem] flex-1 overflow-auto rounded-xl border border-line bg-void p-4 font-mono text-[11.5px] leading-relaxed text-ink/90">
              {exportedJson}
            </pre>
          </div>
        ) : activeTab === 'graph' ? (
          <div className="rounded-2xl border border-line bg-void p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Graph size={18} weight="duotone" aria-hidden="true" className="text-ink-muted" />
                <h3 className="font-display text-[17px] font-medium text-ink">
                  Knowledge Graph
                </h3>
                <span className="inline-flex h-5 items-center gap-1 rounded-full border border-badge-ai-border bg-badge-ai-bg px-2 text-[10.5px] font-medium leading-none text-badge-ai-fg">
                  <Lock size={10} weight="bold" aria-hidden="true" className="shrink-0" />
                  <span className="text-trim">Planned for Round 3</span>
                </span>
              </div>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {graphSummary.totalNodes} nodes &middot; {graphSummary.totalEdges} edges
              </span>
            </div>

            <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">
              Static schematic using live counts from your current{' '}
              <code className="font-mono text-ink">brief.json</code> graph.
            </p>

            {/* Inline 4-layer SVG schematic (zero nested box, zero fake pan/zoom controls) */}
            <div className="mt-5 overflow-x-auto border-t border-line pt-5">
              <svg
                viewBox="0 0 640 220"
                className="h-auto w-full min-w-[460px]"
                role="img"
                aria-label={`Static 4-layer brief knowledge graph schematic with ${graphSummary.totalNodes} nodes and ${graphSummary.totalEdges} edges`}
              >
                {/* Edges — exact symmetric 4-column grid (16 + 128 + 32 + 128 + 32 + 128 + 32 + 128 + 16 = 640) */}
                <g fill="none" stroke="var(--color-line-strong)" strokeWidth="1.5">
                  <path d="M 144 110 C 160 110, 160 66, 176 66" />
                  <path d="M 144 110 C 160 110, 160 154, 176 154" />
                  <path d="M 304 66 C 320 66, 320 50, 336 50" />
                  <path d="M 304 66 C 320 66, 320 110, 336 110" />
                  <path d="M 304 154 C 320 154, 320 170, 336 170" />
                  <path d="M 464 50 C 480 50, 480 110, 496 110" />
                  <path d="M 464 110 L 496 110" />
                  <path d="M 464 170 C 480 170, 480 110, 496 110" />
                </g>

                {/* Layer 1: Evidence Spans (x=16..144, cx=80, cy=110) */}
                <g>
                  <rect
                    x="16"
                    y="66"
                    width="128"
                    height="88"
                    rx="12"
                    fill="var(--color-badge-verified-bg)"
                    stroke="var(--color-badge-verified-border)"
                  />
                  <text x="80" y="92" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="11" fontWeight="600">
                    Evidence Spans
                  </text>
                  <text x="80" y="114" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-verified-fg)" fontSize="18" fontWeight="600">
                    {graphSummary.spans}
                  </text>
                  <text x="80" y="135" textAnchor="middle" dominantBaseline="middle" fill="var(--color-ink-subtle)" fontSize="9.5">
                    {graphSummary.verifiedSpans} verified
                  </text>
                </g>

                {/* Layer 2: Core Fields & Checklist (x=176..304, cx=240) */}
                <g>
                  <rect
                    x="176"
                    y="34"
                    width="128"
                    height="64"
                    rx="12"
                    fill="var(--color-badge-override-bg)"
                    stroke="var(--color-badge-override-border)"
                  />
                  <text x="240" y="56" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="11" fontWeight="600">
                    Core Fields
                  </text>
                  <text x="240" y="78" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-override-fg)" fontSize="16" fontWeight="600">
                    {graphSummary.fields}
                  </text>

                  <rect
                    x="176"
                    y="122"
                    width="128"
                    height="64"
                    rx="12"
                    fill="var(--color-badge-ai-bg)"
                    stroke="var(--color-badge-ai-border)"
                  />
                  <text x="240" y="144" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="11" fontWeight="600">
                    Checklist
                  </text>
                  <text x="240" y="166" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-ai-fg)" fontSize="16" fontWeight="600">
                    {graphSummary.checklist}
                  </text>
                </g>

                {/* Layer 3: Missing / Ambiguous / Clashes (x=336..464, cx=400) */}
                <g>
                  <rect
                    x="336"
                    y="26"
                    width="128"
                    height="48"
                    rx="10"
                    fill="var(--color-badge-fallback-bg)"
                    stroke="var(--color-badge-fallback-border)"
                  />
                  <text x="400" y="43" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="10.5" fontWeight="600">
                    Missing ({graphSummary.missing})
                  </text>
                  <text x="400" y="59" textAnchor="middle" dominantBaseline="middle" fill="var(--color-ink-subtle)" fontSize="9.5">
                    tracked gaps
                  </text>

                  <rect
                    x="336"
                    y="86"
                    width="128"
                    height="48"
                    rx="10"
                    fill="var(--color-badge-unverified-bg)"
                    stroke="var(--color-badge-unverified-border)"
                  />
                  <text x="400" y="103" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="10.5" fontWeight="600">
                    Ambiguous ({graphSummary.ambiguous})
                  </text>
                  <text x="400" y="119" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-unverified-fg)" fontSize="9.5">
                    pending ({graphSummary.pendingConflicts})
                  </text>

                  <rect
                    x="336"
                    y="146"
                    width="128"
                    height="48"
                    rx="10"
                    fill="var(--color-badge-clash-bg)"
                    stroke="var(--color-badge-clash-border)"
                  />
                  <text x="400" y="163" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="10.5" fontWeight="600">
                    Clashes ({graphSummary.conflicts})
                  </text>
                  <text x="400" y="179" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-clash-fg)" fontSize="9.5">
                    scope rules
                  </text>
                </g>

                {/* Layer 4: Questions & Replies (x=496..624, cx=560, cy=110) */}
                <g>
                  <rect
                    x="496"
                    y="66"
                    width="128"
                    height="88"
                    rx="12"
                    fill="var(--color-badge-verified-bg)"
                    stroke="var(--color-badge-verified-border)"
                  />
                  <text x="560" y="92" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="11" fontWeight="600">
                    Questions
                  </text>
                  <text x="560" y="114" textAnchor="middle" dominantBaseline="middle" fill="var(--color-badge-verified-fg)" fontSize="18" fontWeight="600">
                    {graphSummary.questions}
                  </text>
                  <text x="560" y="135" textAnchor="middle" dominantBaseline="middle" fill="var(--color-ink-subtle)" fontSize="9.5">
                    {graphSummary.answeredQuestions} answered
                  </text>
                </g>
              </svg>
            </div>
          </div>
        ) : (
          <Round3PreviewPane tab={activeTab} />
        )}
      </div>
    </dialog>
  );
}

function Round3PreviewPane({ tab }: { tab: 'prd' | 'spec' | 'issues' }) {
  const content = {
    prd: {
      title: 'PRD.md Generator',
      description:
        'Planned for Round 3. Deterministically compiles confirmed core fields, in-scope deliverables, excluded items, and resolved client decisions into a shareable Product Requirements Document.',
      bullets: [
        'Problem & goals backed by verified brief quotes',
        'Explicit In-Scope vs Out-of-Scope table',
        'Open risks & TBC assumptions flagged cleanly',
      ],
    },
    spec: {
      title: 'SPEC.md Technical Spec',
      description:
        'Planned for Round 3. Generates an engineering-ready architecture and milestone blueprint directly from the locked brief.json contract.',
      bullets: [
        'Confirmed platform, stack, and integration constraints',
        'Acceptance criteria derived from checklist items',
        'Milestone sequencing aligned to confirmed timeline',
      ],
    },
    issues: {
      title: 'GitHub Issues Export',
      description:
        'Planned for Round 3. Maps each confirmed deliverable and unresolved blocker into copy-ready GitHub Issue templates with labels and dependencies.',
      bullets: [
        'One issue per confirmed scope item',
        'Blocked-by references for unresolved gaps',
        'Zero fake export until Round 3 release',
      ],
    },
  }[tab];

  return (
    <div className="rounded-2xl border border-line bg-void p-6">
      <div className="flex flex-wrap items-center gap-2">
        <GitBranch size={18} weight="duotone" aria-hidden="true" className="text-ink-muted" />
        <h3 className="font-display text-[17px] font-medium text-ink">
          {content.title}
        </h3>
        <span className="inline-flex items-center gap-1 rounded-full border border-badge-ai-border bg-badge-ai-bg px-2 py-0.5 text-[10.5px] font-medium text-badge-ai-fg">
          <Lock size={10} weight="bold" aria-hidden="true" />
          <span>Planned for Round 3</span>
        </span>
      </div>

      <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">
        {content.description}
      </p>

      <ul className="mt-4 space-y-2 border-t border-line pt-4 text-[12.5px] text-ink/90">
        {content.bullets.map((bullet) => (
          <li key={bullet} className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-ink-subtle"
            />
            <span>{bullet}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
