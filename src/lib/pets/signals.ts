/**
 * Pure deterministic mood resolution, pose/overlay mapping, and loop-pause
 * logic for BriefReady interactive pets. Zero React or DOM dependencies.
 */
import { PET_ANCHORS } from '@/lib/pets/data';
import type {
  PetId,
  PetMood,
  PetMoodMatch,
  PetMoodResult,
  PetPoseResolution,
  PetSelection,
  PetSignals,
} from '@/lib/pets/types';

export interface ResolvePoseOptions {
  readonly isAirborne?: boolean;
  readonly isGliding?: boolean;
  readonly isHopping?: boolean;
  readonly isAltTrick?: boolean;
  readonly altCompareMode?: 'curated' | 'overlayOnly';
}

export interface ShouldPauseLoopParams {
  readonly selection: PetSelection;
  readonly tabHidden: boolean;
  readonly idleSeconds: number;
  readonly modalOpen: boolean;
}

/**
 * Resolves the winning pet mood in strict priority order:
 * sleep > alert > curious > idle
 *
 * Returns { mood, reason, matches } with EVERY matching signal ordered by
 * priority so diagnostic/UI views can inspect overridden lower signals.
 */
export function resolveMood(signals: Partial<PetSignals>): PetMoodResult {
  const s = signals ?? {};
  const idleSeconds = Number(s.idleSeconds) || 0;
  const conflictCount = Number(s.conflictCount) || 0;
  const unverifiedCount = Number(s.unverifiedCount) || 0;
  const loaderStage = s.loaderStage ?? null;

  const matches: PetMoodMatch[] = [];

  // 1. sleep
  if (s.tabHidden) {
    matches.push({ mood: 'sleep', reason: 'Tab hidden' });
  }
  if (idleSeconds >= 60) {
    matches.push({ mood: 'sleep', reason: 'Idle >= 60s (rAF paused)' });
  } else if (idleSeconds >= 12) {
    matches.push({ mood: 'sleep', reason: 'Idle >= 12s (quiet zzz)' });
  }

  // 2. alert
  if (s.isOverCap) {
    matches.push({ mood: 'alert', reason: 'Over 15,000 char cap' });
  }
  if (s.hasError) {
    matches.push({ mood: 'alert', reason: 'Analyze error (ErrorBanner)' });
  }
  if (s.isHoldingClear) {
    matches.push({ mood: 'alert', reason: 'Holding Clear button' });
  }

  // 3. curious
  if (
    s.isAnalyzing &&
    (loaderStage === 'extracting' ||
      loaderStage === 'verifying' ||
      loaderStage === 'questions')
  ) {
    matches.push({ mood: 'curious', reason: `Analyzing: ${loaderStage}` });
  }
  if (s.isProjectRequest === false) {
    matches.push({ mood: 'curious', reason: 'Non-project brief' });
  }
  if (s.isNotFound) {
    matches.push({ mood: 'curious', reason: '404 not-found page' });
  }
  if (conflictCount > 0) {
    matches.push({
      mood: 'curious',
      reason: `Scope-Clash detected (${conflictCount})`,
    });
  }
  if (unverifiedCount > 0) {
    matches.push({
      mood: 'curious',
      reason: `Unverified items (${unverifiedCount})`,
    });
  }

  // 4. idle fallback
  if (matches.length === 0) {
    matches.push({ mood: 'idle', reason: 'Default calm workspace state' });
  }

  const winner = matches[0]!;
  return {
    mood: winner.mood,
    reason: winner.reason,
    matches,
  };
}

/**
 * Resolves which sprite pose key and overlay/flags should be rendered for a
 * given petId, mood, and transient action state.
 *
 * - `curious` stays upright (`tiltDeg: 0`) for all 5 pets.
 * - In `'curated'` mode, `mochi` `sleep` uses its clean Loaf `alt` pose with
 *   the uniform animated `z Z` overlay (`suppressBadge: false`).
 * - In `'curated'` mode, `hopFlashesAlt` pets (`miso`, `pebble`) flash their
 *   `alt` pose while keeping the active mood overlay intact (`suppressBadge: false`).
 */
export function resolvePoseAndOverlay(
  petId: PetId,
  mood: PetMood,
  opts: ResolvePoseOptions = {}
): PetPoseResolution {
  const anchor = PET_ANCHORS[petId];
  const altCompareMode =
    opts.altCompareMode === 'overlayOnly' ? 'overlayOnly' : 'curated';

  if (opts.isGliding) {
    return {
      poseKey: 'glide',
      overlay: null,
      suppressBadge: true,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    };
  }

  if (opts.isAltTrick) {
    return {
      poseKey: 'alt',
      overlay: null,
      suppressBadge: true,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    };
  }

  if (opts.isHopping && altCompareMode === 'curated' && anchor.hopFlashesAlt) {
    return {
      poseKey: 'alt',
      overlay: mood === 'idle' ? null : mood,
      suppressBadge: false,
      tiltDeg: 0,
      shake: false,
      showSweat: mood === 'alert',
    };
  }

  if (mood === 'sleep' && altCompareMode === 'curated' && anchor.sleepUsesAlt) {
    return {
      poseKey: 'alt',
      overlay: 'sleep',
      suppressBadge: false,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    };
  }

  return {
    poseKey: 'idle',
    overlay: mood === 'idle' ? null : mood,
    suppressBadge: false,
    tiltDeg: 0,
    shake: mood === 'alert',
    showSweat: mood === 'alert',
  };
}

/**
 * Returns true when the overlay should stop its requestAnimationFrame loop.
 */
export function shouldPausePetLoop(params: ShouldPauseLoopParams): boolean {
  return (
    params.selection === 'off' ||
    params.tabHidden ||
    params.idleSeconds >= 60 ||
    params.modalOpen
  );
}
