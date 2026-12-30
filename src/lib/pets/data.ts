/**
 * Pure deterministic constants, anchors, state metadata, badge colors, and
 * pixel-art glyphs for BriefReady interactive pets.
 * Zero React, DOM, or network dependencies.
 */
import type {
  PetAnchor,
  PetBadgeColors,
  PetId,
  PetMood,
  PetStateInfo,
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

export const PET_MOOD_PRIORITY: readonly PetMood[] = [
  'sleep',
  'alert',
  'curious',
  'idle',
];

export const PET_STATE_INFO: Readonly<Record<string, PetStateInfo>> = {
  sleep: {
    key: 'sleep',
    kind: 'mood',
    priority: 1,
    label: 'Sleep',
    shortDesc: 'Quietly naps when the tab is hidden or the workspace stays calm.',
    triggers: [
      'Tab hidden (visibilitychange)',
      'Idle > 60s (pauses rAF loop)',
      'Calm idle > 12s (shows quiet zzz on visible tab)',
    ],
    notes:
      'Highest priority (1 of 4). Uses Mochi’s tucked Loaf pose in Curated mode with the same uniform animated z Z overlay as all other pets (Idle + Overlays Only shows idle + closed eyes + z Z).',
  },
  alert: {
    key: 'alert',
    kind: 'mood',
    priority: 2,
    label: 'Alert',
    shortDesc:
      'Snaps to attention when something hits a hard limit, fails, or is about to clear.',
    triggers: [
      'draftText.length > MAX_BRIEF_CHARS (15,000 char cap)',
      'analyzeError (ErrorBanner visible)',
      'HoldClearButton holding (optional onHoldChange)',
    ],
    notes:
      'Priority 2 of 4. Body stays grounded most of the time with a calm periodic attention pulse, floating ! badge, and subtle sweatdrop. Stays clear of open SettingsPopover.',
  },
  curious: {
    key: 'curious',
    kind: 'mood',
    priority: 3,
    label: 'Curious',
    shortDesc:
      'Ponders during extraction, verification, ambiguities, clashes, or off-path screens.',
    triggers: [
      'Analyzing: loaderStage === "extracting", "verifying", or "questions"',
      'NonProjectState (!analysis.isProjectRequest)',
      'not-found.tsx (<PetSceneMarker scene="not-found" />)',
      'conflicts.length > 0 or needs_review (unverified) items > 0',
    ],
    notes:
      'Priority 3 of 4. All 5 pets (including Pip) stay upright with zero tilt and use the uniform idle + animated ? overlay.',
  },
  idle: {
    key: 'idle',
    kind: 'mood',
    priority: 4,
    label: 'Idle',
    shortDesc:
      'Calm default perch across landing, workspace, privacy, and Manual / Fallback.',
    triggers: [
      'Default across /, /workspace, /privacy',
      'Fallback results (source === "fallback" / Manual / Fallback)',
    ],
    notes:
      'Lowest priority (4 of 4). Uses each pet’s clean idle sprite with no badge overlays.',
  },
  hop: {
    key: 'hop',
    kind: 'emote',
    priority: null,
    label: 'Hop',
    shortDesc:
      'One-shot ~450ms joyful bounce with accent pixel sparkles, then returns to current mood.',
    triggers: [
      'Pet tap / poke (< 6px, < 250ms)',
      'Analyzing done (isProjectRequest === true)',
      'Field edit, item confirm, or question resolve (user_override)',
      'handleClearSession completed',
      'Effective light/dark theme flip',
      'Optional: follow-up / brief.json copied, or Readiness crossing 75%',
    ],
    notes:
      'Zero persistent state. In Curated mode, Miso (Blep) and Pebble (Blossom) flash their signature alt pose at the hop apex.',
  },
  alt: {
    key: 'alt',
    kind: 'pose',
    priority: null,
    label: 'Alt Trick',
    shortDesc: 'Each pet’s signature quirk pose — Loaf, Blep, Hoot, Peek, or Blossom.',
    triggers: [
      'Double-tap on the pet hitbox',
      'Curated mood reuse: Mochi sleep (Loaf)',
      'Curated hop apex flash: Miso (Blep), Pebble (Blossom)',
    ],
    notes:
      'Baked glyphs: miso.alt has heart, pip.alt (Hoot) has a floating musical note ♪, pebble.alt has blossom + bubble. mochi.alt (Loaf) and kuro.alt (Peek) have no baked badge.',
  },
  glide: {
    key: 'glide',
    kind: 'physics',
    priority: null,
    label: 'Glide',
    shortDesc: 'Pet-specific airborne descent pose for medium and high drops.',
    triggers: [
      'Drop height 90–220px: brief tumble -> glide',
      'Drop height > 220px: apex blink (!) -> full glide',
    ],
    notes:
      'Paper Parasol (Mochi), Ear-Copter (Miso), Silent Glide (Pip), Zero-G Drift (Kuro), Lotus Leaf (Pebble). Short drops (< 90px) use normal fall + landing squash.',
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
  heart: [
    '.#.#.',
    '#####',
    '.###.',
    '..#..',
  ],
  sparkle: [
    '.#.',
    '###',
    '.#.',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type PetGlyphKey = keyof typeof PET_GLYPHS;
