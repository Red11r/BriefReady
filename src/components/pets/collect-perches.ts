'use client';

import {
  clipRectToAncestors,
  computeRotatedTopEdge,
  isPerchElementCandidate,
  parseCssAngleDeg,
  type PetPerch,
  type PetRect,
} from '@/lib/pets';

const LANDMARK_SELECTOR = '[data-pet-perch]';
const FALLBACK_SELECTOR = 'button, a[href], [role="tablist"]';
const FALLBACK_EXCLUDED_CONTAINER =
  '.site-header, [data-pet-ignore], aside.desktop-sidebar, nav.projects-nav, [data-pet-perch="ribbon"], [data-pet-perch="pane-ribbon"], [data-pet-perch="bar"], [data-pet-perch="bar-side"], #pane-source, #pane-brief, #pane-questions, #pane-panel-source, #pane-panel-brief, #pane-panel-questions';
const MIN_FALLBACK_WIDTH = 48;
const MAX_PERCHES = 32;

const perchElementIds = new WeakMap<HTMLElement, string>();
let nextPerchUid = 1;

function getStablePerchId(el: HTMLElement, kind: string): string {
  const existing = perchElementIds.get(el);
  if (existing) return existing;
  const id = `perch-${kind}-${nextPerchUid++}`;
  perchElementIds.set(el, id);
  return id;
}

function isFallbackExcluded(el: HTMLElement): boolean {
  if (el.closest(FALLBACK_EXCLUDED_CONTAINER)) return true;
  if (el.tagName === 'A' && el.closest('p, dd, blockquote')) return true;
  return false;
}
const ENTRANCE_ANIMATION_NAMES = new Set([
  'heroPreviewEnter',
  'heroRise',
  'pageEnter',
]);

function getRunningEntranceAnimations(): Animation[] {
  if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') {
    return [];
  }
  const active: Animation[] = [];
  for (const anim of document.getAnimations()) {
    const cssAnim = anim as CSSAnimation;
    if (
      typeof cssAnim.animationName === 'string' &&
      ENTRANCE_ANIMATION_NAMES.has(cssAnim.animationName) &&
      cssAnim.playState === 'running'
    ) {
      active.push(anim);
    }
  }
  return active;
}

/**
 * Returns any currently running page/hero entrance CSS animations so
 * PetOverlay can wait for final settled coordinates before spawning.
 */
export function getActiveEntranceAnimations(): Animation[] {
  return getRunningEntranceAnimations();
}

function hasRunningEntranceAncestor(el: HTMLElement): boolean {
  let node: HTMLElement | null = el;
  while (node && node !== document.body && node !== document.documentElement) {
    if (typeof node.getAnimations === 'function') {
      for (const anim of node.getAnimations({ subtree: false })) {
        const cssAnim = anim as CSSAnimation;
        if (
          typeof cssAnim.animationName === 'string' &&
          ENTRANCE_ANIMATION_NAMES.has(cssAnim.animationName) &&
          cssAnim.playState === 'running'
        ) {
          return true;
        }
      }
    }
    node = node.parentElement;
  }
  return false;
}

function toPetRect(r: DOMRectReadOnly): PetRect {
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
  };
}

function getElementVisibility(
  el: HTMLElement,
  allowEntranceOpacity: boolean,
  getStyle: () => CSSStyleDeclaration,
): boolean {
  const anyEl = el as HTMLElement & {
    checkVisibility?: (opts?: {
      checkOpacity?: boolean;
      checkVisibilityCSS?: boolean;
    }) => boolean;
  };
  if (typeof anyEl.checkVisibility === 'function') {
    try {
      return anyEl.checkVisibility({
        checkOpacity: !allowEntranceOpacity,
        checkVisibilityCSS: true,
      });
    } catch {
      // Fall through to computed style check.
    }
  }
  const cs = getStyle();
  if (
    cs.display === 'none' ||
    cs.visibility === 'hidden' ||
    cs.visibility === 'collapse' ||
    (!allowEntranceOpacity && parseFloat(cs.opacity || '1') <= 0.01)
  ) {
    return false;
  }
  return true;
}

function isInsideOpenTopLayer(el: HTMLElement): boolean {
  let node: HTMLElement | null = el;
  while (node) {
    if (node.tagName === 'DIALOG' && (node as HTMLDialogElement).open) {
      return true;
    }
    if (node.hasAttribute('popover')) {
      try {
        if (node.matches(':popover-open')) return true;
      } catch {
        // Ignore older selector support gaps.
      }
    }
    node = node.parentElement;
  }
  return false;
}

