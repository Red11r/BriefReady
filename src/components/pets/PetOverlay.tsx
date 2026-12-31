'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  PET_BODY_HEIGHT,
  PET_BODY_WIDTH,
  PET_BY_ID,
  PET_DEFAULT_PAD,
  PET_HALF_FOOT,
  PET_LOGICAL_HEIGHT,
  PET_LOGICAL_WIDTH,
  createPetInstance,
  findSurfaceYBelow,
  releasePetBody,
  resolveMood,
  resolvePoseAndOverlay,
  samplePerchForPet,
  shouldPausePetLoop,
  stepPetBody,
  type PetId,
  type PetInstance,
  type PetPerch,
  type PetTheme,
} from '@/lib/pets';
import {
  collectPerches,
  getActiveEntranceAnimations,
} from '@/components/pets/collect-perches';
import { useOptionalPet } from '@/components/pets/PetContext';
import { renderPetCanvas } from '@/components/pets/render-pet';
import {
  readEffectiveTheme,
  subscribeEffectiveTheme,
} from '@/components/pets/theme';

const SCALE = 2; // 28x32 logical -> 56x64 CSS px (40x40 visible sprite body).
const PAD_BOTTOM_PX = PET_DEFAULT_PAD.padBottom * SCALE;
const CANVAS_W = PET_LOGICAL_WIDTH * SCALE;
const CANVAS_H = PET_LOGICAL_HEIGHT * SCALE;
const VISIBLE_BODY_HEIGHT =
  CANVAS_H - PET_DEFAULT_PAD.padTop * SCALE - PAD_BOTTOM_PX;
const HOP_DURATION_SEC = 0.45;
const ALT_DURATION_SEC = 1.6;
const IDLE_SLEEP_SEC = 12;
const IDLE_PAUSE_SEC = 60;
const DUST_COUNT = 4;

interface DragSession {
  pointerId: number;
  startX: number;
  startY: number;
  startT: number;
  offsetX: number;
  offsetY: number;
  lastX: number;
  lastY: number;
  lastT: number;
  moved: boolean;
  vx: number;
  vy: number;
  smoothRot: number;
}

interface DustPuff {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function isAnyModalDialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll('dialog[open]');
  for (let i = 0; i < dialogs.length; i++) {
    const dlg = dialogs[i] as HTMLDialogElement;
    if (dlg.open) return true;
  }
  return false;
}

interface SeatResult {
  x: number;
  y: number;
  perchId: string | null;
  tiltDeg: number;
  matchedLandmark: boolean;
}

