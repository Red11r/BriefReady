'use client';

import { useEffect } from 'react';
import { useOptionalPet } from '@/components/pets/PetContext';

export interface PetSceneMarkerProps {
  readonly scene: 'not-found';
}

export function PetSceneMarker({ scene }: PetSceneMarkerProps) {
  const petCtx = useOptionalPet();
  const setNotFoundActive = petCtx?.setNotFoundActive;

  useEffect(() => {
    if (scene !== 'not-found' || !setNotFoundActive) return;
    setNotFoundActive(true);
    return () => {
      setNotFoundActive(false);
    };
  }, [scene, setNotFoundActive]);

  return null;
}
