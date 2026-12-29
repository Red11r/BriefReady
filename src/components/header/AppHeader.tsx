'use client';

import {
  ArrowLeft,
  CaretDown,
  EyeSlash,
  Info,
  LinkSimple,
  ListChecks,
  ShieldCheck,
  ShieldSlash,
  Trash,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { BADGE_META, BADGE_VARIANTS } from '@/lib/constants';

export interface AppHeaderProps {
  subtitle?: string | null;
  showBack?: boolean;
  onBack?: () => void;
  piiEnabled: boolean;
  onTogglePii: (enabled: boolean) => void;
  maskUrls: boolean;
  onToggleMaskUrls: (enabled: boolean) => void;
  maskedCount: number;
  onOpenDisclosure: () => void;
  onClearSession?: () => void;
  demoFallback?: boolean;
}

export function AppHeader({
  subtitle = null,
  showBack = false,
  onBack,
  piiEnabled,
  onTogglePii,
  maskUrls,
  onToggleMaskUrls,
  maskedCount,
  onOpenDisclosure,
  onClearSession,
  demoFallback = false,
}: AppHeaderProps) {
  const [legendOpen, setLegendOpen] = useState(false);
  const [mobilePopoverTop, setMobilePopoverTop] = useState<number | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const legendTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!legendOpen) return;

    function updatePopoverTop() {
      if (window.innerWidth >= 640) {
        setMobilePopoverTop(null);
        return;
      }
      const rect = legendTriggerRef.current?.getBoundingClientRect();
      if (rect) {
        setMobilePopoverTop(Math.round(rect.bottom + 8));
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setLegendOpen(false);
        legendTriggerRef.current?.focus();
      }
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        legendRef.current &&
        !legendRef.current.contains(event.target as Node)
      ) {
        setLegendOpen(false);
      }
    }

    updatePopoverTop();
    window.addEventListener('resize', updatePopoverTop);
    window.addEventListener('scroll', updatePopoverTop, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('resize', updatePopoverTop);
      window.removeEventListener('scroll', updatePopoverTop);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [legendOpen]);

  const maskedLabel =
    maskedCount === 1 ? '1 item masked' : `${maskedCount} items masked`;

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-[3.25rem] w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        {/* Left: Back, Brand, optional subtitle / fallback badge / live masked count */}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {showBack && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeft size={14} weight="bold" aria-hidden="true" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}

          <div className="flex min-w-0 items-center gap-2">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg"
              aria-hidden="true"
            >
              <ListChecks size={16} weight="bold" />
            </span>
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm font-semibold tracking-tight text-ink sm:text-base">
                BriefReady
              </span>
              {subtitle && (
                <span className="hidden truncate text-xs text-ink-muted md:inline">
                  {subtitle}
                </span>
              )}
            </div>
          </div>

          {demoFallback && <StatusBadge variant="demo_fallback" size="sm" />}

          {/* Live masked count pill sits at the end of the left cluster so right-side controls never shift */}
          {maskedCount > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-badge-override-border bg-badge-override-bg px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-badge-override-fg"
              role="status"
              aria-live="polite"
            >
              <EyeSlash size={12} weight="bold" aria-hidden="true" />
              <span>{maskedLabel}</span>
            </span>
          )}
        </div>

        {/* Right: Privacy controls, legend, disclosure, clear session */}
        <nav
          aria-label="Workspace controls"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
        >
          {/* Client-side PII masking toggle */}
          <button
            type="button"
            aria-pressed={piiEnabled}
            onClick={() => onTogglePii(!piiEnabled)}
            title="Mask emails and phone numbers in the browser before the next analysis or sample load"
            aria-description="Applies to the next analysis or sample load"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              piiEnabled
                ? 'border-badge-verified-border bg-badge-verified-bg text-badge-verified-fg hover:opacity-90'
                : 'border-line bg-surface-muted text-ink-muted hover:text-ink'
            }`}
          >
            {piiEnabled ? (
              <ShieldCheck size={14} weight="fill" aria-hidden="true" />
            ) : (
              <ShieldSlash size={14} weight="regular" aria-hidden="true" />
            )}
            <span>PII Mask</span>
            <span className="sr-only">{piiEnabled ? 'enabled' : 'disabled'}</span>
          </button>

          {/* Opt-in URL masking toggle */}
          <button
            type="button"
            aria-pressed={maskUrls}
            disabled={!piiEnabled}
            onClick={() => onToggleMaskUrls(!maskUrls)}
            title={
              piiEnabled
                ? 'Opt-in: also mask URLs on the next analysis or sample load (off by default because URLs may carry scope context)'
                : 'Enable PII Mask to toggle URL masking for the next analysis or sample load'
            }
            aria-description="Applies to the next analysis or sample load"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
              piiEnabled && maskUrls
                ? 'border-badge-override-border bg-badge-override-bg text-badge-override-fg'
                : 'border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            <LinkSimple size={14} weight="bold" aria-hidden="true" />
            <span>Mask URLs</span>
          </button>

          {/* Badge Legend popover */}
          <div ref={legendRef} className="relative">
            <button
              ref={legendTriggerRef}
              type="button"
              aria-expanded={legendOpen}
              aria-controls={legendOpen ? 'badge-legend-popover' : undefined}
              onClick={() => setLegendOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>Legend</span>
              <CaretDown
                size={12}
                weight="bold"
                aria-hidden="true"
                className={`transition-transform ${legendOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {legendOpen && (
              <div
                id="badge-legend-popover"
                role="region"
                aria-label="Status badge legend"
                style={
                  mobilePopoverTop !== null
                    ? { top: `${mobilePopoverTop}px` }
                    : undefined
                }
                className="fixed inset-x-3 top-14 z-40 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface-elevated p-3.5 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-h-[calc(100dvh-5rem)]"
              >
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Status &amp; Provenance Badges
                </p>
                <ul className="space-y-2">
                  {BADGE_VARIANTS.map((variant) => (
                    <li
                      key={variant}
                      className="flex flex-col items-start gap-1 border-b border-line pb-2 last:border-b-0 last:pb-0"
                    >
                      <StatusBadge variant={variant} size="sm" />
                      <p className="text-xs leading-snug text-ink-muted">
                        {BADGE_META[variant].description}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* AI Disclosure modal trigger */}
          <button
            type="button"
            onClick={onOpenDisclosure}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Info size={14} weight="regular" aria-hidden="true" />
            <span>AI Disclosure</span>
          </button>

          {/* Clear session button */}
          {onClearSession && (
            <button
              type="button"
              onClick={onClearSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-badge-clash-border hover:bg-badge-clash-bg hover:text-badge-clash-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Trash size={14} weight="regular" aria-hidden="true" />
              <span className="hidden sm:inline">Clear session</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
