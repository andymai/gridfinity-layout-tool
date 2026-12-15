import type { FirstVisitChoice } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';

const FLIGHT_MS = 520;
const CONTENT_FADE_MS = 150;
const LANDING_MS = 180;
const GLOW_MS = 1500;
const TAB_WAIT_MS = 2000;
const SETTLE_MAX_MS = 600;
const SMOOTH_FRAME_MS = 34;
const SMOOTH_FRAMES = 6;
const FRAMES = 24;
const GLOW_CLASS = 'tool-switcher-glow';

/** The card's own colour matches the layout grid behind it, so it needs a tint to be seen. */
const TINT = {
  backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, var(--color-surface-elevated))',
  borderColor: 'var(--color-accent)',
};

const TOOL_FOR_CHOICE: Partial<Record<FirstVisitChoice, string>> = {
  layout: 'planner',
  bin: 'designer',
  baseplate: 'baseplate',
};

function targetSelector(choice: FirstVisitChoice): string {
  const tool = TOOL_FOR_CHOICE[choice];
  return tool === undefined ? '[data-tool-switcher]' : `[data-tool-switcher] [data-tool="${tool}"]`;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

interface Scale {
  readonly x: number;
  readonly y: number;
}

interface Pose {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly shrink: number;
}

const centerX = (r: DOMRect): number => r.x + r.width / 2;
const centerY = (r: DOMRect): number => r.y + r.height / 2;

/** The card shrinks ahead of its travel, and rises ahead of its slide, so the path bends. */
function cardPose(from: DOMRect, to: DOMRect, t: number): Pose {
  const shrink = easeInOut(Math.min(1, t * 1.4));
  return {
    cx: lerp(centerX(from), centerX(to), easeInOut(t)),
    cy: lerp(centerY(from), centerY(to), lerp(easeInOut(t), easeOut(t), 0.35)),
    width: lerp(from.width, to.width, shrink),
    height: lerp(from.height, to.height, shrink),
    shrink,
  };
}

function keyframes(
  own: DOMRect,
  at: (t: number) => { cx: number; cy: number; scale: Scale }
): Keyframe[] {
  return Array.from({ length: FRAMES + 1 }, (_, i) => {
    const t = i / FRAMES;
    const { cx, cy, scale } = at(t);
    return {
      offset: t,
      transform: `translate(${cx - centerX(own)}px, ${cy - centerY(own)}px) scale(${scale.x}, ${scale.y})`,
    };
  });
}

/** Keeps the glyph at its own place inside the card, so it never leaves the card's edge. */
function glyphFrames(card: DOMRect, tab: DOMRect, glyph: DOMRect, tabGlyph: DOMRect): Keyframe[] {
  const startX = (centerX(glyph) - centerX(card)) / card.width;
  const startY = (centerY(glyph) - centerY(card)) / card.height;
  const endX = (centerX(tabGlyph) - centerX(tab)) / tab.width;
  const endY = (centerY(tabGlyph) - centerY(tab)) / tab.height;
  return keyframes(glyph, (t) => {
    const pose = cardPose(card, tab, t);
    const size = lerp(1, tabGlyph.width / glyph.width, pose.shrink);
    return {
      cx: pose.cx + lerp(startX, endX, pose.shrink) * pose.width,
      cy: pose.cy + lerp(startY, endY, pose.shrink) * pose.height,
      scale: { x: size, y: size },
    };
  });
}

interface Landing {
  readonly rect: DOMRect;
  readonly radius: number;
  readonly glyph: DOMRect | null;
}

function measureLanding(target: HTMLElement): Landing {
  return {
    rect: target.getBoundingClientRect(),
    radius: parseFloat(getComputedStyle(target).borderTopLeftRadius),
    glyph: target.querySelector('svg')?.getBoundingClientRect() ?? null,
  };
}

/** The app's own Reduce motion only sets an attribute, and CSS cannot stop `animate()`. */
function motionReduced(): boolean {
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reduceMotion === 'true'
  );
}

function pin(el: HTMLElement | SVGElement, rect: DOMRect, zIndex: number): void {
  Object.assign(el.style, {
    position: 'fixed',
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    maxWidth: 'none',
    maxHeight: 'none',
    margin: '0',
    zIndex: String(zIndex),
    pointerEvents: 'none',
    animation: 'none',
    transition: 'none',
    willChange: 'transform, opacity',
  });
  el.removeAttribute('role');
  el.removeAttribute('aria-labelledby');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('inert', '');
}

function fadeAway(layers: readonly Element[], duration: number): void {
  for (const el of layers) {
    el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration,
      fill: 'forwards',
      easing: 'ease-out',
    }).onfinish = () => el.remove();
  }
}

