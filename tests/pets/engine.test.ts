import { describe, expect, it } from 'vitest';

import {
  applyWallContact,
  clipRectToAncestors,
  computeRotatedTopEdge,
  createPetBody,
  createPetInstance,
  findSurfaceYBelow,
  isPerchElementCandidate,
  parseCssAngleDeg,
  parseMatrixAngleDeg,
  PET_IDS,
  releasePetBody,
  resolveMood,
  resolvePoseAndOverlay,
  samplePerchAt,
  samplePerchForPet,
  shouldPausePetLoop,
  stepPetBody,
  type PetBounds,
  type PetPerch,
} from '@/lib/pets';

const BOUNDS: PetBounds = { left: 0, right: 800, top: 0, bottom: 520 };

function stepUntilLanded(
  body: ReturnType<typeof createPetBody>,
  perches: readonly PetPerch[],
  maxSteps = 400
) {
  let glideSec = 0;
  for (let i = 0; i < maxSteps && !body.grounded; i++) {
    stepPetBody(body, 0.016, BOUNDS, perches);
    if (body.isGliding) glideSec += 0.016;
  }
  return { glideSec };
}

describe('resolveMood', () => {
  it('defaults to idle when no signals are active', () => {
    const res = resolveMood({});
    expect(res.mood).toBe('idle');
    expect(res.matches).toHaveLength(1);
  });

  it('enforces strict priority sleep > alert > curious > idle and orders matches', () => {
    const res = resolveMood({
      tabHidden: true,
      idleSeconds: 65,
      isOverCap: true,
      hasError: true,
      isHoldingClear: true,
      isAnalyzing: true,
      loaderStage: 'extracting',
      isProjectRequest: false,
      isNotFound: true,
      conflictCount: 2,
      unverifiedCount: 1,
    });
    expect(res.mood).toBe('sleep');
    expect(res.matches.map((m) => m.mood)).toEqual([
      'sleep',
      'sleep',
      'alert',
      'alert',
      'alert',
      'curious',
      'curious',
      'curious',
      'curious',
      'curious',
    ]);
  });

  it('maps idle >= 12s to sleep, idle >= 60s reason, analyzing stages to curious, done to idle, and handles invalid numbers', () => {
    expect(resolveMood({ idleSeconds: 12, conflictCount: 1 }).mood).toBe('sleep');
    expect(resolveMood({ idleSeconds: 12 }).reason).toBe('Idle >= 12s (quiet zzz)');
    expect(resolveMood({ idleSeconds: 60 }).reason).toBe('Idle >= 60s (rAF paused)');
    expect(resolveMood({ idleSeconds: -5, conflictCount: Number.NaN, unverifiedCount: Number.NaN }).mood).toBe('idle');
    expect(resolveMood({ isAnalyzing: true, loaderStage: 'extracting' }).mood).toBe('curious');
    expect(resolveMood({ isAnalyzing: true, loaderStage: 'verifying' }).mood).toBe('curious');
    expect(resolveMood({ isAnalyzing: true, loaderStage: 'questions' }).mood).toBe('curious');
    expect(resolveMood({ isAnalyzing: true, loaderStage: 'done' }).mood).toBe('idle');
  });
});

