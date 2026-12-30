'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';

export interface SlidingIndicatorRect {
  offset: number;
  size: number;
}

/**
 * Measures the active element inside a container along the horizontal (`x`) or
 * vertical (`y`) axis and keeps the indicator synced via ResizeObserver.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeElRef: RefObject<HTMLElement | null>,
  activeKey: string,
  axis: 'x' | 'y' = 'x',
): SlidingIndicatorRect | null {
  const [indicator, setIndicator] = useState<SlidingIndicatorRect | null>(null);

  const measure = useCallback(() => {
    const activeEl = activeElRef.current;
    if (!activeEl) return;
    setIndicator(
      axis === 'x'
        ? { offset: activeEl.offsetLeft, size: activeEl.offsetWidth }
        : { offset: activeEl.offsetTop, size: activeEl.offsetHeight },
    );
  }, [activeElRef, axis]);

  useEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeKey, containerRef, measure]);

  return indicator;
}
