'use client';

import { Graph, Sparkle } from '@phosphor-icons/react';
import { useMemo } from 'react';
import type { BriefAnalysis } from '@/lib/contracts';
import { computeKnowledgeGraphSummary } from '@/lib/graph';

export interface KnowledgeGraphPreviewProps {
  analysis: BriefAnalysis;
}

/**
 * Static, theme-aware schematic preview of the Round 3 interactive dependency
 * graph (`@xyflow/react@13.1.0` DAG), annotated with real deterministic node
 * and edge counts from the active `brief.json` model.
 */
export function KnowledgeGraphPreview({ analysis }: KnowledgeGraphPreviewProps) {
  const summary = useMemo(
    () => computeKnowledgeGraphSummary(analysis),
    [analysis],
  );

  const totalGaps = summary.missing + summary.ambiguous + summary.conflicts;

  return (
    <div className="flex min-h-full flex-col gap-5 px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Graph
              size={16}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-ink-muted"
            />
            <h3 className="font-display text-sm font-medium tracking-[-0.015em] text-ink">
              Dependency Graph Preview
            </h3>
          </div>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            Schematic of the real entity links already serialized in{' '}
            <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
              brief.json
            </code>
            . Interactive pan/zoom DAG and critical-path highlighting are planned
            for Round 3.
          </p>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-badge-ai-border bg-badge-ai-bg px-2.5 py-1 text-[11px] font-medium text-badge-ai-fg">
          <Sparkle size={12} weight="fill" aria-hidden="true" />
          <span>Planned for Round 3</span>
        </span>
      </div>

      {/* Live deterministic counts from graph.ts */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
          <p className="text-[11px] text-ink-subtle">Total nodes</p>
          <p className="mt-0.5 font-display text-lg font-medium tabular-nums text-ink">
            {summary.totalNodes}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
          <p className="text-[11px] text-ink-subtle">Linked edges</p>
          <p className="mt-0.5 font-display text-lg font-medium tabular-nums text-ink">
            {summary.totalEdges}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
          <p className="text-[11px] text-ink-subtle">Open gaps</p>
          <p className="mt-0.5 font-display text-lg font-medium tabular-nums text-ink">
            {totalGaps}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
          <p className="text-[11px] text-ink-subtle">Answered Qs</p>
          <p className="mt-0.5 font-display text-lg font-medium tabular-nums text-ink">
            {summary.answeredQuestions}/{summary.questions}
          </p>
        </div>
      </div>

      {/* Static SVG architectural diagram — zero fake drag/zoom controls */}
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-muted/55 p-4">
        <div
          aria-hidden="true"
          className="hero-grid pointer-events-none absolute inset-0 opacity-60"
        />

        <svg
          role="img"
          aria-label={`Static schema diagram showing ${summary.spans} source spans connected to ${summary.fields} fields, ${summary.checklist} checklist items, ${totalGaps} gaps, and ${summary.questions} clarifying questions`}
          viewBox="0 0 540 270"
          className="relative z-10 h-auto w-full"
        >
          {/* Connector curves: Source -> Middle */}
          <path
            d="M 148 70 C 180 70, 180 56, 206 56"
            fill="none"
            stroke="var(--color-badge-verified-fg)"
            strokeOpacity="0.6"
            strokeWidth="1.6"
          />
          <path
            d="M 148 80 C 180 80, 180 128, 206 128"
            fill="none"
            stroke="var(--color-line-strong)"
            strokeWidth="1.4"
          />
          <path
            d="M 148 188 C 180 188, 180 202, 206 202"
            fill="none"
            stroke="var(--color-badge-unverified-fg)"
            strokeOpacity="0.65"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          {summary.conflicts > 0 && (
            <path
              d="M 148 92 C 176 92, 176 212, 206 212"
              fill="none"
              stroke="var(--color-badge-clash-fg)"
              strokeOpacity="0.65"
              strokeWidth="1.6"
            />
          )}

          {/* Connector curves: Middle -> Questions */}
          <path
            d="M 336 128 C 362 128, 362 104, 392 104"
            fill="none"
            stroke="var(--color-line-strong)"
            strokeWidth="1.4"
          />
          <path
            d="M 336 206 C 364 206, 364 116, 392 116"
            fill="none"
            stroke="var(--color-badge-clash-fg)"
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <path
            d="M 466 142 L 466 172"
            fill="none"
            stroke="var(--color-badge-override-fg)"
            strokeOpacity="0.7"
            strokeWidth="1.6"
          />

          {/* Column headers */}
          <text
            x="16"
            y="20"
            fill="var(--color-ink-subtle)"
            fontSize="9.5"
            fontWeight="600"
            letterSpacing="0.06em"
          >
            1 · EVIDENCE
          </text>
          <text
            x="206"
            y="20"
            fill="var(--color-ink-subtle)"
            fontSize="9.5"
            fontWeight="600"
            letterSpacing="0.06em"
          >
            2 · BRIEF &amp; GAPS
          </text>
          <text
            x="392"
            y="20"
            fill="var(--color-ink-subtle)"
            fontSize="9.5"
            fontWeight="600"
            letterSpacing="0.06em"
          >
            3 · RESOLUTION
          </text>

          {/* Column 1: Verified spans */}
          <g>
            <rect
              x="16"
              y="38"
              width="132"
              height="68"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-badge-verified-border)"
              strokeWidth="1.2"
            />
            <text
              x="28"
              y="58"
              fill="var(--color-badge-verified-fg)"
              fontSize="10"
              fontWeight="600"
            >
              Verified Spans
            </text>
            <text
              x="28"
              y="82"
              fill="var(--color-ink)"
              fontSize="19"
              fontWeight="600"
            >
              {summary.verifiedSpans}
            </text>
            <text
              x="28"
              y="96"
              fill="var(--color-ink-subtle)"
              fontSize="9.5"
            >
              exact / normalized
            </text>
          </g>

          {/* Column 1: Unverified spans */}
          <g>
            <rect
              x="16"
              y="156"
              width="132"
              height="64"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-badge-unverified-border)"
              strokeWidth="1.2"
              strokeDasharray="4 2.5"
            />
            <text
              x="28"
              y="176"
              fill="var(--color-badge-unverified-fg)"
              fontSize="10"
              fontWeight="600"
            >
              Unverified Spans
            </text>
            <text
              x="28"
              y="199"
              fill="var(--color-ink)"
              fontSize="18"
              fontWeight="600"
            >
              {summary.unverifiedSpans}
            </text>
            <text
              x="28"
              y="212"
              fill="var(--color-ink-subtle)"
              fontSize="9.5"
            >
              downgraded to review
            </text>
          </g>

          {/* Column 2: Structured Fields */}
          <g>
            <rect
              x="206"
              y="34"
              width="130"
              height="52"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-line-strong)"
              strokeWidth="1.2"
            />
            <text
              x="218"
              y="54"
              fill="var(--color-ink-muted)"
              fontSize="10"
              fontWeight="600"
            >
              Structured Fields
            </text>
            <text
              x="218"
              y="74"
              fill="var(--color-ink)"
              fontSize="16"
              fontWeight="600"
            >
              {summary.fields}
            </text>
          </g>

          {/* Column 2: Checklist */}
          <g>
            <rect
              x="206"
              y="102"
              width="130"
              height="52"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-line-strong)"
              strokeWidth="1.2"
            />
            <text
              x="218"
              y="122"
              fill="var(--color-ink-muted)"
              fontSize="10"
              fontWeight="600"
            >
              Checklist Items
            </text>
            <text
              x="218"
              y="142"
              fill="var(--color-ink)"
              fontSize="16"
              fontWeight="600"
            >
              {summary.checklist}
            </text>
          </g>

          {/* Column 2: Gaps & Conflicts */}
          <g>
            <rect
              x="206"
              y="170"
              width="130"
              height="68"
              rx="10"
              fill="var(--color-surface)"
              stroke={
                summary.conflicts > 0
                  ? 'var(--color-badge-clash-border)'
                  : 'var(--color-badge-unverified-border)'
              }
              strokeWidth="1.2"
            />
            <text
              x="218"
              y="190"
              fill={
                summary.conflicts > 0
                  ? 'var(--color-badge-clash-fg)'
                  : 'var(--color-badge-unverified-fg)'
              }
              fontSize="10"
              fontWeight="600"
            >
              Gaps &amp; Conflicts
            </text>
            <text
              x="218"
              y="211"
              fill="var(--color-ink)"
              fontSize="16"
              fontWeight="600"
            >
              {totalGaps}
            </text>
            <text
              x="218"
              y="226"
              fill="var(--color-ink-subtle)"
              fontSize="9"
            >
              {summary.missing} miss · {summary.ambiguous} amb ·{' '}
              {summary.conflicts} clash
            </text>
          </g>

          {/* Column 3: Clarifying Questions */}
          <g>
            <rect
              x="392"
              y="72"
              width="134"
              height="70"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-line-strong)"
              strokeWidth="1.2"
            />
            <text
              x="404"
              y="92"
              fill="var(--color-ink-muted)"
              fontSize="10"
              fontWeight="600"
            >
              Blocker Q&amp;A
            </text>
            <text
              x="404"
              y="115"
              fill="var(--color-ink)"
              fontSize="18"
              fontWeight="600"
            >
              {summary.questions}
            </text>
            <text
              x="404"
              y="130"
              fill="var(--color-ink-subtle)"
              fontSize="9.5"
            >
              A/B/C &amp; custom Qs
            </text>
          </g>

          {/* Column 3: Confirmed Overrides */}
          <g>
            <rect
              x="392"
              y="172"
              width="134"
              height="64"
              rx="10"
              fill="var(--color-surface)"
              stroke="var(--color-badge-override-border)"
              strokeWidth="1.2"
            />
            <text
              x="404"
              y="192"
              fill="var(--color-badge-override-fg)"
              fontSize="10"
              fontWeight="600"
            >
              Client Replies
            </text>
            <text
              x="404"
              y="214"
              fill="var(--color-ink)"
              fontSize="17"
              fontWeight="600"
            >
              {summary.answeredQuestions}
            </text>
            <text
              x="404"
              y="226"
              fill="var(--color-ink-subtle)"
              fontSize="9.5"
            >
              confirmed overrides
            </text>
          </g>
        </svg>

        <p className="relative z-10 mt-3 text-[11px] leading-relaxed text-ink-subtle">
          Round 3 upgrades this schematic into an interactive{' '}
          <code className="font-mono text-ink-muted">@xyflow/react</code> DAG
          with critical-path blocker highlighting and click-to-inspect edges.
        </p>
      </div>
    </div>
  );
}
