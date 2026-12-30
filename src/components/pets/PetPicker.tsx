'use client';

import { CaretDown } from '@phosphor-icons/react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  PETS,
  PET_BY_ID,
  PET_IDS,
  type PetDefinition,
  type PetSelection,
  type PetTheme,
} from '@/lib/pets';
import { useOptionalPet } from '@/components/pets/PetContext';
import { renderPetThumbnail } from '@/components/pets/render-pet';
import {
  readEffectiveTheme,
  subscribeEffectiveTheme,
} from '@/components/pets/theme';

const OPTIONS: readonly PetSelection[] = ['off', ...PET_IDS];

function PetThumbCanvas({
  pet,
  theme,
  className = 'h-7 w-7',
}: {
  pet: PetDefinition;
  theme: PetTheme;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPetThumbnail(canvas, pet, theme, 2);
  }, [pet, theme]);

  return (
    <canvas
      ref={canvasRef}
      width={40}
      height={40}
      aria-hidden="true"
      className={`${className} shrink-0 [image-rendering:pixelated]`}
    />
  );
}

export function PetPicker() {
  const petCtx = useOptionalPet();
  const baseId = useId().replace(/:/g, '');
  const groupLabelId = `${baseId}-pet-group`;
  const panelId = `${baseId}-pet-panel`;
  const [theme, setTheme] = useState<PetTheme>('dark');
  const [expanded, setExpanded] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelInnerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animation | null>(null);
  const mountedRef = useRef(false);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const sync = () => setTheme(readEffectiveTheme());
    sync();
    return subscribeEffectiveTheme(sync);
  }, []);

  // Keep collapsed tray out of keyboard/screen-reader focus order.
  useEffect(() => {
    if (panelInnerRef.current) {
      panelInnerRef.current.inert = !expanded;
    }
  }, [expanded]);

  // Interruptible WAAPI measured-height accordion (zero CSS grid/opacity/transform lag).
  useEffect(() => {
    const panel = panelRef.current;
    const inner = panelInnerRef.current;
    if (!panel || !inner) return;

    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }

    const startH = panel.getBoundingClientRect().height;
    animRef.current?.cancel();
    animRef.current = null;

    const endH = expanded ? inner.getBoundingClientRect().height : 0;
    const prefersReduced =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (
      prefersReduced ||
      Math.abs(endH - startH) < 1 ||
      typeof panel.animate !== 'function'
    ) {
      panel.style.height = expanded ? 'auto' : '0px';
      return;
    }

    panel.style.height = `${endH}px`;
    const anim = panel.animate(
      [{ height: `${startH}px` }, { height: `${endH}px` }],
      {
        duration: expanded ? 200 : 160,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    );
    animRef.current = anim;

    anim.onfinish = () => {
      if (animRef.current === anim) {
        animRef.current = null;
        panel.style.height = expanded ? 'auto' : '0px';
      }
    };
    anim.oncancel = () => {
      if (animRef.current === anim) {
        animRef.current = null;
      }
    };
  }, [expanded]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
      animRef.current = null;
    };
  }, []);

  const selection: PetSelection = petCtx?.selection ?? 'off';
  const setSelection = petCtx?.setSelection;
  const activePet = selection !== 'off' ? PET_BY_ID[selection] : null;
  const selectedIndex = Math.max(0, OPTIONS.indexOf(selection));
  const selectedCol = selectedIndex % 3;
  const selectedRow = Math.floor(selectedIndex / 3);
  const activeRingColor = activePet ? activePet.accentHex[theme] : undefined;

  const handleSelect = useCallback(
    (next: PetSelection) => {
      setSelection?.(next);
    },
    [setSelection],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (index + 1) % OPTIONS.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (index - 1 + OPTIONS.length) % OPTIONS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = OPTIONS.length - 1;
      }
      if (nextIndex === -1) return;

      event.preventDefault();
      const targetOption = OPTIONS[nextIndex]!;
      handleSelect(targetOption);
      itemRefs.current[nextIndex]?.focus();
    },
    [handleSelect],
  );

  if (!petCtx) return null;

  return (
    <div>
      {/* Collapsed row matches Privacy & AI Disclosure spacing, hover & arrow color */}
      <button
        type="button"
        id={groupLabelId}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((prev) => !prev)}
        className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
      >
        <span className="text-trim">Companion</span>

        <span className="flex items-center gap-2">
          {/* Mini preview fades cleanly with zero pixel-art scaling shimmer */}
          <span
            aria-hidden="true"
            className={`inline-flex h-6 w-6 items-center justify-center transition-opacity ease-[var(--ease-out)] motion-reduce:transition-opacity motion-reduce:duration-120 ${
              expanded
                ? 'opacity-0 duration-100'
                : 'opacity-100 duration-160'
            } ${activePet ? '' : 'font-mono text-xs text-ink-subtle'}`}
          >
            {activePet ? (
              <PetThumbCanvas pet={activePet} theme={theme} className="h-5 w-5" />
            ) : (
              '—'
            )}
          </span>

          <CaretDown
            size={14}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-ink-muted transition-[transform,color] duration-200 ease-[var(--ease-out)] group-hover:text-ink motion-reduce:transition-none"
            style={{
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
            }}
          />
        </span>
      </button>

      {/* Interruptible measured-height unboxed 3×2 grid directly on popover surface */}
      <div
        ref={panelRef}
        id={panelId}
        aria-hidden={!expanded}
        style={{ height: '0px', overflow: 'hidden' }}
      >
        <div ref={panelInnerRef}>
          <div className="px-0.5 pb-1 pt-1.5">
            <div
              role="radiogroup"
              aria-labelledby={groupLabelId}
              className="relative grid grid-cols-3 gap-1"
            >
              {/* Single sliding tonal highlight — zero nested tray or card borders */}
              <span
                aria-hidden="true"
                style={{
                  width: 'calc((100% - 8px) / 3)',
                  height: 'calc((100% - 4px) / 2)',
                  transform: `translate3d(calc(${selectedCol} * (100% + 4px)), calc(${selectedRow} * (100% + 4px)), 0)`,
                  borderColor: activeRingColor,
                }}
                className={`pointer-events-none absolute left-0 top-0 rounded-xl border bg-surface-muted transition-[transform,border-color] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                  activeRingColor ? '' : 'border-line-strong'
                }`}
              />

              {/* Off slot */}
              <button
                ref={(el) => {
                  itemRefs.current[0] = el;
                }}
                id={`${baseId}-pet-off`}
                type="button"
                role="radio"
                aria-checked={selection === 'off'}
                tabIndex={selection === 'off' ? 0 : -1}
                onClick={() => handleSelect('off')}
                onKeyDown={(e) => handleKeyDown(e, 0)}
                className={`group/tile relative z-10 flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-medium transition-[background-color,color,transform] duration-180 ease-[var(--ease-out)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink motion-reduce:active:scale-100 ${
                  selection === 'off'
                    ? 'text-ink'
                    : 'text-ink-muted hover:bg-surface-muted/60 hover:text-ink'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="grid h-7 w-7 place-items-center font-mono text-xs text-ink-subtle"
                >
                  —
                </span>
                <span className="text-trim">Off</span>
              </button>

              {PETS.map((pet, i) => {
                const optIndex = i + 1;
                const isSelected = selection === pet.id;
                return (
                  <button
                    key={pet.id}
                    ref={(el) => {
                      itemRefs.current[optIndex] = el;
                    }}
                    id={`${baseId}-pet-${pet.id}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => handleSelect(pet.id)}
                    onKeyDown={(e) => handleKeyDown(e, optIndex)}
                    className={`group/tile relative z-10 flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-medium transition-[background-color,color,transform] duration-180 ease-[var(--ease-out)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink motion-reduce:active:scale-100 ${
                      isSelected
                        ? 'text-ink'
                        : 'text-ink-muted hover:bg-surface-muted/60 hover:text-ink'
                    }`}
                  >
                    <PetThumbCanvas
                      pet={pet}
                      theme={theme}
                      className={`h-7 w-7 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transform-none ${
                        isSelected
                          ? '-translate-y-0.5 scale-[1.06]'
                          : 'group-hover/tile:-translate-y-0.5 group-hover/tile:scale-[1.03]'
                      }`}
                    />
                    <span className="text-trim">{pet.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