function computePreferredSeat(
  pathname: string,
  notFoundActive: boolean,
  perches: readonly PetPerch[],
  vw: number,
  vh: number,
): SeatResult {
  const tilted = perches.find((p) => p.kind === 'card-tilted');
  const bar = perches.find((p) => p.kind === 'bar');
  const rimBottom = perches.find((p) => p.kind === 'rim-bottom');
  const paneRibbon = perches.find((p) => p.kind === 'pane-ribbon');
  const card = perches.find((p) => p.kind === 'card');

  // 1) 404 or NonProjectState tilted receipt card: center on top rotated edge.
  if (tilted) {
    const x = clamp((tilted.x1 + tilted.x2) / 2, 24, Math.max(24, vw - 24));
    const s = samplePerchForPet(tilted, x, PET_HALF_FOOT);
    return {
      x,
      y: s.supported ? s.y : (tilted.y1 + tilted.y2) / 2,
      perchId: tilted.id,
      tiltDeg: tilted.tiltDeg ?? 0,
      matchedLandmark: true,
    };
  }

  // 2) /workspace compose or result: open rim of bottom compose bar, clear of
  //    right-side Analyze brief and mobile ProjectTypeSelect buttons.
  if (bar) {
    const barW = bar.x2 - bar.x1;
    const safeRight = vw < 640 ? bar.x2 - 220 : bar.x2 - 210;
    const targetX = vw < 640 ? bar.x1 + 44 : bar.x1 + barW * 0.58;
    const x = clamp(targetX, bar.x1 + 28, Math.max(bar.x1 + 28, safeRight));
    const s = samplePerchForPet(bar, x, PET_HALF_FOOT);
    return {
      x,
      y: s.supported ? s.y : vh,
      perchId: s.supported ? bar.id : null,
      tiltDeg: 0,
      matchedLandmark: s.supported,
    };
  }

  // 2.25) /workspace tri-pane results: default to bottom edge of the composer box
  //       (`rim-bottom`), at ~60% from its left edge, clamped cleanly inside corners.
  if (rimBottom) {
    const rw = rimBottom.x2 - rimBottom.x1;
    const halfW = PET_BODY_WIDTH / 2;
    const minX = rimBottom.x1 + halfW + 8;
    const maxX = Math.max(minX, rimBottom.x2 - halfW - 8);
    const x = clamp(rimBottom.x1 + rw * 0.6, minX, maxX);
    const s = samplePerchForPet(rimBottom, x, PET_HALF_FOOT);
    if (s.supported) {
      return {
        x,
        y: s.y,
        perchId: rimBottom.id,
        tiltDeg: 0,
        matchedLandmark: true,
      };
    }
  }

  // 2.5) /workspace tri-pane fallback (e.g. mobile Source/Brief tab): pane ribbon.
  if (paneRibbon) {
    const rw = paneRibbon.x2 - paneRibbon.x1;
    const x = clamp(
      paneRibbon.x1 + rw * 0.5,
      paneRibbon.x1 + 32,
      Math.max(paneRibbon.x1 + 32, paneRibbon.x2 - 48),
    );
    const s = samplePerchForPet(paneRibbon, x, PET_HALF_FOOT);
    if (s.supported) {
      return {
        x,
        y: s.y,
        perchId: paneRibbon.id,
        tiltDeg: 0,
        matchedLandmark: true,
      };
    }
  }

  // 3) Landing (/) TracePreview or workspace card (StagedLoader / ErrorBanner).
  //    Sit neatly on the upper-right rim clear of tabs / Try sample link.
  if (card) {
    const x = clamp(
      card.x1 + (card.x2 - card.x1) * 0.68,
      32,
      Math.max(32, vw - 32),
    );
    const s = samplePerchForPet(card, x, PET_HALF_FOOT);
    if (s.supported) {
      return {
        x,
        y: s.y,
        perchId: card.id,
        tiltDeg: card.tiltDeg ?? 0,
        matchedLandmark: true,
      };
    }
  }

  // 4) Non-404 pages with a visible CTA (e.g., /privacy without a hero card perch).
  if (!notFoundActive && pathname !== '/workspace') {
    const cta = perches.find((p) => p.kind === 'cta' && p.y1 > 90);
    if (cta) {
      const x = clamp((cta.x1 + cta.x2) / 2, 32, Math.max(32, vw - 32));
      const s = samplePerchForPet(cta, x, PET_HALF_FOOT);
      if (s.supported) {
        return {
          x,
          y: s.y,
          perchId: cta.id,
          tiltDeg: 0,
          matchedLandmark: true,
        };
      }
    }
    const ribbon = perches.find((p) => p.kind === 'ribbon');
    if (ribbon) {
      const x = clamp(ribbon.x1 + (ribbon.x2 - ribbon.x1) * 0.6, 48, Math.max(48, vw - 140));
      const s = samplePerchForPet(ribbon, x, PET_HALF_FOOT);
      if (s.supported) {
        return {
          x,
          y: s.y,
          perchId: ribbon.id,
          tiltDeg: 0,
          matchedLandmark: true,
        };
      }
    }
  }

  // 5) Fallback open edge — bind the matched perch ID so stepPetBody never
  //    teleports the pet to the viewport bottom (vh) leaving dust behind!
  const fallbackX = clamp(vw * 0.72, 48, Math.max(48, vw - 120));
  let bestY = vh;
  let bestPerchId: string | null = null;
  let bestTilt = 0;
  for (let i = 0; i < perches.length; i++) {
    const p = perches[i]!;
    const s = samplePerchForPet(p, fallbackX, PET_HALF_FOOT);
    if (s.supported && s.y >= 24 && s.y < bestY) {
      bestY = s.y;
      bestPerchId = p.id;
      bestTilt = p.tiltDeg ?? 0;
    }
  }
  return {
    x: fallbackX,
    y: bestY,
    perchId: bestPerchId,
    tiltDeg: bestTilt,
    matchedLandmark: bestPerchId !== null,
  };
}

