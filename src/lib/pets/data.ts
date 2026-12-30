/**
 * Pure deterministic constants, anchors, state metadata, badge colors, and
 * pixel-art glyphs for BriefReady interactive pets.
 * Zero React, DOM, or network dependencies.
 */
import type {
  PetAnchor,
  PetBadgeColors,
  PetId,
  PetTheme,
} from '@/lib/pets/types';

export const PET_DEFAULT_PAD = {
  padTop: 8,
  padSide: 4,
  padBottom: 4,
} as const;

export const PET_LOGICAL_WIDTH = 28 as const;
export const PET_LOGICAL_HEIGHT = 32 as const;
export const PET_FLOOR_Y = 28 as const;
export const PET_HALF_FOOT = 8 as const;
export const PET_BODY_WIDTH = 40 as const;
export const PET_BODY_HEIGHT = 64 as const;
export const PET_STORAGE_KEY = 'briefready.pet' as const;

/**
 * Verified per-pet eye/head anchors measured directly from each pet's idle
 * 20x20 rows (eye pixels hit real `ge`/`ee`/`fe` pixels; `lidKey` exists in
 * both light and dark palettes).
 */
export const PET_ANCHORS: Readonly<Record<PetId, PetAnchor>> = {
  mochi: {
    eyeRow: 6,
    leftEyeX: 4,
    rightEyeX: 9,
    headX: 7,
    headY: 1,
    lidKey: 'b',
    sleepUsesAlt: true,
    sleepHeadOffset: { headX: 8, headY: 6 },
    hopFlashesAlt: false,
    altBakedGlyph: null,
  },
  miso: {
    eyeRow: 7,
    leftEyeX: 4,
    rightEyeX: 9,
    headX: 7,
    headY: 2,
    lidKey: 't',
    sleepUsesAlt: false,
    hopFlashesAlt: true,
    altBakedGlyph: 'heart',
  },
  pip: {
    eyeRow: 6,
    leftEyeX: 6,
    rightEyeX: 12,
    headX: 9,
    headY: 1,
    lidKey: 'w',
    sleepUsesAlt: false,
    hopFlashesAlt: false,
    altBakedGlyph: 'note',
  },
  kuro: {
    eyeRow: 7,
    leftEyeX: 6,
    rightEyeX: 11,
    headX: 9,
    headY: 2,
    lidKey: 'w',
    sleepUsesAlt: false,
    hopFlashesAlt: false,
    altBakedGlyph: null,
  },
  pebble: {
    eyeRow: 4,
    leftEyeX: 5,
    rightEyeX: 13,
    headX: 9,
    headY: 2,
    lidKey: 'm',
    sleepUsesAlt: false,
    hopFlashesAlt: true,
    altBakedGlyph: 'bubble',
  },
};

export const PET_BADGE_COLORS: Readonly<Record<PetTheme, PetBadgeColors>> = {
  light: {
    alert: '#b52d29',
    alertShadow: '#ffffff',
    curious: '#5c3d99',
    curiousShadow: '#ffffff',
    sleep: '#3b5f9e',
    sweat: '#4b9cd3',
    lidDark: '#1a1f2b',
  },
  dark: {
    alert: '#f28b82',
    alertShadow: '#241416',
    curious: '#cfc2e8',
    curiousShadow: '#1a1526',
    sleep: '#a6c1f0',
    sweat: '#8ed0ff',
    lidDark: '#141821',
  },
};

export const PET_GLYPHS = {
  z: [
    '####',
    '..#.',
    '.#..',
    '####',
  ],
  Z: [
    '#####',
    '...#.',
    '..#..',
    '.#...',
    '#####',
  ],
  bang: [
    '#',
    '#',
    '#',
    '.',
    '#',
  ],
  qmark: [
    '###',
    '..#',
    '.#.',
    '...',
    '.#.',
  ],
  sparkle: [
    '.#.',
    '###',
    '.#.',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;