describe('resolvePoseAndOverlay', () => {
  it('keeps curious upright (tiltDeg: 0) and uniform idle + ? for all 5 pets including pip', () => {
    for (const id of PET_IDS) {
      expect(resolvePoseAndOverlay(id, 'curious')).toEqual({
        poseKey: 'idle',
        overlay: 'curious',
        suppressBadge: false,
        tiltDeg: 0,
        shake: false,
        showSweat: false,
      });
    }
  });

  it('uses Mochi clean Loaf alt pose with uniform animated z Z during curated sleep', () => {
    expect(resolvePoseAndOverlay('mochi', 'sleep', { altCompareMode: 'curated' })).toEqual({
      poseKey: 'alt',
      overlay: 'sleep',
      suppressBadge: false,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    });
    expect(resolvePoseAndOverlay('mochi', 'sleep', { altCompareMode: 'overlayOnly' })).toEqual({
      poseKey: 'idle',
      overlay: 'sleep',
      suppressBadge: false,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    });
  });

  it('flashes alt on hop for miso & pebble while preserving active mood overlays', () => {
    for (const id of ['miso', 'pebble'] as const) {
      expect(resolvePoseAndOverlay(id, 'idle', { isHopping: true })).toEqual({
        poseKey: 'alt',
        overlay: null,
        suppressBadge: false,
        tiltDeg: 0,
        shake: false,
        showSweat: false,
      });
      expect(resolvePoseAndOverlay(id, 'sleep', { isHopping: true })).toEqual({
        poseKey: 'alt',
        overlay: 'sleep',
        suppressBadge: false,
        tiltDeg: 0,
        shake: false,
        showSweat: false,
      });
      expect(resolvePoseAndOverlay(id, 'alert', { isHopping: true })).toEqual({
        poseKey: 'alt',
        overlay: 'alert',
        suppressBadge: false,
        tiltDeg: 0,
        shake: false,
        showSweat: false,
      });
      expect(resolvePoseAndOverlay(id, 'curious', { isHopping: true })).toEqual({
        poseKey: 'alt',
        overlay: 'curious',
        suppressBadge: false,
        tiltDeg: 0,
        shake: false,
        showSweat: false,
      });
    }
  });

  it('handles glide/alt precedence, non-hopFlashesAlt pets, and overlayOnly hop mode', () => {
    expect(resolvePoseAndOverlay('mochi', 'alert', { isGliding: true, isAltTrick: true })).toEqual({
      poseKey: 'glide',
      overlay: null,
      suppressBadge: true,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    });
    expect(resolvePoseAndOverlay('pip', 'curious', { isAltTrick: true })).toEqual({
      poseKey: 'alt',
      overlay: null,
      suppressBadge: true,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    });
    for (const id of ['mochi', 'pip', 'kuro'] as const) {
      expect(resolvePoseAndOverlay(id, 'alert', { isHopping: true })).toEqual({
        poseKey: 'idle',
        overlay: 'alert',
        suppressBadge: false,
        tiltDeg: 0,
        shake: true,
        showSweat: true,
      });
    }
    expect(
      resolvePoseAndOverlay('miso', 'idle', { isHopping: true, altCompareMode: 'overlayOnly' })
    ).toEqual({
      poseKey: 'idle',
      overlay: null,
      suppressBadge: false,
      tiltDeg: 0,
      shake: false,
      showSweat: false,
    });
  });
});

describe('shouldPausePetLoop', () => {
  it('pauses when off, hidden, idle >= 60s, or modal is open', () => {
    expect(shouldPausePetLoop({ selection: 'off', tabHidden: false, idleSeconds: 0, modalOpen: false })).toBe(true);
    expect(shouldPausePetLoop({ selection: 'mochi', tabHidden: true, idleSeconds: 0, modalOpen: false })).toBe(true);
    expect(shouldPausePetLoop({ selection: 'mochi', tabHidden: false, idleSeconds: 60, modalOpen: false })).toBe(true);
    expect(shouldPausePetLoop({ selection: 'mochi', tabHidden: false, idleSeconds: 0, modalOpen: true })).toBe(true);
    expect(shouldPausePetLoop({ selection: 'mochi', tabHidden: false, idleSeconds: 59, modalOpen: false })).toBe(false);
  });
});

