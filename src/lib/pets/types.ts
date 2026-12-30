/**
 * BriefReady interactive pixel pets — pure TypeScript types, zero React imports.
 */

export const PET_IDS = ['mochi', 'miso', 'pip', 'kuro', 'pebble'] as const;
export type PetId = (typeof PET_IDS)[number];

export type PetSelection = PetId | 'off';

export const PET_POSE_KEYS = ['idle', 'glide', 'alt'] as const;
export type PetPoseKey = (typeof PET_POSE_KEYS)[number];

export type PetTheme = 'light' | 'dark';

export interface PetAccentHex {
  readonly light: string;
  readonly dark: string;
}

export interface PetPalette {
  readonly light: Readonly<Record<string, string>>;
  readonly dark: Readonly<Record<string, string>>;
}

export interface PetPose {
  readonly label: string;
  /** Strictly 20 rows of 20 single-char palette keys ('.' = transparent). */
  readonly rows: readonly string[];
  /**
   * Logical pixels from the bottom edge of the 20x20 sprite box to the
   * resting foot/body baseline (excludes Kuro's detached floating wisps).
   */
  readonly footOffset: number;
}

export const PET_MOODS = ['sleep', 'alert', 'curious', 'idle'] as const;
export type PetMood = (typeof PET_MOODS)[number];

export const PET_OVERLAYS = ['sleep', 'alert', 'curious'] as const;
export type PetOverlayKind = (typeof PET_OVERLAYS)[number];

export type PetLoaderStage = 'extracting' | 'verifying' | 'questions' | 'done';

export interface PetHeadOffset {
  readonly headX: number;
  readonly headY: number;
}

export interface PetAnchor {
  readonly eyeRow: number;
  readonly leftEyeX: number;
  readonly rightEyeX: number;
  readonly headX: number;
  readonly headY: number;
  readonly lidKey: string;
  readonly sleepUsesAlt: boolean;
  readonly sleepHeadOffset?: PetHeadOffset;
  readonly hopFlashesAlt: boolean;
  readonly altBakedGlyph: 'heart' | 'note' | 'bubble' | null;
}

export interface PetBadgeColors {
  readonly alert: string;
  readonly alertShadow: string;
  readonly curious: string;
  readonly curiousShadow: string;
  readonly sleep: string;
  readonly sweat: string;
  readonly lidDark: string;
}

export type PetStateKind = 'mood' | 'emote' | 'pose' | 'physics';

export interface PetStateInfo {
  readonly key: string;
  readonly kind: PetStateKind;
  readonly priority: number | null;
  readonly label: string;
  readonly shortDesc: string;
  readonly triggers: readonly string[];
  readonly notes: string;
}

export interface PetSignals {
  readonly tabHidden: boolean;
  readonly idleSeconds: number;
  readonly isOverCap: boolean;
  readonly hasError: boolean;
  readonly isHoldingClear: boolean;
  readonly isAnalyzing: boolean;
  readonly loaderStage: PetLoaderStage | null;
  readonly isProjectRequest: boolean | null;
  readonly isNotFound: boolean;
  readonly conflictCount: number;
  readonly unverifiedCount: number;
}

export interface PetMoodMatch {
  readonly mood: PetMood;
  readonly reason: string;
}

export interface PetMoodResult {
  readonly mood: PetMood;
  readonly reason: string;
  readonly matches: PetMoodMatch[];
}

export interface PetPoseResolution {
  readonly poseKey: PetPoseKey;
  readonly overlay: PetOverlayKind | null;
  readonly suppressBadge: boolean;
  readonly tiltDeg: number;
  readonly shake: boolean;
  readonly showSweat: boolean;
}

export type PetDropTier = 'short' | 'medium' | 'high';

export interface PetPerch {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly tiltDeg?: number;
  readonly radius?: number;
  readonly label?: string;
  readonly kind?: string;
}

export interface PetPerchSample {
  readonly y: number;
  readonly supported: boolean;
  readonly onCurve: boolean;
}

export interface PetBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface PetBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  grounded: boolean;
  perchId: string | null;
  tier: PetDropTier;
  fallTime: number;
  peakY: number;
  dropHeightPx: number;
  isGliding: boolean;
  showApexAlert: boolean;
  apexTimer: number;
  squashX: number;
  squashY: number;
  tiltDeg: number;
  facing: 1 | -1;
}

export interface PetInstance {
  id: PetId;
  body: PetBody;
}

export interface PetRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface PetDefinition {
  readonly id: PetId;
  readonly name: string;
  /** Plain creature label only — avoid BriefReady status-badge words in UI. */
  readonly subtitle: string;
  /** Token-harmonization metadata for picker rings/particles only (not UI status). */
  readonly accentLabel: string;
  readonly accentHex: PetAccentHex;
  readonly glideLabel: string;
  readonly blurb: string;
  readonly palette: PetPalette;
  readonly poses: Readonly<Record<PetPoseKey, PetPose>>;
}
