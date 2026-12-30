'use client';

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

const OPTIONS: readonly PetSelection[] = ['off', ...PET_IDS];

function readEffectiveTheme(): PetTheme {
  if (typeof window === 'undefined') return 'dark';
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  const content = meta?.content?.trim().toLowerCase() ?? 'light dark';
  if (content === 'dark') return 'dark';
  if (content === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function PetThumbCanvas({
  pet,
  theme,
}: {
  pet: PetDefinition;
  theme: PetTheme;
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
      className="h-7 w-7 [image-rendering:pixelated]"
    />
  );
}

export function PetPicker() {
  const petCtx = useOptionalPet();
  const baseId = useId().replace(/:/g, '');
  const groupLabelId = `${baseId}-pet-group`;
  const [theme, setTheme] = useState<PetTheme>('dark');
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const sync = () => setTheme(readEffectiveTheme());
    sync();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', sync);

    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    );
    const observer = meta
      ? new MutationObserver(sync)
      : null;
    if (meta && observer) {
      observer.observe(meta, { attributes: true, attributeFilter: ['content'] });
    }

    return () => {
      mq.removeEventListener('change', sync);
      observer?.disconnect();
    };
  }, []);

  const selection: PetSelection = petCtx?.selection ?? 'off';
  const setSelection = petCtx?.setSelection;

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

  const selectedPet =
    selection !== 'off' ? PET_BY_ID[selection] : null;

  if (!petCtx) return null;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span
          id={groupLabelId}
          className="text-trim text-sm font-medium text-ink"
        >
          Companion
        </span>
        <span className="text-xs text-ink-subtle">
          {selectedPet ? selectedPet.name : 'Off'}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={groupLabelId}
        className="grid grid-cols-3 gap-1.5"
      >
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
          className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
            selection === 'off'
              ? 'border-ink/40 bg-surface text-ink'
              : 'border-line bg-surface-muted/60 text-ink-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          <span
            aria-hidden="true"
            className="grid h-7 w-7 place-items-center rounded-md border border-dashed border-line-strong font-mono text-[10px] text-ink-subtle"
          >
            —
          </span>
          <span className="text-trim">Off</span>
        </button>

        {PETS.map((pet, i) => {
          const optIndex = i + 1;
          const isSelected = selection === pet.id;
          const ringColor = pet.accentHex[theme];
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
              style={
                isSelected
                  ? {
                      borderColor: ringColor,
                      boxShadow: `inset 0 0 0 1px ${ringColor}`,
                    }
                  : undefined
              }
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                isSelected
                  ? 'bg-surface text-ink'
                  : 'border-line bg-surface-muted/60 text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <PetThumbCanvas pet={pet} theme={theme} />
              <span className="text-trim">{pet.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
