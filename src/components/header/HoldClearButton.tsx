'use client';

import { CheckCircle, Trash } from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

const HOLD_DURATION_MS = 1400;
const CLEARED_FEEDBACK_MS = 2000;

export interface HoldClearButtonProps {
  disabled?: boolean;
  onConfirm: () => void;
  onHoldChange?: (holding: boolean) => void;
}

type ButtonPhase = 'active' | 'cleared' | 'empty';

export function HoldClearButton({
  disabled = false,
  onConfirm,
  onHoldChange,
}: HoldClearButtonProps) {
  const [holding, setHolding] = useState(false);
  const [justCleared, setJustCleared] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const isHoldingRef = useRef(false);

  const phase: ButtonPhase = justCleared
    ? 'cleared'
    : disabled
      ? 'empty'
      : 'active';
  const isInteractive = phase === 'active';

  const onHoldChangeRef = useRef(onHoldChange);
  useEffect(() => {
    onHoldChangeRef.current = onHoldChange;
  }, [onHoldChange]);

  const cancelHold = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    activePointerIdRef.current = null;
    const wasHolding = isHoldingRef.current;
    isHoldingRef.current = false;
    setHolding(false);
    if (wasHolding) {
      onHoldChangeRef.current?.(false);
    }
  }, []);

  const startHold = useCallback(() => {
    if (!isInteractive || isHoldingRef.current) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    isHoldingRef.current = true;
    setHolding(true);
    onHoldChangeRef.current?.(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      activePointerIdRef.current = null;
      isHoldingRef.current = false;
      setHolding(false);
      onHoldChangeRef.current?.(false);
      setJustCleared(true);
      onConfirm();

      if (clearedTimerRef.current) clearTimeout(clearedTimerRef.current);
      clearedTimerRef.current = setTimeout(() => {
        clearedTimerRef.current = null;
        setJustCleared(false);
      }, CLEARED_FEEDBACK_MS);
    }, HOLD_DURATION_MS);
  }, [isInteractive, onConfirm]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (clearedTimerRef.current) clearTimeout(clearedTimerRef.current);
      if (isHoldingRef.current) {
        isHoldingRef.current = false;
        onHoldChangeRef.current?.(false);
      }
    };
  }, []);

  // Reset cleared banner immediately if user closes the parent popover early
  useEffect(() => {
    if (!justCleared) return;
    const popover = rootRef.current?.closest('[popover]');
    if (!popover) return;
    const handleToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') {
        if (clearedTimerRef.current) {
          clearTimeout(clearedTimerRef.current);
          clearedTimerRef.current = null;
        }
        setJustCleared(false);
      }
    };
    popover.addEventListener('toggle', handleToggle);
    return () => popover.removeEventListener('toggle', handleToggle);
  }, [justCleared]);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!isInteractive || event.button !== 0) return;
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    startHold();
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (!isHoldingRef.current || activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const pad = 4;
    const inside =
      event.clientX >= rect.left - pad &&
      event.clientX <= rect.right + pad &&
      event.clientY >= rect.top - pad &&
      event.clientY <= rect.bottom + pad;
    if (!inside) {
      cancelHold();
    }
  }

  function handlePointerEnd(event: PointerEvent<HTMLButtonElement>) {
    if (activePointerIdRef.current === event.pointerId) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore
      }
      cancelHold();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!isInteractive) return;
    if (event.key === 'Escape' && isHoldingRef.current) {
      event.stopPropagation();
      cancelHold();
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) {
        startHold();
      }
    }
  }

  function handleKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === ' ' || event.key === 'Enter') {
      cancelHold();
    }
  }

  const statusKey =
    phase === 'empty' ? 'empty' : holding ? 'clearing' : 'hold';

  const labelContent = (
    <>
      <span className="inline-flex items-center gap-2">
        <Trash size={15} weight="regular" aria-hidden="true" />
        <span className="text-trim">Clear session</span>
      </span>
      <span className="relative inline-grid items-center justify-items-end text-xs opacity-85">
        <span
          data-visible={statusKey === 'hold' ? 'true' : 'false'}
          className="hold-status-text text-trim col-start-1 row-start-1"
        >
          Hold
        </span>
        <span
          data-visible={statusKey === 'clearing' ? 'true' : 'false'}
          className="hold-status-text text-trim col-start-1 row-start-1"
        >
          Clearing…
        </span>
        <span
          data-visible={statusKey === 'empty' ? 'true' : 'false'}
          className="hold-status-text text-trim col-start-1 row-start-1"
        >
          Empty
        </span>
      </span>
    </>
  );

  const bgClass =
    phase === 'cleared'
      ? 'bg-badge-verified-bg'
      : phase === 'empty'
        ? 'bg-badge-clash-bg/45'
        : 'bg-badge-clash-bg';

  return (
    <div ref={rootRef} className="w-full">
      <button
        type="button"
        disabled={!isInteractive}
        data-phase={phase}
        data-holding={holding ? 'true' : undefined}
        aria-label={
          phase === 'cleared'
            ? 'Session cleared'
            : phase === 'empty'
              ? 'No active session to clear'
              : 'Hold to clear current session'
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={cancelHold}
        className={`hold-clear-btn relative flex h-10 w-full select-none touch-none items-center overflow-hidden rounded-xl text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-badge-clash-fg ${bgClass} ${
          phase === 'active'
            ? 'text-badge-clash-fg hover:brightness-110'
            : phase === 'empty'
              ? 'text-badge-clash-fg/55'
              : 'cursor-default! text-badge-verified-fg'
        }`}
      >
        {/* Active / Empty layer */}
        <span
          data-visible={phase !== 'cleared' ? 'true' : 'false'}
          className="hold-clear-layer absolute inset-0 flex items-center justify-between px-3"
        >
          {labelContent}
        </span>

        {/* Hold wipe overlay */}
        <span
          aria-hidden="true"
          className="hold-clear-overlay pointer-events-none absolute inset-0 flex items-center justify-between bg-badge-clash-fg px-3 text-sm font-medium text-void"
        >
          {labelContent}
        </span>

        {/* Cleared confirmation layer */}
        <span
          role={phase === 'cleared' ? 'status' : undefined}
          aria-live={phase === 'cleared' ? 'polite' : undefined}
          data-visible={phase === 'cleared' ? 'true' : 'false'}
          className="hold-clear-layer pointer-events-none absolute inset-0 flex items-center justify-center gap-2 px-3 text-badge-verified-fg"
        >
          <CheckCircle size={15} weight="fill" aria-hidden="true" />
          <span className="text-trim">Session cleared</span>
        </span>
      </button>
    </div>
  );
}
