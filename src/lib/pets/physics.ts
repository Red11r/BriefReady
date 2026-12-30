/**
 * Pure deterministic physics simulation for BriefReady interactive pets.
 * Zero React or DOM dependencies.
 */
import { PET_BODY_HEIGHT, PET_BODY_WIDTH, PET_HALF_FOOT } from '@/lib/pets/data';
import { findSurfaceYBelow, samplePerchForPet } from '@/lib/pets/surfaces';
import type {
  PetBody,
  PetBounds,
  PetDropTier,
  PetId,
  PetInstance,
  PetPerch,
} from '@/lib/pets/types';

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Creates a lightweight physics body for dragging, throwing, gliding, and perching.
 * Convention: `x` is horizontal center, `y` is feet/floor contact point.
 * `width` (40) matches the visible 20x20 sprite at 2x without empty canvas padSide.
 */
export function createPetBody(init: Partial<PetBody> = {}): PetBody {
  const x = init.x != null ? Number(init.x) : 200;
  const y = init.y != null ? Number(init.y) : 200;
  return {
    x,
    y,
    vx: init.vx != null ? Number(init.vx) : 0,
    vy: init.vy != null ? Number(init.vy) : 0,
    width: init.width != null ? Number(init.width) : PET_BODY_WIDTH,
    height: init.height != null ? Number(init.height) : PET_BODY_HEIGHT,
    grounded: init.grounded ?? false,
    perchId: init.perchId ?? null,
    tier: init.tier ?? 'short',
    fallTime: init.fallTime ?? 0,
    peakY: init.peakY ?? y,
    dropHeightPx: init.dropHeightPx ?? 0,
    isGliding: init.isGliding ?? false,
    showApexAlert: init.showApexAlert ?? false,
    apexTimer: init.apexTimer ?? 0,
    squashX: init.squashX ?? 1,
    squashY: init.squashY ?? 1,
    tiltDeg: init.tiltDeg ?? 0,
    facing: init.facing ?? 1,
  };
}

/**
 * Creates a PetInstance (array-ready for future Squad mode).
 */
export function createPetInstance(
  id: PetId,
  init: Partial<PetBody> = {}
): PetInstance {
  return {
    id,
    body: createPetBody(init),
  };
}

/**
 * Classifies a drop release by height:
 * - `'short'` (< 90px): normal fast drop
 * - `'medium'` (90..220px): brief tumble -> glide
 * - `'high'` (> 220px): apex `!` -> full glide
 * Upward tosses and perch walk-offs also auto-promote in `stepPetBody` via `peakY`.
 */
export function releasePetBody(body: PetBody, dropHeightPx: number): PetBody {
  const h = Math.max(0, Number.isFinite(dropHeightPx) ? dropHeightPx : 0);
  let tier: PetDropTier = 'short';
  if (h > 220) {
    tier = 'high';
  } else if (h >= 90) {
    tier = 'medium';
  }

  body.dropHeightPx = h;
  body.peakY = body.y;
  body.tier = tier;
  body.grounded = false;
  body.perchId = null;
  body.isGliding = false;
  body.showApexAlert = tier === 'high';
  body.apexTimer = tier === 'high' ? 0.22 : 0;
  body.fallTime = 0;

  return body;
}

/**
 * Grounded & airborne horizontal wall containment:
 * - Slow/moderate contact (`|vx| < 220`): clamp flush with zero rebound (`vx = 0`)
 * - Hard throw (`|vx| >= 220`): heavily damped reflection (0.22, capped at 110 px/s)
 * - Degenerate narrow stage (`minX > maxX`): clamp to midpoint with `vx = 0`
 */
