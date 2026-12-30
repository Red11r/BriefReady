/**
 * Pure DOM-free perch geometry, rounded-corner arc sampling, clipping, and
 * candidate filtering helpers for BriefReady interactive pets.
 */
import { PET_HALF_FOOT } from '@/lib/pets/data';
import type { PetPerch, PetPerchSample, PetRect } from '@/lib/pets/types';

export interface RotatedTopEdgeInput {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly angleDeg: number;
  readonly radius?: number;
}

export interface PerchCandidateFlags {
  readonly disabled: boolean;
  readonly ariaHidden: boolean;
  readonly inert: boolean;
  readonly exiting: boolean;
  readonly visible: boolean;
  readonly insideOpenTopLayer: boolean;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes the world-space top edge of a CSS-rotated rectangle centered at
 * (cx, cy). Matches CSS clockwise positive angleDeg and returns endpoints
 * ordered left-to-right (x1 <= x2).
 */
export function computeRotatedTopEdge(rect: RotatedTopEdgeInput): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tiltDeg: number;
  radius: number;
} {
  const cx = Number(rect.cx) || 0;
  const cy = Number(rect.cy) || 0;
  const hw = (Number(rect.width) || 0) / 2;
  const hh = (Number(rect.height) || 0) / 2;
  const angleDeg = Number(rect.angleDeg) || 0;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const x1 = cx + (-hw * cos - -hh * sin);
  const y1 = cy + (-hw * sin + -hh * cos);
  const x2 = cx + (hw * cos - -hh * sin);
  const y2 = cy + (hw * sin + -hh * cos);
  const radius = rect.radius != null ? Math.max(0, Number(rect.radius) || 0) : 0;

  if (x1 > x2) {
    return { x1: x2, y1: y2, x2: x1, y2: y1, tiltDeg: angleDeg, radius };
  }
  return { x1, y1, x2, y2, tiltDeg: angleDeg, radius };
}

/**
 * Samples a perch top edge at world X, accounting for rounded corner radius.
 * - Flat span [x1 + r, x2 - r]: supported at linear baseY
 * - Gentle shoulder (0 < d <= 0.45 * r): supported on true circular arc
 * - Steep corner (d > 0.45 * r) or outside [x1, x2]: unsupported
 */
export function samplePerchAt(perch: PetPerch | null | undefined, x: number): PetPerchSample {
  if (!perch || !(perch.x2 > perch.x1)) {
    return { y: perch ? Number(perch.y1) || 0 : 0, supported: false, onCurve: false };
  }
  const x1 = Number(perch.x1);
  const x2 = Number(perch.x2);
  const y1 = Number(perch.y1);
  const y2 = Number(perch.y2);

  if (x < x1 || x > x2) {
    return { y: x < x1 ? y1 : y2, supported: false, onCurve: false };
  }

  const len = x2 - x1;
  const t = (x - x1) / len;
  const baseY = lerp(y1, y2, t);
  const rawR = Math.max(0, Number(perch.radius) || 0);
  const r = Math.min(rawR, Math.max(0, (len - 12) / 2));

  if (r <= 0) {
    return { y: baseY, supported: true, onCurve: false };
  }

  const flatLeft = x1 + r;
  const flatRight = x2 - r;
  if (x >= flatLeft && x <= flatRight) {
    return { y: baseY, supported: true, onCurve: false };
  }

  const d = x < flatLeft ? flatLeft - x : x - flatRight;
  if (d <= r * 0.45) {
    const dropY = r - Math.sqrt(Math.max(0, r * r - d * d));
    return { y: baseY + dropY, supported: true, onCurve: true };
  }

  return { y: baseY, supported: false, onCurve: false };
}

/**
 * Requires BOTH left and right feet (x - halfFoot, x + halfFoot) to rest on
 * supported perch pixels; otherwise returns supported: false so the pet falls
 * cleanly instead of balancing on a single edge pixel.
 */
