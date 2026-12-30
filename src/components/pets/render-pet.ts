'use client';

import {
  PET_ANCHORS,
  PET_BADGE_COLORS,
  PET_DEFAULT_PAD,
  PET_GLYPHS,
  PET_LOGICAL_HEIGHT,
  PET_LOGICAL_WIDTH,
  PET_SPRITE_SIZE,
  type PetDefinition,
  type PetOverlayKind,
  type PetPoseKey,
  type PetTheme,
} from '@/lib/pets';

export interface PetRenderState {
  readonly poseKey: PetPoseKey;
  readonly overlay?: PetOverlayKind | null;
  readonly suppressBadge?: boolean;
  readonly tiltDeg?: number;
  readonly shake?: boolean;
  readonly showSweat?: boolean;
  readonly hopProgress?: number;
  readonly squashX?: number;
  readonly squashY?: number;
  readonly timeSec?: number;
  readonly reducedMotion?: boolean;
  readonly scale?: number;
  readonly theme: PetTheme;
  readonly showFloorGuide?: boolean;
}

let offscreenCanvas: HTMLCanvasElement | null = null;

function getOffscreenCanvas(targetW: number, targetH: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!offscreenCanvas) {
    offscreenCanvas = document.createElement('canvas');
  }
  if (offscreenCanvas.width !== targetW) offscreenCanvas.width = targetW;
  if (offscreenCanvas.height !== targetH) offscreenCanvas.height = targetH;
  return offscreenCanvas;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function sleepBreathAlpha(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  if (p < 0.22) {
    const ti = p / 0.22;
    return ti * ti * (3 - 2 * ti);
  }
  if (p < 0.58) return 1;
  const to = (p - 0.58) / 0.42;
  return 1 - to * to * (3 - 2 * to);
}

function getGlyphSize(glyph: readonly string[]): { w: number; h: number } {
  if (!glyph.length) return { w: 0, h: 0 };
  let w = 0;
  for (let r = 0; r < glyph.length; r++) {
    if (glyph[r]!.length > w) w = glyph[r]!.length;
  }
  return { w, h: glyph.length };
}

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: readonly string[],
  x: number,
  y: number,
  fillHex: string,
  shadowHex: string | null,
  logicalW: number,
  logicalH: number,
  minY = 0,
): void {
  if (!glyph.length) return;
  const size = getGlyphSize(glyph);
  const gx = Math.round(clamp(x, 0, Math.max(0, logicalW - size.w)));
  const gy = Math.round(clamp(y, minY, Math.max(minY, logicalH - size.h)));

  if (shadowHex) {
    ctx.fillStyle = shadowHex;
    for (let sr = 0; sr < glyph.length; sr++) {
      const srow = glyph[sr]!;
      for (let sc = 0; sc < srow.length; sc++) {
        if (srow[sc] && srow[sc] !== '.') {
          ctx.fillRect(gx + sc, gy + sr + 1, 1, 1);
        }
      }
    }
  }

  ctx.fillStyle = fillHex;
  for (let r = 0; r < glyph.length; r++) {
    const row = glyph[r]!;
    for (let c = 0; c < row.length; c++) {
      if (row[c] && row[c] !== '.') {
        ctx.fillRect(gx + c, gy + r, 1, 1);
      }
    }
  }
}

/**
 * Renders a crisp pixel-art pet and composable overlays onto a <canvas>.
 * Logical canvas is 28x32 (`padTop: 8, padSide: 4, padBottom: 4`), with every
 * pet's body bottom (`row 19 - footOffset`) anchored flush at `floorY = 28`.
 */