export function applyWallContact(
  body: PetBody,
  minX: number,
  maxX: number,
  isAirborne: boolean
): void {
  const WALL_BOUNCE_THRESHOLD = 220;
  const WALL_RESTITUTION = 0.22;
  const WALL_MAX_REBOUND = 110;

  if (minX > maxX) {
    body.x = (minX + maxX) / 2;
    body.vx = 0;
    return;
  }

  if (body.x < minX) {
    body.x = minX;
    if (body.vx < 0) {
      const speedL = Math.abs(body.vx);
      if (speedL >= WALL_BOUNCE_THRESHOLD) {
        body.vx = Math.min(speedL * WALL_RESTITUTION, WALL_MAX_REBOUND);
        if (isAirborne) {
          body.squashX = 0.94;
          body.squashY = 1.05;
        }
      } else {
        body.vx = 0;
      }
    }
  } else if (body.x > maxX) {
    body.x = maxX;
    if (body.vx > 0) {
      const speedR = Math.abs(body.vx);
      if (speedR >= WALL_BOUNCE_THRESHOLD) {
        body.vx = -Math.min(speedR * WALL_RESTITUTION, WALL_MAX_REBOUND);
        if (isAirborne) {
          body.squashX = 0.94;
          body.squashY = 1.05;
        }
      } else {
        body.vx = 0;
      }
    }
  }
}

/**
 * Advances physics by `dtSec` (clamped to `[0, 0.05]`).
 * Handles gravity, glide terminal velocities, horizontal drag, damped wall
 * containment, `peakY`-based auto-glide promotion, landing squash, and
 * two-foot rounded one-way perch collisions.
 */
