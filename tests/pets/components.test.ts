import { afterEach, describe, expect, it, vi } from 'vitest';
import { PET_BADGE_COLORS, PET_BY_ID, PET_LOGICAL_HEIGHT, PET_LOGICAL_WIDTH, PET_SPRITE_SIZE } from '@/lib/pets';
import { collectPerches } from '@/components/pets/collect-perches';
import { renderPetCanvas, renderPetThumbnail } from '@/components/pets/render-pet';
import { readEffectiveTheme, subscribeEffectiveTheme } from '@/components/pets/theme';

type MockElementOpts = {
  tagName?: string;
  attrs?: Record<string, string>;
  rect: { left: number; top: number; right: number; bottom: number };
  style?: Partial<{
    display: string;
    visibility: string;
    opacity: string;
    overflowX: string;
    overflowY: string;
    borderTopLeftRadius: string;
    borderTopRightRadius: string;
    rotate: string;
    transform: string;
  }>;
  disabled?: boolean;
  excludedClosest?: string[];
  parentElement?: MockElement | null;
};

class MockElement {
  tagName: string;
  disabled: boolean;
  parentElement: MockElement | null;
  offsetWidth: number;
  offsetHeight: number;
  attrs: Record<string, string>;
  style: Record<string, string>;
  rectCalls = 0;
  private rect: MockElementOpts['rect'];
  private excludedClosest: Set<string>;

  constructor(opts: MockElementOpts) {
    this.tagName = (opts.tagName ?? 'DIV').toUpperCase();
    this.disabled = Boolean(opts.disabled);
    this.parentElement = opts.parentElement ?? null;
    this.attrs = { ...(opts.attrs ?? {}) };
    this.rect = opts.rect;
    this.offsetWidth = opts.rect.right - opts.rect.left;
    this.offsetHeight = opts.rect.bottom - opts.rect.top;
    this.excludedClosest = new Set(opts.excludedClosest ?? []);
    this.style = {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      overflowX: 'visible',
      overflowY: 'visible',
      borderTopLeftRadius: '0px',
      borderTopRightRadius: '0px',
      rotate: 'none',
      transform: 'none',
      ...opts.style,
    };
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }

  closest(selector: string): MockElement | null {
    for (const part of selector.split(',')) {
      const token = part.trim();
      if (this.excludedClosest.has(token)) return this;
    }
    return null;
  }

  getBoundingClientRect() {
    this.rectCalls += 1;
    return {
      left: this.rect.left,
      top: this.rect.top,
      right: this.rect.right,
      bottom: this.rect.bottom,
      width: this.rect.right - this.rect.left,
      height: this.rect.bottom - this.rect.top,
    };
  }
}