export function renderPetCanvas(
  canvas: HTMLCanvasElement,
  pet: PetDefinition,
  state: PetRenderState,
): void {
  const theme: PetTheme = state.theme === 'dark' ? 'dark' : 'light';
  const scale = state.scale && state.scale > 0 ? state.scale : 2;
  const poseKey: PetPoseKey = pet.poses[state.poseKey] ? state.poseKey : 'idle';
  const pose = pet.poses[poseKey];
  const palette = pet.palette[theme];
  const anchor = PET_ANCHORS[pet.id];
  const badgeColors = PET_BADGE_COLORS[theme];

  const logicalW = PET_LOGICAL_WIDTH;
  const logicalH = PET_LOGICAL_HEIGHT;
  const targetW = Math.round(logicalW * scale);
  const targetH = Math.round(logicalH * scale);

  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, targetW, targetH);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = false;

  const floorY = logicalH - PET_DEFAULT_PAD.padBottom;
  const originX = PET_DEFAULT_PAD.padSide;
  const originY = floorY - (PET_SPRITE_SIZE - pose.footOffset);

  const reducedMotion = Boolean(state.reducedMotion);
  const timeSec = Number(state.timeSec) || 0;
  const overlay = state.overlay ?? null;
  const suppressBadge = Boolean(state.suppressBadge);
  const tiltDeg = Number(state.tiltDeg) || 0;
  const showSweat = Boolean(state.showSweat);
  const shake = Boolean(state.shake) && !reducedMotion;

  const hopRaw = state.hopProgress;
  const hasHop =
    hopRaw != null && Number.isFinite(hopRaw) && hopRaw > 0 && hopRaw < 1;
  const hopP = hasHop ? clamp(hopRaw, 0, 1) : 0;

  if (state.showFloorGuide) {
    ctx.save();
    ctx.fillStyle =
      theme === 'dark'
        ? 'rgba(147, 214, 186, 0.55)'
        : 'rgba(20, 108, 78, 0.45)';
    for (let fx = 0; fx < logicalW; fx += 2) {
      ctx.fillRect(fx, floorY, 1, 1);
    }
    ctx.restore();
  }

  let liftY = 0;
  let scaleX = 1;
  let scaleY = 1;
  if (hasHop) {
    const arc = Math.sin(hopP * Math.PI);
    liftY = reducedMotion ? -Math.round(arc * 1.5) : -arc * 5.2;
    if (!reducedMotion) {
      if (hopP < 0.16) {
        const t0 = 1 - hopP / 0.16;
        scaleX = 1 + 0.12 * t0;
        scaleY = 1 - 0.1 * t0;
      } else if (hopP > 0.84) {
        const t1 = (hopP - 0.84) / 0.16;
        scaleX = 1 + 0.1 * Math.sin(t1 * Math.PI);
        scaleY = 1 - 0.08 * Math.sin(t1 * Math.PI);
      } else {
        scaleX = 1 - 0.05 * arc;
        scaleY = 1 + 0.06 * arc;
      }
    }
  }

  if (state.squashX != null && Number.isFinite(state.squashX)) {
    scaleX *= state.squashX;
  }
  if (state.squashY != null && Number.isFinite(state.squashY)) {
    scaleY *= state.squashY;
  }

  // Calm periodic attention double-nudge for alert (no nonstop jitter).
  // 2.6s cycle: ~92.3% stillness (2.4s), two gentle 1px vertical perks.
  const ALERT_PERIOD = 2.6;
  const alertPhase =
    timeSec >= 0
      ? timeSec % ALERT_PERIOD
      : (ALERT_PERIOD + (timeSec % ALERT_PERIOD)) % ALERT_PERIOD;
  const alertInBeat =
    shake &&
    ((alertPhase >= 2.12 && alertPhase < 2.22) ||
      (alertPhase >= 2.3 && alertPhase < 2.4));
  const alertBeatWindow = shake && alertPhase >= 2.12 && alertPhase < 2.44;
  const alertShiftY = alertInBeat ? -1 : 0;
  const pivotX = originX + PET_SPRITE_SIZE / 2;
  const pivotY = floorY;
  const totalLiftY = liftY + alertShiftY;

  const needsRotateOrScale = tiltDeg !== 0 || scaleX !== 1 || scaleY !== 1;
  const offCanvas = needsRotateOrScale
    ? getOffscreenCanvas(targetW, targetH)
    : null;
  const offCtx = offCanvas ? offCanvas.getContext('2d') : null;
  const useOffscreen = Boolean(offCtx);
  const drawCtx = offCtx ?? ctx;

  if (useOffscreen && offCtx) {
    offCtx.setTransform(1, 0, 0, 1, 0, 0);
    offCtx.clearRect(0, 0, targetW, targetH);
    offCtx.setTransform(scale, 0, 0, scale, 0, 0);
    offCtx.imageSmoothingEnabled = false;
  } else {
    ctx.save();
    if (needsRotateOrScale || totalLiftY !== 0) {
      ctx.translate(pivotX, pivotY + totalLiftY);
      if (tiltDeg !== 0) {
        ctx.rotate((tiltDeg * Math.PI) / 180);
      }
      if (scaleX !== 1 || scaleY !== 1) {
        ctx.scale(scaleX, scaleY);
      }
      ctx.translate(-pivotX, -pivotY);
    }
    ctx.imageSmoothingEnabled = false;
  }

  // 1. Base sprite rows
  const rows = pose.rows;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c++) {
      const key = row[c];
      if (!key || key === '.') continue;
      const hex = palette[key];
      if (!hex) continue;
      drawCtx.fillStyle = hex;
      drawCtx.fillRect(originX + c, originY + r, 1, 1);
    }
  }

  // 2. Closed eyelid overlay (idle pose only — never over alt/glide art).
  const isIdlePose = poseKey === 'idle';
  const eyeRowY = originY + anchor.eyeRow;
  const leftEyeX = originX + anchor.leftEyeX;
  const rightEyeX = originX + anchor.rightEyeX;

  if (isIdlePose && overlay === 'sleep') {
    const lidColor = palette[anchor.lidKey] ?? palette.k ?? '#555555';
    drawCtx.fillStyle = lidColor;
    drawCtx.fillRect(leftEyeX, eyeRowY, 2, 1);
    drawCtx.fillRect(rightEyeX, eyeRowY, 2, 1);
    drawCtx.fillStyle = badgeColors.lidDark;
    drawCtx.fillRect(leftEyeX, eyeRowY + 1, 2, 1);
    drawCtx.fillRect(rightEyeX, eyeRowY + 1, 2, 1);
  }

  // 3. Calm alert sweatdrop (idle pose only).
  if (isIdlePose && overlay === 'alert' && showSweat) {
    const sweatDrop = !reducedMotion && alertBeatWindow ? 1 : 0;
    const sx = clamp(originX + anchor.rightEyeX + 3, 0, logicalW - 1);
    const sy = clamp(originY + anchor.eyeRow - 1 + sweatDrop, 0, logicalH - 2);
    drawCtx.fillStyle = badgeColors.sweat;
    drawCtx.fillRect(sx, sy, 1, 2);
  }

  // 4. Floating head badges (honoring sleepHeadOffset & hop-apex glyphMinY).
  const badgeHead =
    overlay === 'sleep' && poseKey === 'alt' && anchor.sleepHeadOffset
      ? anchor.sleepHeadOffset
      : anchor;
  const headX = originX + badgeHead.headX;
  const headY = originY + badgeHead.headY;

  const glyphMinY = Math.max(
    0,
    Math.ceil(pivotY - (pivotY + totalLiftY) / (scaleY || 1)),
  );

  if (!suppressBadge) {
    if (overlay === 'sleep') {
      const SLEEP_PERIOD = 4.6;
      const zGlyph = PET_GLYPHS.z;
      const ZGlyph = PET_GLYPHS.Z;
      const prevAlpha = drawCtx.globalAlpha;

      if (reducedMotion) {
        const zSizeRM = getGlyphSize(zGlyph);
        drawCtx.globalAlpha = prevAlpha * 0.72;
        drawGlyph(
          drawCtx,
          zGlyph,
          headX + 3,
          headY - zSizeRM.h - 1,
          badgeColors.sleep,
          null,
          logicalW,
          logicalH,
          glyphMinY,
        );
        const ZSizeRM = getGlyphSize(ZGlyph);
        drawCtx.globalAlpha = prevAlpha * 0.94;
        drawGlyph(
          drawCtx,
          ZGlyph,
          headX + 7,
          headY - ZSizeRM.h - 4,
          badgeColors.sleep,
          null,
          logicalW,
          logicalH,
          glyphMinY,
        );
        drawCtx.globalAlpha = prevAlpha;
      } else {
        const tSleep = timeSec + 1.9;
        const uSmall =
          (((tSleep % SLEEP_PERIOD) + SLEEP_PERIOD) % SLEEP_PERIOD) /
          SLEEP_PERIOD;
        const uBig =
          ((((tSleep - 1.35) % SLEEP_PERIOD) + SLEEP_PERIOD) % SLEEP_PERIOD) /
          SLEEP_PERIOD;

        if (uSmall < 0.62) {
          const ps = uSmall / 0.62;
          const es = 1 - Math.pow(1 - ps, 1.5);
          const alphaS = sleepBreathAlpha(ps) * 0.95;
          if (alphaS > 0.04) {
            const zSize = getGlyphSize(zGlyph);
            const zx = headX + 3 + Math.round(es * 1.3);
            const zLiftBase = pet.id === 'pebble' && poseKey === 'alt' ? 1 : 0;
            const zy = headY - zSize.h - zLiftBase - Math.round(es * 4.0);
            drawCtx.globalAlpha = prevAlpha * alphaS;
            drawGlyph(
              drawCtx,
              zGlyph,
              zx,
              zy,
              badgeColors.sleep,
              null,
              logicalW,
              logicalH,
              glyphMinY,
            );
          }
        }

        if (uBig < 0.66) {
          const pb = uBig / 0.66;
          const eb = 1 - Math.pow(1 - pb, 1.5);
          const alphaB = sleepBreathAlpha(pb) * 0.98;
          if (alphaB > 0.04) {
            const ZSize = getGlyphSize(ZGlyph);
            const Zx = headX + 7 + Math.round(eb * 1.2);
            const Zy = headY - ZSize.h - 2 - Math.round(eb * 4.0);
            drawCtx.globalAlpha = prevAlpha * alphaB;
            drawGlyph(
              drawCtx,
              ZGlyph,
              Zx,
              Zy,
              badgeColors.sleep,
              null,
              logicalW,
              logicalH,
              glyphMinY,
            );
          }
        }

        drawCtx.globalAlpha = prevAlpha;
      }
    } else if (overlay === 'alert') {
      const bangGlyph = PET_GLYPHS.bang;
      const bangSize = getGlyphSize(bangGlyph);
      const bangBob = reducedMotion
        ? 0
        : Math.round(Math.sin(timeSec * 2.1) * 0.55);
      const bangBeatPop = !reducedMotion && alertBeatWindow ? -1 : 0;
      const bxPos = headX - Math.floor(bangSize.w / 2);
      const byPos = headY - bangSize.h - 2 + bangBob + bangBeatPop;
      drawGlyph(
        drawCtx,
        bangGlyph,
        bxPos,
        byPos,
        badgeColors.alert,
        badgeColors.alertShadow,
        logicalW,
        logicalH,
        glyphMinY,
      );
    } else if (overlay === 'curious') {
      const qGlyph = PET_GLYPHS.qmark;
      const qSize = getGlyphSize(qGlyph);
      const qBob = reducedMotion
        ? 0
        : Math.round(Math.sin(timeSec * 3.1) * 0.8);
      const qxPos = headX + 3;
      const qyPos = headY - qSize.h - 1 + qBob;
      drawGlyph(
        drawCtx,
        qGlyph,
        qxPos,
        qyPos,
        badgeColors.curious,
        badgeColors.curiousShadow,
        logicalW,
        logicalH,
        glyphMinY,
      );
    }
  }

  // 5. Hop sparkle pixels near head corners.
  if (hasHop && !suppressBadge) {
    const sparkleHex = pet.accentHex[theme];
    const sparkleGlyph = PET_GLYPHS.sparkle;
    const sLift = Math.round(Math.sin(hopP * Math.PI) * 1.5);
    drawGlyph(
      drawCtx,
      sparkleGlyph,
      headX - 6,
      headY - 3 - sLift,
      sparkleHex,
      null,
      logicalW,
      logicalH,
      glyphMinY,
    );
    drawCtx.fillStyle = sparkleHex;
    drawCtx.fillRect(
      clamp(headX + 5, 0, logicalW - 1),
      clamp(headY - 1 - sLift, glyphMinY, logicalH - 1),
      1,
      1,
    );
    drawCtx.fillRect(
      clamp(headX + 6, 0, logicalW - 1),
      clamp(headY - 3 - sLift, glyphMinY, logicalH - 1),
      1,
      1,
    );
  }

  if (useOffscreen && offCanvas) {
    ctx.save();
    ctx.translate(pivotX, pivotY + totalLiftY);
    if (tiltDeg !== 0) {
      ctx.rotate((tiltDeg * Math.PI) / 180);
    }
    if (scaleX !== 1 || scaleY !== 1) {
      ctx.scale(scaleX, scaleY);
    }
    ctx.translate(-pivotX, -pivotY);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offCanvas, 0, 0, logicalW, logicalH);
    ctx.restore();
  } else {
    ctx.restore();
  }
}

/**
 * Renders a crisp 20x20 idle sprite thumbnail for PetPicker (zero overlays).
 */
export function renderPetThumbnail(
  canvas: HTMLCanvasElement,
  pet: PetDefinition,
  theme: PetTheme,
  scale = 2,
): void {
  const safeScale = scale > 0 ? scale : 2;
  const target = Math.round(PET_SPRITE_SIZE * safeScale);
  if (canvas.width !== target) canvas.width = target;
  if (canvas.height !== target) canvas.height = target;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, target, target);
  ctx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
  ctx.imageSmoothingEnabled = false;

  const palette = pet.palette[theme];
  const pose = pet.poses.idle;
  const rows = pose.rows;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c++) {
      const key = row[c];
      if (!key || key === '.') continue;
      const hex = palette[key];
      if (!hex) continue;
      ctx.fillStyle = hex;
      ctx.fillRect(c, r, 1, 1);
    }
  }
}
