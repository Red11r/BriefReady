'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  PET_IDS,
  PET_STORAGE_KEY,
  type PetId,
  type PetLoaderStage,
  type PetSelection,
} from '@/lib/pets';

export interface PetExternalSignals {
  readonly isOverCap?: boolean;
  readonly hasError?: boolean;
  readonly isAnalyzing?: boolean;
  readonly loaderStage?: PetLoaderStage | null;
  readonly isProjectRequest?: boolean | null;
  readonly conflictCount?: number;
  readonly unverifiedCount?: number;
}

export interface PetProviderProps {
  readonly children: ReactNode;
  readonly signals?: PetExternalSignals;
  readonly modalOpen?: boolean;
}

export interface PetContextValue {
  readonly hydrated: boolean;
  readonly selection: PetSelection;
  readonly setSelection: (next: PetSelection) => void;
  readonly notFoundActive: boolean;
  readonly setNotFoundActive: (active: boolean) => void;
  readonly isHoldingClear: boolean;
  readonly setHoldingClear: (holding: boolean) => void;
  readonly hopNonce: number;
  readonly triggerHop: () => void;
  readonly signals: PetExternalSignals;
  readonly modalOpen: boolean;
}

const DEFAULT_SIGNALS: PetExternalSignals = {};
const DEFAULT_PET_SELECTION: PetSelection = 'mochi';

const PetContext = createContext<PetContextValue | null>(null);

function isValidPetSelection(value: string | null): value is PetSelection {
  if (value === 'off') return true;
  if (!value) return false;
  return (PET_IDS as readonly string[]).includes(value as PetId);
}

function readStoredSelection(): PetSelection {
  try {
    const raw = window.localStorage.getItem(PET_STORAGE_KEY);
    return isValidPetSelection(raw) ? raw : DEFAULT_PET_SELECTION;
  } catch {
    return DEFAULT_PET_SELECTION;
  }
}

export function PetProvider({
  children,
  signals = DEFAULT_SIGNALS,
  modalOpen = false,
}: PetProviderProps) {
  // Default to Mochi on first visit; PetOverlay waits for `hydrated` before
  // painting so users who explicitly saved 'off' never see a flash on reload.
  const [hydrated, setHydrated] = useState(false);
  const [selection, setSelectionState] = useState<PetSelection>(
    DEFAULT_PET_SELECTION,
  );
  const [notFoundActive, setNotFoundActive] = useState(false);
  const [isHoldingClear, setHoldingClear] = useState(false);
  const [hopNonce, setHopNonce] = useState(0);

  useEffect(() => {
    setSelectionState(readStoredSelection());
    setHydrated(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === PET_STORAGE_KEY || event.key === null) {
        setSelectionState(readStoredSelection());
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setSelection = useCallback((next: PetSelection) => {
    setSelectionState(next);
    try {
      // Persist 'off' explicitly so the 'mochi' default never overrides opt-out.
      window.localStorage.setItem(PET_STORAGE_KEY, next);
    } catch {
      // Keep in-memory selection if localStorage is unavailable.
    }
  }, []);

  const triggerHop = useCallback(() => {
    setHopNonce((n) => n + 1);
  }, []);

  const value = useMemo<PetContextValue>(
    () => ({
      hydrated,
      selection,
      setSelection,
      notFoundActive,
      setNotFoundActive,
      isHoldingClear,
      setHoldingClear,
      hopNonce,
      triggerHop,
      signals,
      modalOpen,
    }),
    [
      hydrated,
      selection,
      setSelection,
      notFoundActive,
      setNotFoundActive,
      isHoldingClear,
      setHoldingClear,
      hopNonce,
      triggerHop,
      signals,
      modalOpen,
    ],
  );

  return <PetContext.Provider value={value}>{children}</PetContext.Provider>;
}

export function useOptionalPet(): PetContextValue | null {
  return useContext(PetContext);
}

export function usePet(): PetContextValue {
  const ctx = useContext(PetContext);
  if (!ctx) {
    throw new Error('usePet must be used inside <PetProvider>.');
  }
  return ctx;
}
