'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface PrivacyTocItem {
  readonly href: string;
  readonly id: string;
  readonly num: string;
  readonly label: string;
}

export function PrivacyTocNav({
  items,
}: {
  items: readonly PrivacyTocItem[];
}) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? '');
  const [indicator, setIndicator] = useState<{
    top: number;
    height: number;
  } | null>(null);

  const listRef = useRef<HTMLUListElement | null>(null);
  const linkRefs = useRef<Partial<Record<string, HTMLAnchorElement | null>>>({});
  // Suppresses intermediate scroll-spy updates during programmatic anchor jumps
  // so 1 -> 5 and 5 -> 1 glide symmetrically in one unbroken move.
  const lockedTargetRef = useRef<string | null>(null);
  const lockTimerRef = useRef<number | null>(null);

  const releaseLock = useCallback(() => {
    lockedTargetRef.current = null;
    if (lockTimerRef.current !== null) {
      window.clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
  }, []);

  const measureIndicator = useCallback(() => {
    const activeLink = linkRefs.current[activeId];
    if (!activeLink) return;
    setIndicator({
      top: activeLink.offsetTop,
      height: activeLink.offsetHeight,
    });
  }, [activeId]);

  useEffect(() => {
    measureIndicator();
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureIndicator);
    observer.observe(list);
    return () => observer.disconnect();
  }, [measureIndicator]);

  useEffect(() => {
    const sections = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (sections.length === 0) return;

    const handleScroll = () => {
      if (lockedTargetRef.current !== null) return;

      const scrollY = window.scrollY;
      if (scrollY <= 8) {
        setActiveId(sections[0].id);
        return;
      }

      const atBottom =
        window.innerHeight + scrollY >=
        document.documentElement.scrollHeight - 24;
      if (atBottom) {
        setActiveId(sections[sections.length - 1].id);
        return;
      }

      const probeY = 180;
      let current = sections[0].id;
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= probeY) {
          current = section.id;
        }
      }
      setActiveId(current);
    };

    const handleScrollEnd = () => {
      releaseLock();
      handleScroll();
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    window.addEventListener('scrollend', handleScrollEnd, { passive: true });
    // User manual input immediately releases the click lock.
    window.addEventListener('wheel', releaseLock, { passive: true });
    window.addEventListener('touchstart', releaseLock, { passive: true });

    return () => {
      releaseLock();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      window.removeEventListener('scrollend', handleScrollEnd);
      window.removeEventListener('wheel', releaseLock);
      window.removeEventListener('touchstart', releaseLock);
    };
  }, [items, releaseLock]);

  const handleLinkClick = useCallback(
    (id: string) => {
      releaseLock();
      lockedTargetRef.current = id;
      setActiveId(id);
      lockTimerRef.current = window.setTimeout(() => {
        releaseLock();
      }, 900);
    },
    [releaseLock],
  );

  return (
    <nav aria-label="On this page" className="sticky top-24">
      <p className="pl-5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-subtle">
        Sections
      </p>
      <ul
        ref={listRef}
        className="relative mt-4 space-y-1 border-l border-line"
      >
        {indicator && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-px top-0 w-[2px] rounded-full bg-ink transition-[transform,height] duration-250 ease-[var(--ease-out)] motion-reduce:transition-none"
            style={{
              height: `${indicator.height}px`,
              transform: `translate3d(0, ${indicator.top}px, 0)`,
            }}
          />
        )}
        {items.map((item) => {
          const isActive = activeId === item.id;
          return (
            <li key={item.id}>
              <a
                ref={(node) => {
                  linkRefs.current[item.id] = node;
                }}
                href={item.href}
                onClick={() => handleLinkClick(item.id)}
                aria-current={isActive ? 'location' : undefined}
                className={`flex items-baseline gap-2.5 py-1.5 pl-5 text-sm font-medium transition-colors duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink ${
                  isActive
                    ? 'text-ink'
                    : 'text-ink-subtle hover:text-ink-muted'
                }`}
              >
                <span
                  className={`font-mono text-[11px] tabular-nums transition-colors duration-200 ease-[var(--ease-out)] ${
                    isActive ? 'text-ink' : 'text-ink-subtle/75'
                  }`}
                >
                  {item.num}
                </span>
                <span>{item.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
