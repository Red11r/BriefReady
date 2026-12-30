'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type CopyStatus = 'idle' | 'copied' | 'error';

export function useCopyFeedback(resetMs = 2000, errorResetMs = 2500) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    clearTimer();
    setStatus('idle');
  }, [clearTimer]);

  const copy = useCallback(
    async (text: string, autoClearError = false): Promise<boolean> => {
      if (!text) return false;
      clearTimer();
      try {
        await navigator.clipboard.writeText(text);
        setStatus('copied');
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setStatus('idle');
        }, resetMs);
        return true;
      } catch {
        setStatus('error');
        if (autoClearError) {
          timerRef.current = setTimeout(() => {
            timerRef.current = null;
            setStatus('idle');
          }, errorResetMs);
        }
        return false;
      }
    },
    [clearTimer, errorResetMs, resetMs],
  );

  useEffect(() => clearTimer, [clearTimer]);

  return {
    status,
    copied: status === 'copied',
    copyError: status === 'error',
    copy,
    reset,
  };
}
