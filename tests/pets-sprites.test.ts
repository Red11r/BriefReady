import { describe, expect, it } from 'vitest';
import { PET_IDS, PET_POSE_KEYS } from '@/lib/pets/types';
import {
  PET_BY_ID,
  PET_SPRITE_SIZE,
  PETS,
  getPetById,
} from '@/lib/pets/sprites';
import {
  PET_ANCHORS,
  PET_BADGE_COLORS,
  PET_DEFAULT_PAD,
  PET_FLOOR_Y,
  PET_GLYPHS,
  PET_LOGICAL_HEIGHT,
  PET_LOGICAL_WIDTH,
  PET_MOOD_PRIORITY,
  PET_STATE_INFO,
} from '@/lib/pets/data';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const STATUS_WORDS =
  /\b(verified|unverified|ai suggestion|user override|scope clash|scope-clash|manual override)\b/i;

describe('locked pet sprites', () => {
  it('exposes the five locked pets in lookup order', () => {
    expect(PETS.map((pet) => pet.id)).toEqual([...PET_IDS]);
    for (const id of PET_IDS) {
      expect(getPetById(id)).toBe(PET_BY_ID[id]);
    }
  });

  it('uses plain UI labels and blurbs without brief status-badge wording', () => {
    for (const pet of PETS) {
      expect(pet.subtitle).not.toMatch(STATUS_WORDS);
      expect(pet.blurb).not.toMatch(STATUS_WORDS);
    }
  });

  it('has strictly 20x20 poses with matching, valid light/dark palettes', () => {
    for (const pet of PETS) {
      const lightKeys = Object.keys(pet.palette.light).sort();
      const darkKeys = Object.keys(pet.palette.dark).sort();
      expect(darkKeys).toEqual(lightKeys);

      for (const hex of [
        ...Object.values(pet.palette.light),
        ...Object.values(pet.palette.dark),
        pet.accentHex.light,
        pet.accentHex.dark,
      ]) {
        expect(hex).toMatch(HEX_COLOR);
      }

      const usedKeys = new Set<string>();
      for (const poseKey of PET_POSE_KEYS) {
        const pose = pet.poses[poseKey];
        expect(pose.rows).toHaveLength(PET_SPRITE_SIZE);
        for (const row of pose.rows) {
          expect(row).toHaveLength(PET_SPRITE_SIZE);
          for (const ch of row) {
            if (ch !== '.') {
              expect(lightKeys).toContain(ch);
              usedKeys.add(ch);
            }
          }
        }
      }

      expect([...usedKeys].sort()).toEqual(lightKeys);
    }
  });

  it('anchors footOffset to the lowest non-transparent body row', () => {
    for (const pet of PETS) {
      for (const poseKey of PET_POSE_KEYS) {
        const pose = pet.poses[poseKey];
        const expectedRow =
          pet.id === 'kuro' && poseKey === 'idle'
            ? 16
            : pet.id === 'kuro' && poseKey === 'glide'
              ? 14
              : pose.rows.reduce(
                  (last, row, idx) => (/[^.]/.test(row) ? idx : last),
                  -1,
                );
        expect(pose.footOffset).toBe(PET_SPRITE_SIZE - 1 - expectedRow);
      }
    }
  });

  it('locks finalized mochi.alt Loaf, pip.glide Landing Flare, and pip.alt Hoot', () => {
    const mochiAlt = PET_BY_ID.mochi.poses.alt;
    expect(mochiAlt.label).toBe('Loaf');
    expect(mochiAlt.footOffset).toBe(2);
    const mochiMPixels: Array<[number, number]> = [];
    for (let r = 0; r < PET_SPRITE_SIZE; r++) {
      for (let c = 0; c < PET_SPRITE_SIZE; c++) {
        if (mochiAlt.rows[r]?.[c] === 'm') mochiMPixels.push([r, c]);
      }
    }
    expect(mochiMPixels).toEqual([
      [14, 3],
      [14, 4],
      [14, 8],
      [14, 9],
    ]);

    const pipIdle = PET_BY_ID.pip.poses.idle;
    const pipGlide = PET_BY_ID.pip.poses.glide;
    expect(pipGlide.label).toBe('Glide');
    expect(pipGlide.footOffset).toBe(2);
    for (let r = 1; r <= 17; r++) {
      expect(pipGlide.rows[r]?.slice(3, 16)).toBe(pipIdle.rows[r]?.slice(3, 16));
    }

    const pipAlt = PET_BY_ID.pip.poses.alt;
    expect(pipAlt.label).toBe('Hoot');
    expect(pipAlt.footOffset).toBe(2);
    expect(pipAlt.rows.join('')).not.toContain('?');
    expect(pipAlt.rows.join('')).toContain('q');
  });

  it('verifies PET_ANCHORS against idle eye pixels and both palettes', () => {
    expect(PET_ANCHORS.pip.rightEyeX).toBe(12);
    expect(PET_ANCHORS.mochi.altBakedGlyph).toBeNull();
    expect(PET_ANCHORS.mochi.sleepUsesAlt).toBe(true);
    expect(PET_ANCHORS.mochi.sleepHeadOffset).toEqual({ headX: 8, headY: 6 });

    for (const pet of PETS) {
      const a = PET_ANCHORS[pet.id];
      const r0 = pet.poses.idle.rows[a.eyeRow]!;
      const r1 = pet.poses.idle.rows[a.eyeRow + 1]!;
      expect(r0.slice(a.leftEyeX, a.leftEyeX + 2)).toBe('ge');
      expect(r0.slice(a.rightEyeX, a.rightEyeX + 2)).toBe('ge');
      expect(r1.slice(a.leftEyeX, a.leftEyeX + 2)).toMatch(/[ef]/);
      expect(r1.slice(a.rightEyeX, a.rightEyeX + 2)).toMatch(/[ef]/);
      expect(pet.palette.light[a.lidKey]).toBeTruthy();
      expect(pet.palette.dark[a.lidKey]).toBeTruthy();
    }
  });

  it('keeps logical canvas padding, mood metadata, badge colors, and true-diagonal glyphs valid', () => {
    expect(PET_DEFAULT_PAD).toEqual({ padTop: 8, padSide: 4, padBottom: 4 });
    expect(PET_LOGICAL_WIDTH).toBe(PET_SPRITE_SIZE + PET_DEFAULT_PAD.padSide * 2);
    expect(PET_LOGICAL_HEIGHT).toBe(
      PET_SPRITE_SIZE + PET_DEFAULT_PAD.padTop + PET_DEFAULT_PAD.padBottom,
    );
    expect(PET_FLOOR_Y).toBe(PET_LOGICAL_HEIGHT - PET_DEFAULT_PAD.padBottom);
    expect(PET_MOOD_PRIORITY).toEqual(['sleep', 'alert', 'curious', 'idle']);
    expect(Object.keys(PET_STATE_INFO).sort()).toEqual([
      'alert',
      'alt',
      'curious',
      'glide',
      'hop',
      'idle',
      'sleep',
    ]);

    for (const theme of ['light', 'dark'] as const) {
      for (const hex of Object.values(PET_BADGE_COLORS[theme])) {
        expect(hex).toMatch(HEX_COLOR);
      }
    }

    expect(PET_GLYPHS.z).toEqual(['####', '..#.', '.#..', '####']);
    expect(PET_GLYPHS.Z).toEqual([
      '#####',
      '...#.',
      '..#..',
      '.#...',
      '#####',
    ]);
  });
});