function createMockCanvas() {
  const fillCalls: Array<{ x: number; y: number; w: number; h: number; fillStyle: string }> = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      fillCalls.push({ x, y, w, h, fillStyle: ctx.fillStyle });
    }),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;
  return { canvas, ctx, fillCalls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('collectPerches', () => {
  it('assigns stable WeakMap IDs even when sibling landmarks shift order', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const cardA = new MockElement({
      attrs: { 'data-pet-perch': 'card' },
      rect: { left: 100, top: 100, right: 400, bottom: 260 },
      parentElement: body,
    });
    const cardB = new MockElement({
      attrs: { 'data-pet-perch': 'card' },
      rect: { left: 500, top: 100, right: 800, bottom: 260 },
      parentElement: body,
    });

    let currentLandmarks = [cardA, cardB];
    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) => (sel === '[data-pet-perch]' ? currentLandmarks : []),
    });
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.style);

    const first = collectPerches().perches;
    expect(first).toHaveLength(2);
    const idA = first[0]!.id;
    const idB = first[1]!.id;
    expect(idA).not.toBe(idB);

    // Prepend a new card — existing card IDs must remain identical.
    const cardNew = new MockElement({
      attrs: { 'data-pet-perch': 'card' },
      rect: { left: 20, top: 100, right: 80, bottom: 200 },
      parentElement: body,
    });
    currentLandmarks = [cardNew, cardA, cardB];
    const second = collectPerches().perches;
    expect(second).toHaveLength(3);
    expect(second[1]!.id).toBe(idA);
    expect(second[2]!.id).toBe(idB);
  });

  it('merges collinear bar and bar-side landmarks and supports rim-bottom', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const barSide = new MockElement({
      attrs: { 'data-pet-perch': 'bar-side' },
      rect: { left: 0, top: 700, right: 260, bottom: 760 },
      parentElement: body,
    });
    const bar = new MockElement({
      attrs: { 'data-pet-perch': 'bar' },
      rect: { left: 260, top: 701, right: 1200, bottom: 760 },
      parentElement: body,
    });
    const rim = new MockElement({
      attrs: { 'data-pet-perch': 'rim-bottom' },
      rect: { left: 300, top: 400, right: 900, bottom: 520 },
      parentElement: body,
    });

    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) =>
        sel === '[data-pet-perch]' ? [barSide, bar, rim] : [],
    });
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.style);

    const { perches } = collectPerches();
    expect(perches).toHaveLength(2);
    const merged = perches.find((p) => p.kind === 'bar')!;
    expect(merged.x1).toBe(0);
    expect(merged.x2).toBe(1200);
    expect(merged.y1).toBe(700);
    const rimPerch = perches.find((p) => p.kind === 'rim-bottom')!;
    expect(rimPerch.y1).toBe(520);
    expect(rimPerch.y2).toBe(520);
  });

  it('collects the bottom edge of the top workspace ribbon even when its top is at y=0', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const topRibbon = new MockElement({
      tagName: 'HEADER',
      attrs: { 'data-pet-perch': 'ribbon' },
      rect: { left: 264, top: 0, right: 1200, bottom: 56 },
      parentElement: body,
    });

    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) => (sel === '[data-pet-perch]' ? [topRibbon] : []),
    });
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.style);

    const { perches } = collectPerches();
    expect(perches).toHaveLength(1);
    expect(perches[0]!.kind).toBe('ribbon');
    expect(perches[0]!.x1).toBe(264);
    expect(perches[0]!.x2).toBe(1200);
    expect(perches[0]!.y1).toBe(56);
    expect(perches[0]!.y2).toBe(56);
  });

  it('skips ancestor style reads for card-tilted and skips rect reads for disallowed fallback elements', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const clippedParent = new MockElement({
      rect: { left: 0, top: 0, right: 1200, bottom: 800 },
      style: { overflowX: 'hidden', overflowY: 'hidden' },
      parentElement: body,
    });
    const tilted = new MockElement({
      attrs: { 'data-pet-perch': 'card-tilted' },
      rect: { left: 200, top: 200, right: 520, bottom: 360 },
      style: { rotate: '-1.4deg' },
      parentElement: clippedParent,
    });
    const disabledBtn = new MockElement({
      tagName: 'BUTTON',
      disabled: true,
      rect: { left: 100, top: 100, right: 200, bottom: 140 },
      parentElement: body,
    });
    const narrowBtn = new MockElement({
      tagName: 'BUTTON',
      rect: { left: 100, top: 100, right: 130, bottom: 140 },
      parentElement: body,
    });
    const goodBtn = new MockElement({
      tagName: 'BUTTON',
      rect: { left: 100, top: 150, right: 220, bottom: 190 },
      parentElement: body,
    });
    const headerBtn = new MockElement({
      tagName: 'BUTTON',
      rect: { left: 100, top: 40, right: 220, bottom: 80 },
      excludedClosest: ['.site-header'],
      parentElement: body,
    });

    const getStyle = vi.fn((el: MockElement) => el.style);
    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) =>
        sel === '[data-pet-perch]'
          ? [tilted]
          : [disabledBtn, narrowBtn, goodBtn, headerBtn],
    });
    vi.stubGlobal('getComputedStyle', getStyle);

    const { perches, hasTiltedCard } = collectPerches();
    expect(hasTiltedCard).toBe(true);
    expect(perches.map((p) => p.kind)).toEqual(['card-tilted', 'auto']);
    expect(getStyle).not.toHaveBeenCalledWith(clippedParent);
    expect(disabledBtn.rectCalls).toBe(0);
    expect(goodBtn.rectCalls).toBe(1);
    expect(narrowBtn.rectCalls).toBe(1);
    expect(headerBtn.rectCalls).toBe(0);
  });

  it('merges collinear pane-ribbon segments and excludes borderless fallback buttons inside tri-pane panels', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const srcRibbon = new MockElement({
      attrs: { 'data-pet-perch': 'pane-ribbon' },
      rect: { left: 60, top: 56, right: 360, bottom: 100 },
      parentElement: body,
    });
    const briefRibbon = new MockElement({
      attrs: { 'data-pet-perch': 'pane-ribbon' },
      rect: { left: 361, top: 56, right: 780, bottom: 100 },
      parentElement: body,
    });
    const qRibbon = new MockElement({
      attrs: { 'data-pet-perch': 'pane-ribbon' },
      rect: { left: 781, top: 56, right: 1200, bottom: 100 },
      parentElement: body,
    });
    const updateBtn = new MockElement({
      tagName: 'BUTTON',
      attrs: { 'data-pet-perch': 'cta' },
      rect: { left: 1040, top: 740, right: 1180, bottom: 772 },
      parentElement: body,
    });
    const interiorBtn = new MockElement({
      tagName: 'BUTTON',
      rect: { left: 400, top: 300, right: 560, bottom: 330 },
      excludedClosest: ['#pane-panel-brief'],
      parentElement: body,
    });

    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) =>
        sel === '[data-pet-perch]'
          ? [srcRibbon, briefRibbon, qRibbon, updateBtn]
          : [interiorBtn],
    });
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.style);

    const { perches } = collectPerches();
    expect(perches).toHaveLength(2);
    const mergedRibbon = perches.find((p) => p.kind === 'pane-ribbon')!;
    expect(mergedRibbon.x1).toBe(60);
    expect(mergedRibbon.x2).toBe(1200);
    expect(mergedRibbon.y1).toBe(56);
    expect(perches.find((p) => p.kind === 'cta')).toBeDefined();
    expect(interiorBtn.rectCalls).toBe(0);
  });

  it('collects disabled data-pet-perch="cta" buttons and bottom-edge rim-bottom composer perches', () => {
    const body = new MockElement({ tagName: 'BODY', rect: { left: 0, top: 0, right: 1200, bottom: 800 } });
    const disabledUpdateBtn = new MockElement({
      tagName: 'BUTTON',
      disabled: true,
      attrs: { 'data-pet-perch': 'cta' },
      rect: { left: 1040, top: 740, right: 1180, bottom: 772 },
      parentElement: body,
    });
    const composerBottom = new MockElement({
      attrs: { 'data-pet-perch': 'rim-bottom' },
      rect: { left: 790, top: 690, right: 1184, bottom: 788 },
      parentElement: body,
    });
    const disabledFallbackBtn = new MockElement({
      tagName: 'BUTTON',
      disabled: true,
      rect: { left: 100, top: 100, right: 220, bottom: 140 },
      parentElement: body,
    });

    vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 800 });
    vi.stubGlobal('document', {
      body,
      documentElement: body,
      getAnimations: () => [],
      querySelectorAll: (sel: string) =>
        sel === '[data-pet-perch]'
          ? [disabledUpdateBtn, composerBottom]
          : [disabledFallbackBtn],
    });
    vi.stubGlobal('getComputedStyle', (el: MockElement) => el.style);

    const { perches } = collectPerches();
    expect(perches).toHaveLength(2);
    expect(perches.find((p) => p.kind === 'cta')).toBeDefined();
    const rim = perches.find((p) => p.kind === 'rim-bottom')!;
    expect(rim.y1).toBe(788);
    expect(rim.y2).toBe(788);
    expect(disabledFallbackBtn.rectCalls).toBe(0);
  });
});