/** Each page mounts its own switcher, so the tab counts only once its own page marks it current. */
function findShown(selector: string): HTMLElement | null {
  const target = document.querySelector<HTMLElement>(selector);
  const isTab = target?.getAttribute('role') === 'tab';
  return isTab && target.getAttribute('aria-selected') !== 'true' ? null : target;
}

function glowWhenShown(selector: string): void {
  const deadline = performance.now() + TAB_WAIT_MS;
  const attempt = (): void => {
    const target = findShown(selector);
    if (target) {
      target.classList.add(GLOW_CLASS);
      window.setTimeout(() => target.classList.remove(GLOW_CLASS), GLOW_MS);
    } else if (performance.now() < deadline) {
      requestAnimationFrame(attempt);
    }
  };
  attempt();
}

/** Mounting a page drops frames. A flight that starts before it ends looks like a jump. */
function whenSettled(selector: string, start: () => void): void {
  const began = performance.now();
  let last = began;
  let smooth = 0;
  const tick = (now: number): void => {
    smooth = findShown(selector) && now - last < SMOOTH_FRAME_MS ? smooth + 1 : 0;
    last = now;
    if (smooth >= SMOOTH_FRAMES || now - began > SETTLE_MAX_MS) start();
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Shrinks the first-visit card into the tool tab that the choice belongs to, so
 * a new maker sees where to switch tools. The copies live on the body because
 * the 3D view clips the card and the choice can unmount the whole page. Call it
 * before the state change that removes the card.
 */
export function sendChooserToSwitcher(choice: FirstVisitChoice): void {
  const card = document.querySelector<HTMLElement>('[data-chooser-card]');
  if (!card) return;
  const selector = targetSelector(choice);
  const target = document.querySelector<HTMLElement>(selector);
  if (!target || typeof card.animate !== 'function' || motionReduced()) {
    if (choice !== 'edited') glowWhenShown(selector);
    return;
  }

  const from = card.getBoundingClientRect();
  const content = card.cloneNode(true) as HTMLElement;
  content.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  const shell = card.cloneNode(false) as HTMLElement;
  pin(shell, from, 1000);
  pin(content, from, 1001);
  document.body.append(shell, content);

  Object.assign(content.style, {
    background: 'none',
    borderColor: 'transparent',
    boxShadow: 'none',
  });

  if (choice === 'edited') {
    fadeAway([shell, content], CONTENT_FADE_MS);
    return;
  }

  const row = card.querySelector<HTMLElement>(`[data-chooser-choice="${choice}"]`);
  const rowCopy = content.querySelector<HTMLElement>(`[data-chooser-choice="${choice}"]`);
  if (row && rowCopy) {
    const { backgroundColor, borderColor } = getComputedStyle(row);
    Object.assign(rowCopy.style, { backgroundColor, borderColor });
  }

  const departure = measureLanding(target);
  const layers: (HTMLElement | SVGElement)[] = [shell];
  const launches: ((landing: Landing) => void)[] = [];
  const timing: KeyframeAnimationOptions = { duration: FLIGHT_MS, fill: 'forwards' };

  const glyph = row?.querySelector<SVGElement>('svg');
  if (glyph && departure.glyph && target.getAttribute('role') === 'tab') {
    const glyphFrom = glyph.getBoundingClientRect();
    const copy = glyph.cloneNode(true) as SVGElement;
    copy.style.color = getComputedStyle(glyph).color;
    pin(copy, glyphFrom, 1002);
    document.body.append(copy);
    rowCopy?.querySelector('svg')?.setAttribute('visibility', 'hidden');
    layers.push(copy);
    launches.push(({ rect, glyph: glyphTo }) => {
      if (glyphTo) copy.animate(glyphFrames(from, rect, glyphFrom, glyphTo), timing);
    });
  }

  whenSettled(selector, () => {
    // The new page can place its switcher elsewhere, so measure the tab again.
    const shown = findShown(selector);
    const landing = shown ? measureLanding(shown) : departure;
    const { rect: to, radius } = landing;
    const scale = { x: to.width / from.width, y: to.height / from.height };
    launches.forEach((launch) => launch(landing));
    content.animate(
      keyframes(from, (t) => {
        const { cx, cy, width } = cardPose(from, to, t);
        return { cx, cy, scale: { x: width / from.width, y: width / from.width } };
      }),
      timing
    );
    fadeAway([content], CONTENT_FADE_MS);
    shell.animate([{}, { ...TINT, offset: 0.6 }, TINT], timing);
    shell.animate([{}, { borderRadius: `${radius / scale.x}px / ${radius / scale.y}px` }], {
      ...timing,
      easing: 'ease-in',
    });
    shell.animate(
      keyframes(from, (t) => {
        const { cx, cy, width, height } = cardPose(from, to, t);
        return { cx, cy, scale: { x: width / from.width, y: height / from.height } };
      }),
      timing
    ).onfinish = () => {
      glowWhenShown(selector);
      fadeAway(layers, LANDING_MS);
    };
  });
}