describe('applyWallContact', () => {
  it('clamps gentle & moderate contact with zero rebound and caps hard throws at 110 px/s', () => {
    const gentle = createPetBody({ x: 18, y: 200, vx: -120 });
    applyWallContact(gentle, 20, 780, true);
    expect(gentle.x).toBe(20);
    expect(gentle.vx).toBe(0);

    const moderate = createPetBody({ x: 785, y: 200, vx: 215 });
    applyWallContact(moderate, 20, 780, false);
    expect(moderate.x).toBe(780);
    expect(moderate.vx).toBe(0);

    const mid = createPetBody({ x: 785, y: 200, vx: 300 });
    applyWallContact(mid, 20, 780, true);
    expect(mid.x).toBe(780);
    expect(mid.vx).toBeCloseTo(-66, 3);

    const hardR = createPetBody({ x: 790, y: 200, vx: 1200 });
    applyWallContact(hardR, 20, 780, true);
    expect(hardR.x).toBe(780);
    expect(hardR.vx).toBe(-110);

    const hardL = createPetBody({ x: 10, y: 200, vx: -1200 });
    applyWallContact(hardL, 20, 780, true);
    expect(hardL.x).toBe(20);
    expect(hardL.vx).toBe(110);

    const narrow = createPetBody({ x: 5, y: 200, vx: 400 });
    applyWallContact(narrow, 20, 10, false);
    expect(narrow.x).toBe(15);
    expect(narrow.vx).toBe(0);

    // Squash applies only on hard airborne wall contact
    const airborneBounce = createPetBody({ x: 790, y: 200, vx: 500 });
    applyWallContact(airborneBounce, 20, 780, true);
    expect(airborneBounce.squashX).toBe(0.94);
    expect(airborneBounce.squashY).toBe(1.05);

    const groundedBounce = createPetBody({ x: 790, y: 200, vx: 500 });
    applyWallContact(groundedBounce, 20, 780, false);
    expect(groundedBounce.squashX).toBe(1);
    expect(groundedBounce.squashY).toBe(1);
  });
});

describe('physics & peakY glide promotion', () => {
  it('creates instances with default 40x64 body dimensions', () => {
    const inst = createPetInstance('pip', { x: 120, y: 300 });
    expect(inst.id).toBe('pip');
    expect(inst.body.width).toBe(40);
    expect(inst.body.height).toBe(64);
  });

  it('handles short, medium, and high drop tiers reliably', () => {
    const shortB = createPetBody({ x: 300, y: 470 });
    releasePetBody(shortB, 50);
    const rShort = stepUntilLanded(shortB, []);
    expect(shortB.tier).toBe('short');
    expect(rShort.glideSec).toBe(0);

    const medB = createPetBody({ x: 300, y: 410 });
    releasePetBody(medB, 110);
    const rMed = stepUntilLanded(medB, []);
    expect(medB.tier).toBe('medium');
    expect(rMed.glideSec).toBeGreaterThanOrEqual(0.5);

    const highB = createPetBody({ x: 300, y: 260 });
    releasePetBody(highB, 260);
    const rHigh = stepUntilLanded(highB, []);
    expect(highB.tier).toBe('high');
    expect(rHigh.glideSec).toBeGreaterThanOrEqual(1.8);
  });

  it('auto-promotes upward tosses, perch walk-offs, and missed narrow perches via peakY', () => {
    const toss = createPetBody({ x: 300, y: 520, vy: -750 });
    releasePetBody(toss, 0);
    const rToss = stepUntilLanded(toss, []);
    expect(toss.tier).toBe('medium');
    expect(rToss.glideSec).toBeGreaterThanOrEqual(0.5);

    const highPerch: PetPerch = { id: '0', x1: 100, y1: 100, x2: 200, y2: 100 };
    const walkOff = createPetBody({ x: 185, y: 100, vx: 220, grounded: true, perchId: '0' });
    // Stay grounded while both feet (x-8, x+8) remain inside perch '0' (checks non-nullish perchId)
    stepPetBody(walkOff, 0.016, BOUNDS, [highPerch]);
    expect(walkOff.grounded).toBe(true);
    expect(walkOff.perchId).toBe('0');
    // Push past right foot edge
    walkOff.x = 198;
    stepPetBody(walkOff, 0.016, BOUNDS, [highPerch]);
    expect(walkOff.grounded).toBe(false);
    const rWalk = stepUntilLanded(walkOff, [highPerch]);
    expect(walkOff.tier).toBe('high');
    expect(rWalk.glideSec).toBeGreaterThanOrEqual(2.0);

    const narrow: PetPerch = { id: 'pill', x1: 200, y1: 260, x2: 260, y2: 260 };
    const miss = createPetBody({ x: 255, y: 200, vx: 160 });
    releasePetBody(miss, 60);
    const rMiss = stepUntilLanded(miss, [narrow]);
    expect(miss.tier).toBe('high');
    expect(rMiss.glideSec).toBeGreaterThanOrEqual(1.8);
  });

  it('handles dt <= 0 / NaN, ceiling bounce, and removed perch while grounded', () => {
    const idle = createPetBody({ x: 200, y: 300, vx: 100, vy: 50 });
    stepPetBody(idle, 0, BOUNDS, []);
    stepPetBody(idle, -0.02, BOUNDS, []);
    stepPetBody(idle, Number.NaN, BOUNDS, []);
    expect(idle.x).toBe(200);
    expect(idle.y).toBe(300);

    const ceil = createPetBody({ x: 200, y: 66, vy: -400 });
    stepPetBody(ceil, 0.016, BOUNDS, []);
    expect(ceil.y).toBe(BOUNDS.top + ceil.height);
    expect(ceil.vy).toBeGreaterThan(0);

    const orphaned = createPetBody({ x: 200, y: 200, grounded: true, perchId: 'missing' });
    stepPetBody(orphaned, 0.016, BOUNDS, []);
    expect(orphaned.grounded).toBe(false);
    expect(orphaned.perchId).toBeNull();
  });
});