function getAncestorClipRects(el: HTMLElement): PetRect[] {
  const clips: PetRect[] = [];
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const cs = getComputedStyle(node);
    const clipsX = cs.overflowX !== 'visible';
    const clipsY = cs.overflowY !== 'visible';
    if (clipsX || clipsY) {
      const r = node.getBoundingClientRect();
      clips.push({
        left: clipsX ? r.left : -Infinity,
        top: clipsY ? r.top : -Infinity,
        right: clipsX ? r.right : Infinity,
        bottom: clipsY ? r.bottom : Infinity,
      });
    }
    node = node.parentElement;
  }
  return clips;
}

function readTopCornerRadius(el: HTMLElement, cs: CSSStyleDeclaration): number {
  const tl = parseFloat(cs.borderTopLeftRadius) || 0;
  const tr = parseFloat(cs.borderTopRightRadius) || 0;
  const avg = (tl + tr) / 2;
  const maxR = Math.max(0, el.offsetHeight / 2);
  return Math.min(Math.max(0, avg), maxR);
}

function isCandidateAllowed(
  el: HTMLElement,
  isExplicitLandmark: boolean,
  getStyle: () => CSSStyleDeclaration,
): boolean {
  // Keep explicit `data-pet-perch="cta"` buttons (e.g. `Update brief`) perchable
  // even while disabled; arbitrary disabled fallback buttons remain excluded.
  const allowDisabled =
    isExplicitLandmark && el.getAttribute('data-pet-perch') === 'cta';
  const disabled = allowDisabled
    ? false
    : (el as HTMLButtonElement).disabled === true ||
      el.getAttribute('aria-disabled') === 'true';
  // Explicit data-pet-perch landmarks (e.g. tilted 404 / NonProjectState cards)
  // are often wrapped in decorative aria-hidden="true" containers.
  const ariaHidden = isExplicitLandmark
    ? false
    : el.closest('[aria-hidden="true"]') !== null;
  const inert = el.closest('[inert]') !== null;
  const exiting = el.closest('[data-exiting="true"]') !== null;
  const insideOpenTopLayer = isInsideOpenTopLayer(el);
  // Explicit landmarks inside running entrance animations (e.g. heroPreviewEnter)
  // temporarily start at opacity: 0 — allow them so we don't drop to the wrong perch.
  const allowEntranceOpacity =
    isExplicitLandmark && hasRunningEntranceAncestor(el);
  const visible = getElementVisibility(el, allowEntranceOpacity, getStyle);

  return isPerchElementCandidate({
    disabled,
    ariaHidden,
    inert,
    exiting,
    visible,
    insideOpenTopLayer,
  });
}

function pushPerchForElement(
  el: HTMLElement,
  kind: string,
  vw: number,
  vh: number,
  out: PetPerch[],
  isExplicitLandmark: boolean,
): void {
  if (out.length >= MAX_PERCHES) return;
  let cachedStyle: CSSStyleDeclaration | null = null;
  const getStyle = (): CSSStyleDeclaration => {
    if (!cachedStyle) cachedStyle = getComputedStyle(el);
    return cachedStyle;
  };
  if (!isCandidateAllowed(el, isExplicitLandmark, getStyle)) return;

  const rawRect = el.getBoundingClientRect();
  if (rawRect.width < (isExplicitLandmark ? 12 : MIN_FALLBACK_WIDTH) || rawRect.height < 1) {
    return;
  }

  // Tilted cards (-1.4deg -> 0deg on hover over 300ms): Tailwind v4 emits the
  // standalone CSS `rotate` property (with `transform: none`), so check both.
  if (kind === 'card-tilted') {
    const cs = getStyle();
    const angleDeg = parseCssAngleDeg(cs.rotate, cs.transform);
    const cx = rawRect.left + rawRect.width / 2;
    const cy = rawRect.top + rawRect.height / 2;
    const width = el.offsetWidth || rawRect.width;
    const height = el.offsetHeight || rawRect.height;
    const radius = readTopCornerRadius(el, cs);
    const edge = computeRotatedTopEdge({
      cx,
      cy,
      width,
      height,
      angleDeg,
      radius,
    });
    if (edge.x2 < 0 || edge.x1 > vw || Math.max(edge.y1, edge.y2) < 20 || Math.min(edge.y1, edge.y2) > vh - 12) {
      return;
    }
    out.push({
      id: getStablePerchId(el, kind),
      x1: edge.x1,
      y1: edge.y1,
      x2: edge.x2,
      y2: edge.y2,
      tiltDeg: edge.tiltDeg,
      radius: edge.radius,
      kind,
      label: kind,
    });
    return;
  }

  const viewportClip: PetRect = { left: 0, top: 0, right: vw, bottom: vh };
  const clips = [viewportClip, ...getAncestorClipRects(el)];
  const clipped = clipRectToAncestors(toPetRect(rawRect), clips);
  if (!clipped) return;

  // Bottom-edge landmarks: composer box bottom border and stationary top ribbon (`top: 0, bottom: 56`).
  if (kind === 'rim-bottom' || kind === 'ribbon') {
    const y = clipped.bottom;
    if (y < 24 || y > vh - 8 || clipped.right - clipped.left < 32) return;
    out.push({
      id: getStablePerchId(el, kind),
      x1: clipped.left,
      y1: y,
      x2: clipped.right,
      y2: y,
      tiltDeg: 0,
      radius: 0,
      kind,
      label: kind === 'rim-bottom' ? 'bottom rim' : 'ribbon',
    });
    return;
  }

  const y = clipped.top;
  // Require headroom above the surface so the pet doesn't sit off the top edge.
  if (y < 24 || y > vh - 12) return;
  if (clipped.right - clipped.left < 24) return;

  const isHorizontalClipped =
    clipped.left > rawRect.left + 1 || clipped.right < rawRect.right - 1;
  const radius = isHorizontalClipped ? 0 : readTopCornerRadius(el, getStyle());

  out.push({
    id: getStablePerchId(el, kind),
    x1: clipped.left,
    y1: y,
    x2: clipped.right,
    y2: y,
    tiltDeg: 0,
    radius,
    kind,
    label: kind,
  });
}

