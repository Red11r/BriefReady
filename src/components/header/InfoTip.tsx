'use client';

import { Info } from '@phosphor-icons/react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

export interface InfoTipProps {
  label: string;
  content: string;
}

const GAP = 8;
const VIEWPORT_PAD = 12;
const EXIT_MS = 150;
const HOVER_OPEN_MS = 450;
const HOVER_CLOSE_MS = 140;

/**
 * Viewport-clamped top-layer info popup (`popover="manual"`).
 * Renders above SettingsPopover without clipping or dismissing it,
 * and supports hover, keyboard focus, click/tap, Escape, and outside click.
 */
export function InfoTip({ label, content }: InfoTipProps) {
  const rawId = useId();
  const tipId = `infotip-${rawId.replace(/:/g, '')}`;
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideDomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const isOpenRef = useRef(false);
  const pinnedByClickRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (hideDomTimerRef.current) {
      clearTimeout(hideDomTimerRef.current);
      hideDomTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const positionTip = useCallback(() => {
    const btn = buttonRef.current;
    const tip = tipRef.current;
    if (!btn || !tip) return;

    const btnRect = btn.getBoundingClientRect();
    const tipWidth = tip.offsetWidth;
    const tipHeight = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer above the trigger; flip below if insufficient space
    const fitsAbove = btnRect.top - GAP - tipHeight >= VIEWPORT_PAD;
    const placeAbove =
      fitsAbove || btnRect.bottom + GAP + tipHeight > vh - VIEWPORT_PAD;

    let top = placeAbove
      ? btnRect.top - GAP - tipHeight
      : btnRect.bottom + GAP;
    top = Math.max(VIEWPORT_PAD, Math.min(top, vh - tipHeight - VIEWPORT_PAD));

    const idealLeft = btnRect.left + btnRect.width / 2 - tipWidth / 2;
    const left = Math.max(
      VIEWPORT_PAD,
      Math.min(idealLeft, vw - tipWidth - VIEWPORT_PAD),
    );

    const originX = Math.max(
      12,
      Math.min(btnRect.left + btnRect.width / 2 - left, tipWidth - 12),
    );

    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.transformOrigin = `${Math.round(originX)}px ${placeAbove ? 'bottom' : 'top'}`;
    tip.style.setProperty('--info-offset-y', placeAbove ? '4px' : '-4px');
  }, []);

  const closeNow = useCallback(
    (immediate = false) => {
      if (openTimerRef.current) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      pinnedByClickRef.current = false;
      isOpenRef.current = false;
      setOpen(false);

      const tip = tipRef.current;
      if (!tip) return;
      tip.setAttribute('data-open', 'false');

      const hideNative = () => {
        if (typeof tip.hidePopover !== 'function') return;
        try {
          if (tip.matches(':popover-open')) {
            tip.hidePopover();
          }
        } catch {
          // Ignore
        }
      };

      if (immediate) {
        if (hideDomTimerRef.current) {
          clearTimeout(hideDomTimerRef.current);
          hideDomTimerRef.current = null;
        }
        hideNative();
        return;
      }

      if (hideDomTimerRef.current) clearTimeout(hideDomTimerRef.current);
      hideDomTimerRef.current = setTimeout(() => {
        hideDomTimerRef.current = null;
        if (!isOpenRef.current) {
          hideNative();
        }
      }, EXIT_MS);
    },
    [],
  );

  const openNow = useCallback(
    (pinned = false) => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (openTimerRef.current) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (hideDomTimerRef.current) {
        clearTimeout(hideDomTimerRef.current);
        hideDomTimerRef.current = null;
      }

      const tip = tipRef.current;
      if (!tip) return;

      pinnedByClickRef.current = pinned || pinnedByClickRef.current;

      if (typeof tip.showPopover === 'function') {
        try {
          if (!tip.matches(':popover-open')) {
            tip.showPopover();
          }
        } catch {
          // Fallback still shows via fixed positioning
        }
      }

      // Measure & clamp before revealing so it never flashes at (0, 0)
      positionTip();
      isOpenRef.current = true;
      setOpen(true);

      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (isOpenRef.current && tipRef.current) {
          positionTip();
          tipRef.current.setAttribute('data-open', 'true');
        }
      });
    },
    [positionTip],
  );

  const scheduleOpen = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (isOpenRef.current) return;
    if (openTimerRef.current) clearTimeout(openTimerRef.current);
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      openNow(false);
    }, HOVER_OPEN_MS);
  }, [openNow]);

  const scheduleClose = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (pinnedByClickRef.current) return;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      closeNow(false);
    }, HOVER_CLOSE_MS);
  }, [closeNow]);

  useEffect(() => {
    const btn = buttonRef.current;
    const tip = tipRef.current;
    if (!btn || !tip) return;

    const parentPopover = btn.parentElement?.closest('[popover]');
    const handleParentToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') {
        closeNow(true);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpenRef.current) {
        event.stopPropagation();
        closeNow(false);
        btn.focus();
      }
    };

    const handlePointerDownOutside = (event: PointerEvent) => {
      if (!isOpenRef.current) return;
      const target = event.target as Node;
      if (!btn.contains(target) && !tip.contains(target)) {
        closeNow(false);
      }
    };

    const handleViewportChange = () => {
      if (isOpenRef.current) {
        closeNow(true);
      }
    };

    parentPopover?.addEventListener('toggle', handleParentToggle);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handlePointerDownOutside);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      clearTimers();
      parentPopover?.removeEventListener('toggle', handleParentToggle);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [clearTimers, closeNow]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') scheduleOpen();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') scheduleClose();
        }}
        onFocus={() => openNow(false)}
        onBlur={() => {
          if (!pinnedByClickRef.current) scheduleClose();
        }}
        onClick={() => {
          if (isOpenRef.current && pinnedByClickRef.current) {
            closeNow(false);
          } else {
            openNow(true);
          }
        }}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-[color,background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-surface-muted hover:text-ink active:scale-[0.92] focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <Info size={14} weight={open ? 'fill' : 'regular'} aria-hidden="true" />
      </button>

      <div
        ref={tipRef}
        id={tipId}
        role="region"
        aria-label={label}
        data-open="false"
        {...({ popover: 'manual' } as Record<string, string>)}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse' && closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') scheduleClose();
        }}
        className="info-popup z-50 w-[min(16.5rem,calc(100vw-1.5rem))] rounded-xl border border-line-strong bg-surface-elevated px-3 py-2.5 text-xs leading-relaxed text-ink shadow-xl"
      >
        {content}
      </div>
    </>
  );
}
