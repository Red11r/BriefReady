'use client';

import {
  ArrowUpRight,
  Moon,
  Sun,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useState, type RefObject } from 'react';
import { HoldClearButton } from '@/components/header/HoldClearButton';
import { InfoTip } from '@/components/header/InfoTip';
import { ToggleSwitch } from '@/components/header/ToggleSwitch';
import { useOptionalPet } from '@/components/pets/PetContext';
import { PetPicker } from '@/components/pets/PetPicker';

export type StoredScheme = 'light' | 'dark' | null;

export interface SettingsPopoverProps {
  id: string;
  popoverRef: RefObject<HTMLDivElement | null>;
  piiEnabled: boolean;
  onTogglePii: (enabled: boolean) => void;
  maskUrls: boolean;
  onToggleMaskUrls: (enabled: boolean) => void;
  onClearSession?: () => void;
  onOpenChange?: (open: boolean) => void;
  placement?: 'header' | 'sidebar';
}

const STORAGE_KEY = 'color-scheme';

function getSystemScheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function readStoredScheme(): StoredScheme {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function applySchemeMeta(scheme: StoredScheme) {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta) {
    meta.content = scheme ?? 'light dark';
  }
}

export function SettingsPopover({
  id,
  popoverRef,
  piiEnabled,
  onTogglePii,
  maskUrls,
  onToggleMaskUrls,
  onClearSession,
  onOpenChange,
  placement = 'header',
}: SettingsPopoverProps) {
  const baseId = useId().replace(/:/g, '');
  const themeToggleId = `${baseId}-theme`;
  const piiToggleId = `${baseId}-pii`;
  const linksToggleId = `${baseId}-links`;
  const [storedScheme, setStoredScheme] = useState<StoredScheme>(null);
  const [systemScheme, setSystemScheme] = useState<'light' | 'dark'>('dark');
  const petCtx = useOptionalPet();

  useEffect(() => {
    const syncScheme = () => {
      const stored = readStoredScheme();
      setStoredScheme(stored);
      setSystemScheme(getSystemScheme());
      applySchemeMeta(stored);
    };

    syncScheme();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemScheme(event.matches ? 'dark' : 'light');
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        syncScheme();
      }
    };

    mq.addEventListener('change', handleMediaChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mq.removeEventListener('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    const node = popoverRef.current;
    if (!node) return;

    const handleToggle = (event: Event) => {
      onOpenChange?.((event as ToggleEvent).newState === 'open');
    };

    node.addEventListener('toggle', handleToggle);
    return () => {
      node.removeEventListener('toggle', handleToggle);
    };
  }, [popoverRef, onOpenChange]);

  const effectiveScheme: 'light' | 'dark' = storedScheme ?? systemScheme;
  const isDark = effectiveScheme === 'dark';

  const handleToggleTheme = useCallback(() => {
    const currentEffective = storedScheme ?? systemScheme;
    const target: 'light' | 'dark' =
      currentEffective === 'dark' ? 'light' : 'dark';
    const nextStored: StoredScheme = target === systemScheme ? null : target;

    try {
      if (nextStored === null) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Theme still applies in-memory if storage is blocked
    }

    setStoredScheme(nextStored);
    applySchemeMeta(nextStored);
  }, [storedScheme, systemScheme]);

  const hidePopover = useCallback(() => {
    const node = popoverRef.current;
    if (node && typeof node.hidePopover === 'function') {
      try {
        if (node.matches(':popover-open')) {
          node.hidePopover();
        }
      } catch {
        // Ignore
      }
    }
  }, [popoverRef]);

  return (
    <div
      ref={popoverRef}
      id={id}
      {...({ popover: 'auto' } as Record<string, string>)}
      aria-label="Settings"
      className={`settings-popover ${
        placement === 'sidebar' ? 'settings-popover-sidebar' : ''
      } z-40 max-h-[calc(100dvh-5.5rem)] w-[min(21.5rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-surface-elevated/95 text-ink shadow-2xl backdrop-blur-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
    >
      <div className="divide-y divide-line">
        {/* Appearance */}
        <section aria-label="Appearance" className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <label
              htmlFor={themeToggleId}
              className="text-trim cursor-pointer text-sm font-medium text-ink"
            >
              {isDark ? 'Dark mode' : 'Light mode'}
            </label>

            <ToggleSwitch
              id={themeToggleId}
              checked={isDark}
              label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              checkedIcon={<Moon size={12} weight="fill" />}
              uncheckedIcon={<Sun size={12} weight="fill" />}
              onChange={handleToggleTheme}
            />
          </div>
        </section>

        {/* Privacy & Masking */}
        <section aria-label="Privacy and masking" className="space-y-3.5 px-4 py-3.5">

          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-1.5">
              <label
                htmlFor={piiToggleId}
                className="text-trim cursor-pointer text-sm font-medium text-ink"
              >
                PII masking
              </label>
              <InfoTip
                label="About PII masking"
                content="Masks emails and strict phone numbers in your browser with reversible placeholders before sending a brief for analysis. Applies to the next analysis or sample load."
              />
            </div>

            <ToggleSwitch
              id={piiToggleId}
              checked={piiEnabled}
              label="Toggle PII masking"
              onChange={onTogglePii}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-1.5">
              <label
                htmlFor={linksToggleId}
                className={`text-trim text-sm font-medium ${
                  piiEnabled
                    ? 'cursor-pointer text-ink'
                    : 'cursor-not-allowed text-ink-muted'
                }`}
              >
                Link masking
              </label>
              <InfoTip
                label="About link masking"
                content="Opt-in: also replaces web URLs with placeholders on the next analysis or sample load. Off by default because links can carry project or scope context."
              />
            </div>

            <ToggleSwitch
              id={linksToggleId}
              checked={piiEnabled && maskUrls}
              disabled={!piiEnabled}
              label="Toggle link masking"
              onChange={onToggleMaskUrls}
            />
          </div>
        </section>

        {/* Companion */}
        <section aria-label="Companion" className="px-4 py-3.5">
          <PetPicker />
        </section>

        {/* Reference */}
        <section aria-label="Transparency" className="px-2 py-2">
          <Link
            href="/privacy"
            onClick={hidePopover}
            className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
          >
            <span className="text-trim">Privacy &amp; AI Disclosure</span>
            <ArrowUpRight
              size={14}
              weight="bold"
              aria-hidden="true"
              className="transition-[translate] duration-150 ease-[var(--ease-out)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
            />
          </Link>
        </section>

        {/* Session */}
        <section aria-label="Session" className="p-2">
          <HoldClearButton
            disabled={!onClearSession}
            onHoldChange={petCtx?.setHoldingClear}
            onConfirm={() => {
              onClearSession?.();
            }}
          />
        </section>
      </div>
    </div>
  );
}