export function stepPetBody(
  body: PetBody,
  dtSec: number,
  bounds: PetBounds,
  perches: readonly PetPerch[]
): PetBody {
  const dt = clamp(Number(dtSec) || 0, 0, 0.05);
  if (dt === 0) return body;

  const left = Number(bounds.left) || 0;
  const right = Number(bounds.right);
  const top = Number(bounds.top) || 0;
  const bottom = Number(bounds.bottom);
  const halfW = (body.width != null ? Number(body.width) : PET_BODY_WIDTH) / 2;
  const bodyH = Number(body.height) || PET_BODY_HEIGHT;
  const minX = left + halfW;
  const maxX = right - halfW;

  const GRAVITY = 1350;
  const GLIDE_GRAVITY = 240;
  const MAX_FALL_VY = 760;
  const GLIDE_TERM_MED = 118;
  const GLIDE_TERM_HIGH = 86;

  // Gently recover squash/stretch back to 1
  const recover = 1 - Math.exp(-14 * dt);
  body.squashX = lerp(body.squashX, 1, recover);
  body.squashY = lerp(body.squashY, 1, recover);

  if (body.grounded) {
    const friction = Math.pow(0.76, dt * 60);
    body.vx *= friction;
    if (Math.abs(body.vx) < 2) body.vx = 0;
    body.x += body.vx * dt;

    if (Math.abs(body.vx) > 4) {
      body.facing = body.vx >= 0 ? 1 : -1;
    }

    applyWallContact(body, minX, maxX, false);

    if (body.perchId != null) {
      let found: PetPerch | null = null;
      for (let i = 0; i < perches.length; i++) {
        const p = perches[i];
        if (p && p.id === body.perchId) {
          found = p;
          break;
        }
      }
      if (found) {
        const gSample = samplePerchForPet(found, body.x, PET_HALF_FOOT);
        if (gSample.supported) {
          body.y = gSample.y;
          body.tiltDeg = Number(found.tiltDeg) || 0;
          return body;
        }
      }
      // Walked/slid off the perch (or perch removed) — auto-promote drop tier via peakY
      body.grounded = false;
      body.perchId = null;
      body.isGliding = false;
      body.showApexAlert = false;
      body.apexTimer = 0;
      body.tier = 'short';
      body.fallTime = 0;
      body.peakY = body.y;
      body.dropHeightPx = 0;
      body.tiltDeg = 0;
    } else {
      body.y = bottom;
      body.tiltDeg = lerp(body.tiltDeg, 0, recover);
      return body;
    }
  }

  // Airborne simulation — track highest point reached (upward tosses & perch exits)
  if (!Number.isFinite(body.peakY) || body.y < body.peakY) {
    body.peakY = body.y;
  }

  if (body.vy >= 0) {
    const surfaceBelowY = findSurfaceYBelow(body.x, body.y, perches, bottom, PET_HALF_FOOT);
    const dropFromPeak = Math.max(0, surfaceBelowY - body.peakY);
    if (dropFromPeak > body.dropHeightPx) {
      body.dropHeightPx = Math.round(dropFromPeak);
    }
    if (dropFromPeak > 220 && body.tier !== 'high') {
      body.tier = 'high';
      if (!body.isGliding) {
        body.showApexAlert = true;
        body.apexTimer = 0.22;
        body.fallTime = Math.min(body.fallTime, 0.04);
      }
    } else if (dropFromPeak >= 90 && body.tier === 'short') {
      body.tier = 'medium';
      body.fallTime = Math.min(body.fallTime, 0.02);
    }
    body.fallTime += dt;
  } else {
    body.fallTime = 0;
    body.isGliding = false;
    body.showApexAlert = false;
    body.apexTimer = 0;
  }

  if (body.tier === 'high') {
    if (body.vy >= 0 && body.fallTime < 0.22) {
      body.showApexAlert = true;
      body.apexTimer = Math.max(0, 0.22 - body.fallTime);
    } else {
      body.showApexAlert = false;
      body.apexTimer = 0;
    }
    if (body.vy > 20 && body.fallTime >= 0.1) {
      body.isGliding = true;
    }
  } else if (body.tier === 'medium') {
    body.showApexAlert = false;
    body.apexTimer = 0;
    if (body.vy > 20 && body.fallTime >= 0.06) {
      body.isGliding = true;
    }
  } else {
    body.showApexAlert = false;
    body.apexTimer = 0;
    body.isGliding = false;
  }

  if (body.isGliding) {
    const term = body.tier === 'high' ? GLIDE_TERM_HIGH : GLIDE_TERM_MED;
    body.vy += GLIDE_GRAVITY * dt;
    if (body.vy > term) {
      body.vy = lerp(body.vy, term, 1 - Math.exp(-8 * dt));
    }
    // Gentle lateral flutter while gliding
    body.vx += Math.sin(body.fallTime * 5.2) * 42 * dt;
  } else {
    body.vy = Math.min(body.vy + GRAVITY * dt, MAX_FALL_VY);
  }

  const airDrag = Math.pow(body.isGliding ? 0.96 : 0.992, dt * 60);
  body.vx *= airDrag;
  if (Math.abs(body.vx) > 4) {
    body.facing = body.vx >= 0 ? 1 : -1;
  }

  const prevY = body.y;
  body.x += body.vx * dt;
  body.y += body.vy * dt;

  // Velocity tilt in air
  const targetAirTilt = clamp(body.vx * 0.018, -12, 12);
  body.tiltDeg = lerp(body.tiltDeg, targetAirTilt, 1 - Math.exp(-10 * dt));

  applyWallContact(body, minX, maxX, true);

  // Ceiling
  if (body.y - bodyH < top) {
    body.y = top + bodyH;
    if (body.vy < 0) body.vy = -body.vy * 0.3;
  }

  // One-way perch landing (two-foot rounded support)
  if (body.vy >= 0 && perches.length > 0) {
    for (let p = 0; p < perches.length; p++) {
      const perch = perches[p];
      const pSample = samplePerchForPet(perch, body.x, PET_HALF_FOOT);
      if (!pSample.supported) continue;
      const edgeY = pSample.y;
      if (prevY <= edgeY + 8 && body.y >= edgeY) {
        const impactP = clamp(body.vy / 650, 0, 1);
        body.y = edgeY;
        body.vy = 0;
        body.grounded = true;
        body.isGliding = false;
        body.showApexAlert = false;
        body.apexTimer = 0;
        body.perchId = perch!.id;
        body.tiltDeg = Number(perch!.tiltDeg) || 0;
        body.squashX = 1 + 0.16 * impactP;
        body.squashY = 1 - 0.14 * impactP;
        return body;
      }
    }
  }

  // Floor landing
  if (body.y >= bottom) {
    const impactF = clamp(body.vy / 650, 0, 1);
    body.y = bottom;
    body.vy = 0;
    body.grounded = true;
    body.isGliding = false;
    body.showApexAlert = false;
    body.apexTimer = 0;
    body.perchId = null;
    body.tiltDeg = 0;
    body.squashX = 1 + 0.18 * impactF;
    body.squashY = 1 - 0.16 * impactF;
  }

  return body;
}
