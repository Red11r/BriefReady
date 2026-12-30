'use client';

import { GearSix } from '@phosphor-icons/react';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { SettingsPopover } from '@/components/header/SettingsPopover';

export interface AppHeaderProps {
  piiEnabled: boolean;
  onTogglePii: (enabled: boolean) => void;
  maskUrls: boolean;
  onToggleMaskUrls: (enabled: boolean) => void;
  onClearSession?: () => void;
}

export function AppHeader({
  piiEnabled,
  onTogglePii,
  maskUrls,
  onToggleMaskUrls,
  onClearSession,
}: AppHeaderProps) {
  const rawId = useId();
  const popoverId = `settings-popover-${rawId.replace(/:/g, '')}`;
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <header className="site-header">
      <div aria-hidden="true" className="site-header-backdrop">
        <span className="site-header-blur" />
        <span className="site-header-blur" />
        <span className="site-header-blur" />
        <span className="site-header-blur" />
        <span className="site-header-blur" />
      </div>
      <div className="flex h-16 w-full items-center justify-between gap-4 px-5 sm:px-7">
        <Link
          href="/"
          data-pet-perch="cta"
          className="inline-flex shrink-0 items-center gap-2 rounded-full py-1 transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
        >
          <img
            src="/icon.svg"
            alt=""
            width={32}
            height={32}
            className="shrink-0"
          />
          <span className="text-trim whitespace-nowrap font-display text-[1.375rem] font-medium tracking-[-0.025em] text-ink">
            BriefReady
          </span>
        </Link>

        <div className="flex shrink-0 items-center">
          <button
            type="button"
            aria-expanded={settingsOpen}
            aria-controls={popoverId}
            popoverTarget={popoverId}
            data-pet-perch="cta"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface/85 pl-[7px] pr-[9px] text-[13px] font-medium text-ink transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out)] hover:border-line-strong hover:bg-surface active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <GearSix
              size={16}
              weight={settingsOpen ? 'fill' : 'regular'}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-200 ease-[var(--ease-out)]"
              style={{
                transform: settingsOpen ? 'rotate(45deg)' : 'rotate(0deg)',
              }}
            />
            <span className="text-trim">Settings</span>
          </button>

          <SettingsPopover
            id={popoverId}
            popoverRef={popoverRef}
            piiEnabled={piiEnabled}
            onTogglePii={onTogglePii}
            maskUrls={maskUrls}
            onToggleMaskUrls={onToggleMaskUrls}
            onClearSession={onClearSession}
            onOpenChange={setSettingsOpen}
          />
        </div>
      </div>
    </header>
  );
}