describe('surfaces & geometry helpers', () => {
  it('samples flat tops, circular corner arcs, steep noses, and two-foot support', () => {
    const pill: PetPerch = { id: 'open-ws', x1: 100, y1: 200, x2: 236, y2: 200, tiltDeg: 0, radius: 19 };
    expect(samplePerchAt(pill, 168)).toEqual({ y: 200, supported: true, onCurve: false });
    const sh = samplePerchAt(pill, 113);
    expect(sh.supported).toBe(true);
    expect(sh.onCurve).toBe(true);
    expect(sh.y).toBeCloseTo(200 + 19 - Math.sqrt(361 - 36), 3);
    expect(samplePerchAt(pill, 232).supported).toBe(false);

    // Two-foot rule
    expect(samplePerchForPet(pill, 168, 8)).toEqual({ y: 200, supported: true, onCurve: false });
    expect(samplePerchForPet(pill, 114, 8).supported).toBe(false);
    const s20 = samplePerchForPet(pill, 120, 8);
    expect(s20.supported).toBe(true);
    expect(s20.onCurve).toBe(true);
    expect(s20.y).toBeCloseTo(201.336, 2);

    // Tilted card averages left and right feet
    const card = computeRotatedTopEdge({ cx: 300, cy: 300, width: 320, height: 120, angleDeg: -1.4, radius: 16 });
    const sc = samplePerchForPet({ id: 'card', ...card }, 300, 8);
    expect(sc.supported).toBe(true);
    expect(sc.y).toBeCloseTo(
      (samplePerchAt({ id: 'card', ...card }, 292).y + samplePerchAt({ id: 'card', ...card }, 308).y) / 2,
      5
    );

    // findSurfaceYBelow ignores unsupported rounded nose
    expect(findSurfaceYBelow(114, 100, [pill], 520, 8)).toBe(520);
    expect(findSurfaceYBelow(168, 100, [pill], 520, 8)).toBe(200);

    // Null / zero-width / out-of-bounds / zero-radius / radius clamping
    expect(samplePerchAt(null, 50)).toEqual({ y: 0, supported: false, onCurve: false });
    expect(samplePerchAt(undefined, 50)).toEqual({ y: 0, supported: false, onCurve: false });
    const zeroW: PetPerch = { id: 'z', x1: 100, y1: 50, x2: 100, y2: 50 };
    expect(samplePerchAt(zeroW, 100)).toEqual({ y: 50, supported: false, onCurve: false });
    expect(samplePerchAt(pill, 90)).toEqual({ y: 200, supported: false, onCurve: false });
    expect(samplePerchAt(pill, 250)).toEqual({ y: 200, supported: false, onCurve: false });

    const flat: PetPerch = { id: 'flat', x1: 10, y1: 40, x2: 50, y2: 40, radius: 0 };
    expect(samplePerchAt(flat, 10)).toEqual({ y: 40, supported: true, onCurve: false });
    expect(samplePerchAt(flat, 50)).toEqual({ y: 40, supported: true, onCurve: false });

    const tinyR: PetPerch = { id: 'tinyR', x1: 0, y1: 100, x2: 40, y2: 100, radius: 999 };
    // Clamped r = (40 - 12) / 2 = 14 -> flat span is [14, 26]
    expect(samplePerchAt(tinyR, 14)).toEqual({ y: 100, supported: true, onCurve: false });
    expect(samplePerchAt(tinyR, 26)).toEqual({ y: 100, supported: true, onCurve: false });
    expect(samplePerchAt(tinyR, 1)).toEqual({ y: 100, supported: false, onCurve: false });
  });

  it('parses CSS rotate & transform matrices, clips rects, and filters perch candidates', () => {
    expect(parseMatrixAngleDeg('none')).toBe(0);
    expect(parseMatrixAngleDeg('')).toBe(0);
    expect(parseMatrixAngleDeg('rotate(45deg)')).toBe(0);
    expect(parseMatrixAngleDeg('matrix(bad, values)')).toBe(0);
    const rad = (-1.4 * Math.PI) / 180;
    expect(parseMatrixAngleDeg(`matrix(${Math.cos(rad)}, ${Math.sin(rad)}, ${-Math.sin(rad)}, ${Math.cos(rad)}, 0, 0)`)).toBeCloseTo(-1.4, 3);
    expect(parseMatrixAngleDeg(`matrix3d(${Math.cos(rad)}, ${Math.sin(rad)}, 0, 0, ${-Math.sin(rad)}, ${Math.cos(rad)}, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)`)).toBeCloseTo(-1.4, 3);
    expect(parseCssAngleDeg('-1.4deg', 'none')).toBeCloseTo(-1.4, 3);
    expect(parseCssAngleDeg('0.02rad', 'none')).toBeCloseTo((0.02 * 180) / Math.PI, 3);
    expect(parseCssAngleDeg('0.25turn', 'none')).toBeCloseTo(90, 3);
    expect(parseCssAngleDeg('100grad', 'none')).toBeCloseTo(90, 3);
    expect(parseCssAngleDeg('1e1deg', 'none')).toBeCloseTo(10, 3);
    expect(parseCssAngleDeg('invalid', `matrix(${Math.cos(rad)}, ${Math.sin(rad)}, ${-Math.sin(rad)}, ${Math.cos(rad)}, 0, 0)`)).toBeCloseTo(-1.4, 3);
    expect(parseCssAngleDeg('none', `matrix(${Math.cos(rad)}, ${Math.sin(rad)}, ${-Math.sin(rad)}, ${Math.cos(rad)}, 0, 0)`)).toBeCloseTo(-1.4, 3);

    expect(
      clipRectToAncestors({ left: 10, top: 20, right: 200, bottom: 80 }, [])
    ).toEqual({ left: 10, top: 20, right: 200, bottom: 80 });
    expect(
      clipRectToAncestors(
        { left: 10, top: 20, right: 200, bottom: 80 },
        [{ left: 50, top: 30, right: 150, bottom: 70 }]
      )
    ).toEqual({ left: 50, top: 30, right: 150, bottom: 70 });
    expect(
      clipRectToAncestors(
        { left: 10, top: 20, right: 55, bottom: 80 },
        [{ left: 50, top: 0, right: 150, bottom: 100 }]
      )
    ).toBeNull();
    expect(
      clipRectToAncestors(
        { left: 10, top: 20, right: 200, bottom: 20.5 },
        []
      )
    ).toBeNull();

    expect(
      isPerchElementCandidate({
        disabled: false,
        ariaHidden: false,
        inert: false,
        exiting: false,
        visible: true,
        insideOpenTopLayer: false,
      })
    ).toBe(true);
    expect(
      isPerchElementCandidate({
        disabled: false,
        ariaHidden: false,
        inert: false,
        exiting: false,
        visible: true,
        insideOpenTopLayer: true,
      })
    ).toBe(false);
  });
});