export function samplePerchForPet(
  perch: PetPerch | null | undefined,
  x: number,
  halfFoot: number = PET_HALF_FOOT
): PetPerchSample {
  const hf = Math.max(0, Number(halfFoot) || 0);
  const left = samplePerchAt(perch, x - hf);
  const right = samplePerchAt(perch, x + hf);

  if (!left.supported || !right.supported) {
    const center = samplePerchAt(perch, x);
    return { y: center.y, supported: false, onCurve: false };
  }

  const tilt = Math.abs(perch && Number(perch.tiltDeg) || 0);
  const y = tilt < 0.05 ? Math.max(left.y, right.y) : (left.y + right.y) / 2;
  return { y, supported: true, onCurve: left.onCurve || right.onCurve };
}

/**
 * Finds the highest supported surface at or below (x, y), falling back to floorY.
 */
export function findSurfaceYBelow(
  x: number,
  y: number,
  perches: readonly PetPerch[],
  floorY: number,
  halfFoot: number = PET_HALF_FOOT
): number {
  let bestY = floorY;
  for (let i = 0; i < perches.length; i++) {
    const p = perches[i];
    const sample = samplePerchForPet(p, x, halfFoot);
    if (sample.supported && sample.y >= y - 4 && sample.y < bestY) {
      bestY = sample.y;
    }
  }
  return bestY;
}

/**
 * Intersects a candidate rect against all ancestor overflow clip rects.
 * Returns null if fully clipped or narrower than 12px / shorter than 1px.
 */
export function clipRectToAncestors(
  rect: PetRect,
  clips: readonly PetRect[]
): PetRect | null {
  let left = rect.left;
  let top = rect.top;
  let right = rect.right;
  let bottom = rect.bottom;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]!;
    if (clip.left > left) left = clip.left;
    if (clip.top > top) top = clip.top;
    if (clip.right < right) right = clip.right;
    if (clip.bottom < bottom) bottom = clip.bottom;
    if (right - left < 12 || bottom - top < 1) {
      return null;
    }
  }

  if (right - left < 12 || bottom - top < 1) {
    return null;
  }

  return { left, top, right, bottom };
}

/**
 * Pure predicate deciding whether a DOM element may serve as a perch.
 */
export function isPerchElementCandidate(flags: PerchCandidateFlags): boolean {
  return (
    !flags.disabled &&
    !flags.ariaHidden &&
    !flags.inert &&
    !flags.exiting &&
    flags.visible &&
    !flags.insideOpenTopLayer
  );
}

/**
 * Parses a CSS 2D `matrix(a, b, c, d, tx, ty)` or 3D `matrix3d(...)` transform
 * string into its Z-rotation angle in degrees. Returns 0 for `'none'` or empty.
 */
export function parseMatrixAngleDeg(transform: string): number {
  if (!transform || transform === 'none') return 0;

  const m2d = transform.match(/^matrix\(\s*([^)]+)\)/i);
  if (m2d && m2d[1]) {
    const parts = m2d[1].split(',').map((v) => Number(v.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return (Math.atan2(parts[1]!, parts[0]!) * 180) / Math.PI;
    }
    return 0;
  }

  const m3d = transform.match(/^matrix3d\(\s*([^)]+)\)/i);
  if (m3d && m3d[1]) {
    const parts = m3d[1].split(',').map((v) => Number(v.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return (Math.atan2(parts[1]!, parts[0]!) * 180) / Math.PI;
    }
  }

  return 0;
}

/**
 * Parses Tailwind v4's standalone CSS `rotate` property (e.g. `-1.4deg`,
 * `0.02rad`, `0.25turn`, `10grad`) and falls back to `parseMatrixAngleDeg`
 * when `rotate` is `'none'` or empty.
 */
export function parseCssAngleDeg(rotate: string, transform: string): number {
  if (rotate && rotate !== 'none') {
    const match = rotate.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i);
    if (match && match[1]) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) {
        const unit = (match[2] ?? 'deg').toLowerCase();
        if (unit === 'rad') return (value * 180) / Math.PI;
        if (unit === 'turn') return value * 360;
        if (unit === 'grad') return value * 0.9;
        return value;
      }
    }
  }
  return parseMatrixAngleDeg(transform);
}
