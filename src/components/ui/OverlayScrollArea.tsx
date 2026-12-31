'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

export interface OverlayScrollAreaProps {
  children: ReactNode;
  className?: string;
  scrollClassName?: string;
  contentClassName?: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
}

const MIN_THUMB_PX = 28;
const TRACK_INSET_PX = 6;
const HIDE_DELAY_MS = 750;

/**
 * Zero-layout-shift scroll area with a floating overlay scrollbar thumb that
 * fades in on scroll movement or hover and fades out when idle.
 */
export function OverlayScrollArea({
  children,
  className = '',
  scrollClassName = '',
  contentClassName = '',
  scrollRef,
}: OverlayScrollAreaProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [thumb, setThumb] = useState<{
    top: number;
    height: number;
    scrollable: boolean;
  }>({ top: 0, height: 0, scrollable: false });
  const [visible, setVisible] = useState(false);

  const getScrollEl = useCallback(
    () => scrollRef?.current ?? internalRef.current,
    [scrollRef],
  );

  const updateMetrics = useCallback(() => {
    const el = getScrollEl();
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 1) {
      setThumb((prev) =>
        prev.scrollable ? { top: 0, height: 0, scrollable: false } : prev,
      );
      return;
    }

    const trackHeight = Math.max(0, clientHeight - TRACK_INSET_PX * 2);
    const ratio = clientHeight / scrollHeight;
    const height = Math.max(
      MIN_THUMB_PX,
      Math.min(trackHeight, Math.round(trackHeight * ratio)),
    );
    const maxScroll = scrollHeight - clientHeight;
    const maxTop = Math.max(0, trackHeight - height);
    const top =
      TRACK_INSET_PX +
      (maxScroll > 0 ? Math.round((scrollTop / maxScroll) * maxTop) : 0);

    setThumb({ top, height, scrollable: true });
  }, [getScrollEl]);

  const revealTemporarily = useCallback(() => {
    updateMetrics();
    setVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      setVisible(false);
    }, HIDE_DELAY_MS);
  }, [updateMetrics]);

  useEffect(() => {
    updateMetrics();
    const el = getScrollEl();
    const content = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      updateMetrics();
    });
    ro.observe(el);
    if (content) ro.observe(content);

    return () => {
      ro.disconnect();
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [getScrollEl, updateMetrics]);

  const setMergedRef = useCallback(
    (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (scrollRef) {
        scrollRef.current = node;
      }
    },
    [scrollRef],
  );

  return (
    <div
      className={`relative min-h-0 flex-1 overflow-hidden ${className}`}
      onPointerEnter={() => {
        updateMetrics();
        setVisible(true);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      }}
      onPointerLeave={() => {
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => setVisible(false), 260);
      }}
    >
      <div
        ref={setMergedRef}
        onScroll={revealTemporarily}
        onWheel={() => revealTemporarily()}
        className={`pane-scroll h-full overflow-y-auto ${scrollClassName}`}
      >
        <div ref={contentRef} className={`min-h-full ${contentClassName}`}>
          {children}
        </div>
      </div>

      {thumb.scrollable ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute right-[3px] w-[5px] rounded-full bg-ink/25 transition-opacity duration-200 dark:bg-ink/30 ${
            visible ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            top: `${thumb.top}px`,
            height: `${thumb.height}px`,
          }}
        />
      ) : null}
    </div>
  );
}