describe('renderPetCanvas & renderPetThumbnail', () => {
  it('sizes canvases, draws sprite rows, and gates alert sweatdrop on idle pose', () => {
    const pet = PET_BY_ID.miso;
    const idleAlert = createMockCanvas();
    renderPetCanvas(idleAlert.canvas, pet, {
      poseKey: 'idle',
      overlay: 'alert',
      showSweat: true,
      theme: 'light',
      scale: 2,
      reducedMotion: true,
    });
    expect(idleAlert.canvas.width).toBe(PET_LOGICAL_WIDTH * 2);
    expect(idleAlert.canvas.height).toBe(PET_LOGICAL_HEIGHT * 2);
    expect(
      idleAlert.fillCalls.some((c) => c.fillStyle === PET_BADGE_COLORS.light.sweat),
    ).toBe(true);

    const altAlert = createMockCanvas();
    renderPetCanvas(altAlert.canvas, pet, {
      poseKey: 'alt',
      overlay: 'alert',
      showSweat: true,
      theme: 'light',
      scale: 2,
      reducedMotion: true,
    });
    expect(
      altAlert.fillCalls.some((c) => c.fillStyle === PET_BADGE_COLORS.light.sweat),
    ).toBe(false);

    const thumb = createMockCanvas();
    renderPetThumbnail(thumb.canvas, pet, 'dark', 2);
    expect(thumb.canvas.width).toBe(PET_SPRITE_SIZE * 2);
    expect(thumb.canvas.height).toBe(PET_SPRITE_SIZE * 2);
    expect(thumb.fillCalls.length).toBeGreaterThan(50);
  });
});

describe('theme helpers', () => {
  it('reads explicit meta color-scheme and falls back to matchMedia, then cleans up observers', () => {
    let metaContent = 'light';
    const meta = { content: metaContent };
    const removeListener = vi.fn();
    const addListener = vi.fn();
    const disconnect = vi.fn();
    const observe = vi.fn();

    class FakeMutationObserver {
      constructor(public cb: () => void) {}
      observe = observe;
      disconnect = disconnect;
    }

    vi.stubGlobal('MutationObserver', FakeMutationObserver);
    vi.stubGlobal('document', {
      querySelector: () => meta,
    });
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: true,
        addEventListener: addListener,
        removeEventListener: removeListener,
      }),
    });

    expect(readEffectiveTheme()).toBe('light');
    meta.content = 'dark';
    expect(readEffectiveTheme()).toBe('dark');
    meta.content = 'light dark';
    expect(readEffectiveTheme()).toBe('dark');

    const onChange = vi.fn();
    const unsub = subscribeEffectiveTheme(onChange);
    expect(addListener).toHaveBeenCalledWith('change', onChange);
    expect(observe).toHaveBeenCalledWith(meta, {
      attributes: true,
      attributeFilter: ['content'],
    });
    unsub();
    expect(removeListener).toHaveBeenCalledWith('change', onChange);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