/**
 * Collects live visible perch edges from the DOM (call on route change, resize,
 * debounced capture scroll, or idle sync — never inside requestAnimationFrame).
 */
export function collectPerches(): { perches: PetPerch[]; hasTiltedCard: boolean } {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { perches: [], hasTiltedCard: false };
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const perches: PetPerch[] = [];
  const seen = new Set<HTMLElement>();
  let hasTiltedCard = false;

  const landmarks = document.querySelectorAll<HTMLElement>(LANDMARK_SELECTOR);
  landmarks.forEach((el) => {
    seen.add(el);
    const kind = el.getAttribute('data-pet-perch') ?? 'landmark';
    if (kind === 'card-tilted') hasTiltedCard = true;
    pushPerchForElement(el, kind, vw, vh, perches, true);
  });

  // Auto-scan fallback when sparse (keeps / and /privacy rich without clutter).
  if (perches.length < 10) {
    const fallback = document.querySelectorAll<HTMLElement>(FALLBACK_SELECTOR);
    fallback.forEach((el) => {
      if (perches.length >= MAX_PERCHES || seen.has(el)) return;
      if (isFallbackExcluded(el)) return;
      pushPerchForElement(el, 'auto', vw, vh, perches, false);
    });
  }

  // Seamlessly join the desktop sidebar bottom row (`bar-side`) with the main
  // workspace bottom bar (`bar`) when collinear so pets never drop at the seam.
  const barIdx = perches.findIndex((p) => p.kind === 'bar');
  const sideIdx = perches.findIndex((p) => p.kind === 'bar-side');
  if (barIdx !== -1 && sideIdx !== -1) {
    const bar = perches[barIdx]!;
    const side = perches[sideIdx]!;
    const sameRow = Math.abs(bar.y1 - side.y1) <= 2;
    const touching = Math.abs(side.x2 - bar.x1) <= 3 || Math.abs(bar.x2 - side.x1) <= 3;
    if (sameRow && touching) {
      perches[barIdx] = {
        ...bar,
        x1: Math.min(bar.x1, side.x1),
        x2: Math.max(bar.x2, side.x2),
        y1: Math.min(bar.y1, side.y1),
        y2: Math.min(bar.y2, side.y2),
      };
      perches.splice(sideIdx, 1);
    }
  }

  // Merge collinear `pane-ribbon` segments across Source / Brief / Questions
  // into one continuous horizontal perch so pets glide cleanly between panes.
  for (let i = 0; i < perches.length; i++) {
    let current = perches[i];
    if (!current || current.kind !== 'pane-ribbon') continue;
    let merged = true;
    while (merged) {
      merged = false;
      for (let j = perches.length - 1; j > i; j--) {
        const b = perches[j];
        if (!b || b.kind !== 'pane-ribbon') continue;
        const sameRow = Math.abs(current.y1 - b.y1) <= 2;
        const touching =
          Math.abs(current.x2 - b.x1) <= 4 || Math.abs(b.x2 - current.x1) <= 4;
        if (sameRow && touching) {
          current = {
            ...current,
            x1: Math.min(current.x1, b.x1),
            x2: Math.max(current.x2, b.x2),
            y1: Math.min(current.y1, b.y1),
            y2: Math.min(current.y2, b.y2),
          };
          perches[i] = current;
          perches.splice(j, 1);
          merged = true;
        }
      }
    }
  }

  return { perches, hasTiltedCard };
}