export function PetOverlay() {
  const petCtx = useOptionalPet();
  const pathname = usePathname();

  const actorRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitboxRef = useRef<HTMLButtonElement | null>(null);
  const dustRefs = useRef<Array<HTMLSpanElement | null>>([]);

  // Array-ready for future Squad mode (1 active pet for MVP).
  const petsRef = useRef<PetInstance[]>([]);
  const perchesRef = useRef<PetPerch[]>([]);
  const hasTiltedRef = useRef(false);
  const dragRef = useRef<DragSession | null>(null);
  const lastTapRef = useRef(0);
  const hopTimerRef = useRef(0);
  const altTimerRef = useRef(0);
  const lastHopNonceRef = useRef(0);
  const simTimeRef = useRef(0);
  const lastFrameTsRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const themeRef = useRef<PetTheme>('dark');
  const reducedMotionRef = useRef(false);
  const tabHiddenRef = useRef(false);
  const lastActivityRef = useRef(0);
  const modalDomOpenRef = useRef(false);
  const awaitingRouteSeatRef = useRef(true);
  const navFrozenRef = useRef(false);
  const navFallbackTimerRef = useRef<number | null>(null);
  const prevSelectionRef = useRef<string | null>(null);
  const dustRef = useRef<DustPuff[]>(
    Array.from({ length: DUST_COUNT }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.24,
    })),
  );

  // Always read latest context values inside rAF/listeners without restarting effects.
  const ctxRef = useRef(petCtx);
  ctxRef.current = petCtx;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const stopLoop = useRef<() => void>(() => {});
  const startLoop = useRef<() => void>(() => {});

  const spawnDustPuff = useRef<(x: number, y: number, intensity?: number) => void>(
    (x, y, intensity = 1) => {
      if (reducedMotionRef.current) return;
      const puffs = dustRef.current;
      const dirs = [-1, -0.45, 0.45, 1];
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i]!;
        const d = dirs[i % dirs.length]!;
        p.active = true;
        p.x = x + d * 7;
        p.y = y - 2;
        p.vx = d * (36 + Math.abs(d) * 24) * intensity;
        p.vy = -(22 + (i % 2) * 18) * intensity;
        p.life = 0;
        p.maxLife = 0.3 + (i % 2) * 0.06;
      }
    },
  );

  const updateDustDom = useRef<(dtSec: number) => void>((dtSec) => {
    const puffs = dustRef.current;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i]!;
      const el = dustRefs.current[i];
      if (!el) continue;
      if (!p.active) {
        el.style.opacity = '0';
        continue;
      }
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        el.style.opacity = '0';
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 90 * dtSec;
      const t = p.life / p.maxLife;
      const alpha = (1 - t * t) * 0.82;
      el.style.opacity = alpha.toFixed(3);
      el.style.transform = `translate3d(${(p.x - 2).toFixed(1)}px, ${(p.y - 2).toFixed(1)}px, 0) scale(${(1 - t * 0.3).toFixed(2)})`;
    }
  });

  const refreshPerches = useRef<() => void>(() => {
    const res = collectPerches();
    perchesRef.current = res.perches;
    hasTiltedRef.current = res.hasTiltedCard;
  });

  const seatAtPreferredSpot = useRef<(petId: PetId, triggerArrivalHop: boolean) => boolean>(
    (petId, triggerArrivalHop) => {
      const actor = actorRef.current;
      const ctx = ctxRef.current;
      const seat = computePreferredSeat(
        pathnameRef.current,
        Boolean(ctx?.notFoundActive),
        perchesRef.current,
        window.innerWidth,
        window.innerHeight,
      );

      const inst = createPetInstance(petId, {
        x: seat.x,
        y: seat.y,
        grounded: true,
        perchId: seat.perchId,
        tiltDeg: seat.tiltDeg,
      });
      petsRef.current = [inst];
      awaitingRouteSeatRef.current = false;

      if (triggerArrivalHop && !reducedMotionRef.current) {
        hopTimerRef.current = HOP_DURATION_SEC;
        spawnDustPuff.current(seat.x, seat.y, 0.7);
      }

      if (actor) {
        // Fade gently on reveal while keeping reset/hide instantaneous (zero ghosting).
        actor.style.transition = reducedMotionRef.current
          ? 'none'
          : 'opacity 180ms cubic-bezier(0.22, 1, 0.36, 1)';
        actor.style.opacity = '1';
      }
      return seat.matchedLandmark;
    },
  );

  // Draw one frame immediately (used on static/paused initial paint too).
  // Returns true if another animation frame is needed right away.
  const drawFrame = useRef<(dtSec: number) => boolean>((dtSec) => {
    const ctx = ctxRef.current;
    const actor = actorRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !ctx.hydrated || ctx.selection === 'off' || !actor || !canvas) {
      return false;
    }

    // Never paint at a stale/fallback floor spot while waiting for a new route's landmarks.
    if (awaitingRouteSeatRef.current) {
      actor.style.transition = 'none';
      actor.style.opacity = '0';
      return false;
    }
    // Keep the last rendered frame frozen during departing link click (no mood flip or abrupt vanish).
    if (navFrozenRef.current) return false;

    const petId = ctx.selection;
    const petDef = PET_BY_ID[petId];
    if (!petsRef.current[0]) {
      seatAtPreferredSpot.current(petId, false);
    } else if (petsRef.current[0].id !== petId) {
      petsRef.current[0].id = petId;
    }
    const inst = petsRef.current[0]!;
    const body = inst.body;

    simTimeRef.current += dtSec;
    if (hopTimerRef.current > 0) {
      hopTimerRef.current = Math.max(0, hopTimerRef.current - dtSec);
    }
    if (altTimerRef.current > 0) {
      altTimerRef.current = Math.max(0, altTimerRef.current - dtSec);
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bounds = { left: 0, right: Math.max(PET_BODY_WIDTH, vw), top: 0, bottom: vh };

    const wasGrounded = body.grounded;
    const prevVy = body.vy;
    if (!dragRef.current && dtSec > 0) {
      if (!reducedMotionRef.current) {
        stepPetBody(body, dtSec, bounds, perchesRef.current);
      } else {
        body.vx = 0;
        body.vy = 0;
        const halfW = (body.width || PET_BODY_WIDTH) / 2;
        body.x = clamp(body.x, halfW, Math.max(halfW, vw - halfW));
        body.y = Math.min(body.y, vh);
        body.squashX = 1;
        body.squashY = 1;
      }
    }
    // Tactile landing dust puff when returning to a perch or floor from a real fall.
    if (!wasGrounded && body.grounded && !dragRef.current && prevVy > 60) {
      spawnDustPuff.current(body.x, body.y, clamp(prevVy / 350, 0.55, 1.15));
    }

    updateDustDom.current(dtSec);

    const idleSeconds = (performance.now() - lastActivityRef.current) / 1000;
    const moodRes = resolveMood({
      tabHidden: tabHiddenRef.current,
      idleSeconds,
      isOverCap: Boolean(ctx.signals.isOverCap),
      hasError: Boolean(ctx.signals.hasError),
      isHoldingClear: ctx.isHoldingClear,
      isAnalyzing: Boolean(ctx.signals.isAnalyzing),
      loaderStage: ctx.signals.loaderStage ?? null,
      isProjectRequest: ctx.signals.isProjectRequest ?? null,
      isNotFound: ctx.notFoundActive,
      conflictCount: ctx.signals.conflictCount ?? 0,
      unverifiedCount: ctx.signals.unverifiedCount ?? 0,
    });

    const isGliding = !dragRef.current && body.isGliding;
    const isAirborne = !dragRef.current && !body.grounded;
    const isHopping = hopTimerRef.current > 0;
    const isAltTrick = altTimerRef.current > 0;
    const hopProgress = isHopping ? 1 - hopTimerRef.current / HOP_DURATION_SEC : 0;
    const hopApex = isHopping && hopProgress > 0.18 && hopProgress < 0.8;
    const resolved = resolvePoseAndOverlay(petId, moodRes.mood, {
      isAirborne,
      isGliding,
      isHopping: hopApex,
      isAltTrick,
      altCompareMode: 'curated',
    });

    renderPetCanvas(canvas, petDef, {
      poseKey: resolved.poseKey,
      overlay: resolved.overlay,
      suppressBadge: resolved.suppressBadge,
      tiltDeg: resolved.tiltDeg,
      shake: resolved.shake,
      showSweat: resolved.showSweat,
      hopProgress: isHopping ? hopProgress : 0,
      timeSec: reducedMotionRef.current ? 0 : simTimeRef.current,
      reducedMotion: reducedMotionRef.current,
      scale: SCALE,
      theme: themeRef.current,
    });

    const drawLeft = body.x - CANVAS_W / 2;
    const drawTop = body.y - (CANVAS_H - PAD_BOTTOM_PX);
    let rotDeg = body.tiltDeg;
    if (dragRef.current) {
      const targetRot = clamp(dragRef.current.vx * 0.03, -22, 22);
      const rotLerp = dtSec > 0 ? 1 - Math.exp(-16 * dtSec) : 0.25;
      dragRef.current.smoothRot += (targetRot - dragRef.current.smoothRot) * rotLerp;
      rotDeg = dragRef.current.smoothRot;
    }

    actor.style.opacity = '1';
    actor.style.transform = `translate3d(${drawLeft.toFixed(1)}px, ${drawTop.toFixed(1)}px, 0) rotate(${rotDeg.toFixed(2)}deg) scale(${body.squashX.toFixed(3)}, ${body.squashY.toFixed(3)})`;

    // Keep loop running only while physics, transient emotes, dust, or active
    // non-reduced-motion mood overlays are animating. Static idle and reduced
    // motion rely on idle timers instead of spinning at 60fps.
    const anyDustActive = dustRef.current.some((p) => p.active);
    if (idleSeconds >= IDLE_PAUSE_SEC && !dragRef.current && !anyDustActive) {
      stopLoop.current();
      return false;
    }

    const hasActiveAnimation =
      Boolean(dragRef.current) ||
      !body.grounded ||
      isHopping ||
      isAltTrick ||
      anyDustActive ||
      (!reducedMotionRef.current && moodRes.mood !== 'idle');

    return hasActiveAnimation;
  });

  // Main effect: lifecycle, observers, scroll/resize listeners, rAF gating.
  useEffect(() => {
    const computePaused = () => {
      const ctx = ctxRef.current;
      if (!ctx || !ctx.hydrated) return true;
      const idleSeconds = (performance.now() - lastActivityRef.current) / 1000;
      return shouldPausePetLoop({
        selection: ctx.selection,
        tabHidden: tabHiddenRef.current,
        idleSeconds,
        modalOpen: ctx.modalOpen || modalDomOpenRef.current,
      });
    };

    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const scheduleIdleCheck = () => {
      clearIdleTimer();
      if (computePaused() || awaitingRouteSeatRef.current || navFrozenRef.current) {
        return;
      }
      const idleSeconds = (performance.now() - lastActivityRef.current) / 1000;
      let delayMs: number | null = null;
      if (idleSeconds < IDLE_SLEEP_SEC) {
        delayMs = Math.max(50, Math.ceil((IDLE_SLEEP_SEC - idleSeconds) * 1000) + 25);
      } else if (idleSeconds < IDLE_PAUSE_SEC) {
        delayMs = Math.max(50, Math.ceil((IDLE_PAUSE_SEC - idleSeconds) * 1000) + 25);
      }
      if (delayMs === null) return;
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        if (computePaused() || awaitingRouteSeatRef.current || navFrozenRef.current) {
          return;
        }
        const needsLoop = drawFrame.current(0);
        if (needsLoop) {
          startLoop.current();
        } else {
          scheduleIdleCheck();
        }
      }, delayMs);
    };

    const tick = (now: number) => {
      rafIdRef.current = null;
      if (computePaused()) return;
      const dt = lastFrameTsRef.current
        ? clamp((now - lastFrameTsRef.current) / 1000, 0, 0.05)
        : 0.016;
      lastFrameTsRef.current = now;
      const keepLooping = drawFrame.current(dt);
      if (computePaused()) return;
      if (keepLooping) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        scheduleIdleCheck();
      }
    };

    stopLoop.current = () => {
      clearIdleTimer();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastFrameTsRef.current = 0;
    };

    startLoop.current = () => {
      clearIdleTimer();
      if (rafIdRef.current !== null || computePaused()) return;
      lastFrameTsRef.current = performance.now();
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    lastActivityRef.current = performance.now();
    themeRef.current = readEffectiveTheme();
    tabHiddenRef.current = document.hidden;
    modalDomOpenRef.current = isAnyModalDialogOpen();

    const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = reducedMq.matches;
    const onReducedChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      const needsLoop = drawFrame.current(0);
      if (needsLoop) {
        startLoop.current();
      } else {
        stopLoop.current();
        scheduleIdleCheck();
      }
    };
    reducedMq.addEventListener('change', onReducedChange);

    // Effective theme observer: flip palette + trigger one-shot hop.
    const onThemeCheck = () => {
      const next = readEffectiveTheme();
      if (next !== themeRef.current) {
        themeRef.current = next;
        if (!awaitingRouteSeatRef.current) {
          hopTimerRef.current = HOP_DURATION_SEC;
        }
        drawFrame.current(0);
        startLoop.current();
      }
    };
    const unsubscribeTheme = subscribeEffectiveTheme(onThemeCheck);

    // Track modal <dialog> open/close (BriefExportDrawer & mobile ProjectsSidebar).
    const nodeHasDialog = (node: Node): boolean => {
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      const el = node as Element;
      return el.tagName === 'DIALOG' || el.querySelector('dialog') !== null;
    };
    const dialogObserver = new MutationObserver((mutations) => {
      let relevant = false;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i]!;
        if (m.type === 'attributes') {
          if ((m.target as Element).tagName === 'DIALOG') {
            relevant = true;
            break;
          }
          continue;
        }
        for (let j = 0; j < m.addedNodes.length; j++) {
          if (nodeHasDialog(m.addedNodes[j]!)) {
            relevant = true;
            break;
          }
        }
        if (relevant) break;
        for (let j = 0; j < m.removedNodes.length; j++) {
          if (nodeHasDialog(m.removedNodes[j]!)) {
            relevant = true;
            break;
          }
        }
        if (relevant) break;
      }
      if (!relevant) return;

      const open = isAnyModalDialogOpen();
      if (open !== modalDomOpenRef.current) {
        modalDomOpenRef.current = open;
        if (open) {
          stopLoop.current();
        } else {
          refreshPerches.current();
          startLoop.current();
        }
      }
    });
    dialogObserver.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
      childList: true,
    });

    // Wake on user activity (pointerdown / keydown only — zero typing cadence listeners!).
    const wakeActivity = () => {
      const wasSleeping =
        (performance.now() - lastActivityRef.current) / 1000 >= IDLE_SLEEP_SEC;
      lastActivityRef.current = performance.now();
      if (wasSleeping || (rafIdRef.current === null && idleTimerRef.current === null)) {
        startLoop.current();
      } else if (rafIdRef.current === null) {
        scheduleIdleCheck();
      }
    };
    window.addEventListener('pointerdown', wakeActivity, { passive: true });
    window.addEventListener('keydown', wakeActivity, { passive: true });

    // Visibility gating
    const onVisibility = () => {
      tabHiddenRef.current = document.hidden;
      if (document.hidden) {
        stopLoop.current();
      } else {
        lastActivityRef.current = performance.now();
        refreshPerches.current();
        startLoop.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Immediate fall on scroll (throttled 1x per rAF while scrolling; stationary
    // perches like /workspace's fixed header/bottom bar stay calmly grounded).
    let scrollRafId: number | null = null;
    let scrollEndTimer: number | null = null;
    const snapToSurfaceBelow = (body: PetInstance['body'], floorY: number) => {
      let bestY = floorY;
      let bestPerch: PetPerch | null = null;
      for (let i = 0; i < perchesRef.current.length; i++) {
        const p = perchesRef.current[i]!;
        const s = samplePerchForPet(p, body.x, PET_HALF_FOOT);
        if (s.supported && s.y >= body.y - 4 && s.y < bestY) {
          bestY = s.y;
          bestPerch = p;
        }
      }
      body.y = bestY;
      body.grounded = true;
      body.perchId = bestPerch ? bestPerch.id : null;
      body.tiltDeg = bestPerch ? (bestPerch.tiltDeg ?? 0) : 0;
      body.vx = 0;
      body.vy = 0;
      body.isGliding = false;
    };

    const checkPerchSupportAndDetach = () => {
      const ctx = ctxRef.current;
      if (!ctx || !ctx.hydrated || ctx.selection === 'off') return;
      if (awaitingRouteSeatRef.current || dragRef.current) return;

      refreshPerches.current();
      const inst = petsRef.current[0];
      if (!inst) return;
      const body = inst.body;

      if (body.grounded && body.perchId !== null) {
        const perch = perchesRef.current.find((p) => p.id === body.perchId);
        const sample = perch ? samplePerchForPet(perch, body.x, PET_HALF_FOOT) : null;
        const stillSameSpot =
          sample !== null && sample.supported && Math.abs(sample.y - body.y) <= 2;

        if (!stillSameSpot) {
          if (reducedMotionRef.current) {
            if (sample && sample.supported) {
              body.y = sample.y;
              body.tiltDeg = perch?.tiltDeg ?? 0;
            } else {
              snapToSurfaceBelow(body, window.innerHeight);
            }
            drawFrame.current(0);
            return;
          }
          // Detach immediately so the pet falls/glides cleanly instead of floating!
          releasePetBody(body, 0);
          body.tiltDeg = 0;
          body.vy = Math.max(body.vy, 16);
          lastActivityRef.current = performance.now();
          startLoop.current();
        }
      } else if (!body.grounded) {
        startLoop.current();
      }
    };

    const checkScrollDetach = () => {
      scrollRafId = null;
      checkPerchSupportAndDetach();
    };

    const onScrollCapture = () => {
      if (!ctxRef.current || ctxRef.current.selection === 'off') return;
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(checkScrollDetach);
      }
      if (scrollEndTimer !== null) window.clearTimeout(scrollEndTimer);
      scrollEndTimer = window.setTimeout(() => {
        scrollEndTimer = null;
        if (computePaused()) return;
        refreshPerches.current();
        startLoop.current();
      }, 120);
    };
    window.addEventListener('scroll', onScrollCapture, true);

    // Window resize
    const onResize = () => {
      if (!ctxRef.current || ctxRef.current.selection === 'off') return;
      refreshPerches.current();
      const inst = petsRef.current[0];
      if (inst && !awaitingRouteSeatRef.current) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const halfW = (inst.body.width || PET_BODY_WIDTH) / 2;
        inst.body.x = clamp(inst.body.x, halfW, Math.max(halfW, vw - halfW));
        if (inst.body.grounded && inst.body.perchId !== null && reducedMotionRef.current) {
          const perch = perchesRef.current.find((p) => p.id === inst.body.perchId);
          const sample = perch
            ? samplePerchForPet(perch, inst.body.x, PET_HALF_FOOT)
            : null;
          if (sample && sample.supported) {
            inst.body.y = sample.y;
            inst.body.tiltDeg = perch?.tiltDeg ?? 0;
          } else {
            snapToSurfaceBelow(inst.body, vh);
          }
        }
        if (inst.body.grounded && inst.body.y > vh) {
          inst.body.y = vh;
          inst.body.perchId = null;
          inst.body.tiltDeg = 0;
        }
      }
      drawFrame.current(0);
    };
    window.addEventListener('resize', onResize, { passive: true });

    // Tilted card hover transition sync (-1.4deg <-> 0deg over 300ms) + sidebar width sync.
    let tiltInterval: number | null = null;
    let sidebarInterval: number | null = null;
    const startTiltTrack = () => {
      if (tiltInterval !== null || !hasTiltedRef.current) return;
      const started = performance.now();
      tiltInterval = window.setInterval(() => {
        refreshPerches.current();
        const inst = petsRef.current[0];
        if (inst && inst.body.grounded && inst.body.perchId) {
          const p = perchesRef.current.find((item) => item.id === inst.body.perchId);
          if (p) {
            const s = samplePerchForPet(p, inst.body.x, PET_HALF_FOOT);
            if (s.supported) {
              inst.body.y = s.y;
              inst.body.tiltDeg = p.tiltDeg ?? 0;
              drawFrame.current(0);
            }
          }
        }
        if (performance.now() - started > 440) {
          if (tiltInterval !== null) window.clearInterval(tiltInterval);
          tiltInterval = null;
        }
      }, 24);
    };
    const onTransitionRun = (e: TransitionEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        (e.propertyName === 'rotate' || e.propertyName === 'transform') &&
        target?.getAttribute?.('data-pet-perch') === 'card-tilted'
      ) {
        startTiltTrack();
      } else if (
        e.propertyName === 'width' &&
        target?.classList?.contains('desktop-sidebar')
      ) {
        if (sidebarInterval !== null) window.clearInterval(sidebarInterval);
        checkPerchSupportAndDetach();
        const started = performance.now();
        sidebarInterval = window.setInterval(() => {
          checkPerchSupportAndDetach();
          if (performance.now() - started > 420) {
            if (sidebarInterval !== null) window.clearInterval(sidebarInterval);
            sidebarInterval = null;
          }
        }, 32);
      }
    };
    const onTransitionEnd = (e: TransitionEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.propertyName === 'width' &&
        target?.classList?.contains('desktop-sidebar')
      ) {
        if (sidebarInterval !== null) {
          window.clearInterval(sidebarInterval);
          sidebarInterval = null;
        }
        checkPerchSupportAndDetach();
      }
    };
    window.addEventListener('transitionrun', onTransitionRun);
    window.addEventListener('transitionend', onTransitionEnd);

    // Observe desktop sidebar open/close attribute & size changes immediately.
    let layoutRafId: number | null = null;
    const scheduleLayoutSync = () => {
      if (layoutRafId !== null) return;
      layoutRafId = window.requestAnimationFrame(() => {
        layoutRafId = null;
        if (computePaused() || awaitingRouteSeatRef.current) return;
        checkPerchSupportAndDetach();
      });
    };
    const sidebarObserver = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i]!;
        if (
          m.type === 'attributes' &&
          m.attributeName === 'data-open' &&
          (m.target as Element).classList?.contains('desktop-sidebar')
        ) {
          scheduleLayoutSync();
          return;
        }
      }
    });
    sidebarObserver.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-open'],
    });

    // Periodic 1.5s idle perch rescan — always validate active perch support too.
    const idleSync = window.setInterval(() => {
      if (computePaused() || awaitingRouteSeatRef.current) return;
      checkPerchSupportAndDetach();
    }, 1500);

    // On internal route link clicks, freeze the pet's last rendered frame & mood
    // instead of vanishing abruptly or flashing a premature mood change while the
    // departing page is still on screen. The pathname effect handles clean arrival.
    const onLinkClickCapture = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      navFrozenRef.current = true;
      stopLoop.current();
      // Safety net in case navigation is aborted/cancelled without pathname changing.
      if (navFallbackTimerRef.current !== null) {
        window.clearTimeout(navFallbackTimerRef.current);
      }
      navFallbackTimerRef.current = window.setTimeout(() => {
        navFallbackTimerRef.current = null;
        if (navFrozenRef.current) {
          navFrozenRef.current = false;
          refreshPerches.current();
          drawFrame.current(0);
          startLoop.current();
        }
      }, 1200);
    };
    window.addEventListener('click', onLinkClickCapture, true);

    // Window-bound pointer drag handlers (prevents stuck dragging state).
    const onWindowMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const inst = petsRef.current[0];
      if (!drag || !inst || e.pointerId !== drag.pointerId) return;

      const now = performance.now();
      const dt = Math.max((now - drag.lastT) / 1000, 0.008);
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= 6) {
        drag.moved = true;
      }

      const instVx = (e.clientX - drag.lastX) / dt;
      const instVy = (e.clientY - drag.lastY) / dt;
      drag.vx = drag.vx * 0.55 + instVx * 0.45;
      drag.vy = drag.vy * 0.55 + instVy * 0.45;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.lastT = now;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const halfW = (inst.body.width || PET_BODY_WIDTH) / 2;
      inst.body.x = clamp(e.clientX + drag.offsetX, halfW, Math.max(halfW, vw - halfW));
      inst.body.y = clamp(e.clientY + drag.offsetY, VISIBLE_BODY_HEIGHT, vh);
      drawFrame.current(0);
    };

    const endDrag = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      try {
        hitboxRef.current?.releasePointerCapture(drag.pointerId);
      } catch {
        // Ignore if capture was already released.
      }
      if (hitboxRef.current) {
        hitboxRef.current.style.cursor = 'grab';
      }

      const inst = petsRef.current[0];
      const now = performance.now();
      const wasMoved = drag.moved;
      const tapDuration = now - drag.startT;
      const isStaleVelocity = now - drag.lastT > 80;
      const releaseVx = isStaleVelocity ? 0 : clamp(drag.vx, -900, 900);
      const releaseVy = isStaleVelocity ? 0 : clamp(drag.vy, -600, 600);
      const handoffRot = drag.smoothRot;
      dragRef.current = null;
      if (!inst) return;

      if (!wasMoved && tapDuration < 250) {
        if (now - lastTapRef.current < 320) {
          altTimerRef.current = ALT_DURATION_SEC;
          lastTapRef.current = 0;
        } else {
          hopTimerRef.current = HOP_DURATION_SEC;
          lastTapRef.current = now;
        }
        startLoop.current();
        return;
      }

      refreshPerches.current();
      const belowY = findSurfaceYBelow(
        inst.body.x,
        inst.body.y,
        perchesRef.current,
        window.innerHeight,
      );
      const dropHeightPx = Math.max(0, Math.round(belowY - inst.body.y));
      inst.body.vx = releaseVx * 0.72;
      inst.body.vy = Math.min(releaseVy * 0.65, 120);
      inst.body.tiltDeg = handoffRot;
      releasePetBody(inst.body, dropHeightPx);
      startLoop.current();
    };

    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    return () => {
      stopLoop.current();
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
      if (layoutRafId !== null) window.cancelAnimationFrame(layoutRafId);
      if (scrollEndTimer !== null) window.clearTimeout(scrollEndTimer);
      if (tiltInterval !== null) window.clearInterval(tiltInterval);
      if (sidebarInterval !== null) window.clearInterval(sidebarInterval);
      if (navFallbackTimerRef.current !== null) {
        window.clearTimeout(navFallbackTimerRef.current);
        navFallbackTimerRef.current = null;
      }
      window.clearInterval(idleSync);
      reducedMq.removeEventListener('change', onReducedChange);
      unsubscribeTheme();
      dialogObserver.disconnect();
      sidebarObserver.disconnect();
      window.removeEventListener('pointerdown', wakeActivity);
      window.removeEventListener('keydown', wakeActivity);
      window.removeEventListener('click', onLinkClickCapture, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('scroll', onScrollCapture, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('transitionrun', onTransitionRun);
      window.removeEventListener('transitionend', onTransitionEnd);
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, []);

  // React to hydration, selection, modalOpen, hopNonce, and external signal changes.
  useEffect(() => {
    if (!petCtx || !petCtx.hydrated) return;

    if (petCtx.hopNonce !== lastHopNonceRef.current) {
      lastHopNonceRef.current = petCtx.hopNonce;
      if (petCtx.selection !== 'off' && !awaitingRouteSeatRef.current && !navFrozenRef.current) {
        hopTimerRef.current = HOP_DURATION_SEC;
        lastActivityRef.current = performance.now();
      }
    }

    if (petCtx.selection === 'off' || petCtx.modalOpen) {
      stopLoop.current();
      return;
    }

    if (!awaitingRouteSeatRef.current && !navFrozenRef.current) {
      lastActivityRef.current = performance.now();
      drawFrame.current(0);
      startLoop.current();
    }
  }, [
    petCtx?.hydrated,
    petCtx?.selection,
    petCtx?.modalOpen,
    petCtx?.hopNonce,
    petCtx?.notFoundActive,
    petCtx?.isHoldingClear,
    petCtx?.signals.isOverCap,
    petCtx?.signals.hasError,
    petCtx?.signals.isAnalyzing,
    petCtx?.signals.loaderStage,
    petCtx?.signals.isProjectRequest,
    petCtx?.signals.conflictCount,
    petCtx?.signals.unverifiedCount,
    petCtx,
  ]);

  // Swap active pet IN PLACE when switching between two pets; only run full
  // route placement when transitioning off -> pet (or before first seat).
  useEffect(() => {
    if (!petCtx || !petCtx.hydrated) return;
    const prev = prevSelectionRef.current;
    const next = petCtx.selection;
    prevSelectionRef.current = next;

    if (next === 'off') {
      if (dragRef.current) {
        dragRef.current = null;
        if (hitboxRef.current) hitboxRef.current.style.cursor = 'grab';
      }
      petsRef.current = [];
      awaitingRouteSeatRef.current = true;
      stopLoop.current();
      return;
    }

    // Switching between two live pets (e.g., Mochi -> Pip): keep exact spot & physics!
    const existing = petsRef.current[0];
    if (prev && prev !== 'off' && prev !== next && existing && !awaitingRouteSeatRef.current) {
      existing.id = next;
      if (!reducedMotionRef.current) {
        hopTimerRef.current = HOP_DURATION_SEC;
      }
      lastActivityRef.current = performance.now();
      drawFrame.current(0);
      startLoop.current();
    }
  }, [petCtx?.hydrated, petCtx?.selection]);

  // Route-switch placement: hide cleanly (NO bottom-center flash!), wait for
  // any running pageEnter/heroPreviewEnter CSS animations to finish so coords
  // are exact & final, then reveal at the target perch with a crisp arrival hop.
  const isPetActive = Boolean(petCtx?.hydrated && petCtx.selection !== 'off');
  useEffect(() => {
    if (!isPetActive || !petCtx || petCtx.selection === 'off') return;
    if (navFallbackTimerRef.current !== null) {
      window.clearTimeout(navFallbackTimerRef.current);
      navFallbackTimerRef.current = null;
    }
    navFrozenRef.current = false;
    const actor = actorRef.current;

    awaitingRouteSeatRef.current = true;
    if (dragRef.current) {
      dragRef.current = null;
      if (hitboxRef.current) hitboxRef.current.style.cursor = 'grab';
    }
    petsRef.current = [];
    if (actor) {
      actor.style.transition = 'none';
      actor.style.opacity = '0';
    }
    stopLoop.current();

    let cancelled = false;
    let pollRaf: number | null = null;
    let safetyTimer: number | null = null;
    let finishedRevealing = false;
    let attempts = 0;

    const finalizeSeat = () => {
      if (cancelled || finishedRevealing) return;
      finishedRevealing = true;
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      const liveId = ctxRef.current?.selection;
      if (!liveId || liveId === 'off') return;
      refreshPerches.current();
      seatAtPreferredSpot.current(liveId, true);
      lastActivityRef.current = performance.now();
      drawFrame.current(0);
      startLoop.current();
    };

    const trySeat = () => {
      if (cancelled || finishedRevealing) return;
      attempts += 1;
      const anims = reducedMotionRef.current ? [] : getActiveEntranceAnimations();
      if (anims.length > 0) {
        // Wait for entrance animations (heroPreviewEnter / pageEnter) to settle
        // so the pet lands directly on the exact final rim — zero low-spawn glitch!
        safetyTimer = window.setTimeout(finalizeSeat, 900);
        void Promise.allSettled(anims.map((a) => a.finished)).then(() => {
          if (!cancelled) {
            window.requestAnimationFrame(finalizeSeat);
          }
        });
        return;
      }

      refreshPerches.current();
      const hasPreferred =
        perchesRef.current.some((p) => p.kind === 'card-tilted') ||
        perchesRef.current.some((p) => p.kind === 'bar') ||
        perchesRef.current.some((p) => p.kind === 'card') ||
        (pathnameRef.current !== '/workspace' &&
          !ctxRef.current?.notFoundActive &&
          perchesRef.current.length > 0);

      // Give entrance CSS animations a couple frames to register before seating immediately.
      if ((hasPreferred && attempts >= 3) || attempts >= 16) {
        finalizeSeat();
        return;
      }

      pollRaf = window.requestAnimationFrame(trySeat);
    };

    pollRaf = window.requestAnimationFrame(trySeat);

    return () => {
      cancelled = true;
      if (pollRaf !== null) window.cancelAnimationFrame(pollRaf);
      if (safetyTimer !== null) window.clearTimeout(safetyTimer);
    };
  }, [pathname, isPetActive, petCtx?.notFoundActive]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const inst = petsRef.current[0];
    if (!inst || awaitingRouteSeatRef.current) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback safely to window listeners.
    }
    e.currentTarget.style.cursor = 'grabbing';

    const now = performance.now();
    lastActivityRef.current = now;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: now,
      offsetX: inst.body.x - e.clientX,
      offsetY: inst.body.y - e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: now,
      moved: false,
      vx: 0,
      vy: 0,
      smoothRot: inst.body.tiltDeg,
    };
    inst.body.vx = 0;
    inst.body.vy = 0;
    inst.body.isGliding = false;
    inst.body.peakY = inst.body.y;
    startLoop.current();
  };

  if (!petCtx || !petCtx.hydrated || petCtx.selection === 'off') return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-35 overflow-hidden"
    >
      {/* Subtle landing dust puff pixels */}
      {Array.from({ length: DUST_COUNT }).map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            dustRefs.current[i] = el;
          }}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute left-0 top-0 h-[4px] w-[4px] bg-ink"
        />
      ))}

      <div
        ref={actorRef}
        style={{ width: CANVAS_W, height: CANVAS_H, opacity: 0 }}
        className="pointer-events-none absolute left-0 top-0 origin-[50%_87.5%] will-change-transform"
      >
        <button
          ref={hitboxRef}
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onPointerDown={handlePointerDown}
          style={{
            width: PET_BODY_WIDTH,
            height: PET_BODY_WIDTH,
            left: (CANVAS_W - PET_BODY_WIDTH) / 2,
            top: CANVAS_H - PAD_BOTTOM_PX - PET_BODY_WIDTH,
            cursor: 'grab',
            touchAction: 'none',
          }}
          className="pointer-events-auto absolute m-0 border-0 bg-transparent p-0 focus:outline-none"
        />
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="pointer-events-none block [image-rendering:pixelated]"
        />
      </div>
    </div>
  );
}
