/**
 * Routes a help-entry deep-link to the right surface, awaits the destination
 * DOM node, then focuses + pulses it.
 *
 * Each surface (Sidebar, SettingsModal, BinDesigner, ...) listens for
 * `help-jump:<surface>` window events and handles its own "open + expand
 * sections" logic. This module just fires the event and watches the DOM —
 * it does not import feature stores, keeping coupling unidirectional.
 */

import type { HelpRoute, HelpTarget } from './helpEntry';

const PULSE_CLASS = 'help-target-pulse';
const PULSE_DURATION_MS = 1600;
const DEFAULT_TIMEOUT_MS = 2000;

export const HELP_JUMP_EVENT_PREFIX = 'help-jump:';
export const HELP_TARGET_ATTR = 'data-help-target';
// Inside a target, the element that takes focus when it is not the first
// focusable one: a row whose info dot or menu precedes its switch.
export const HELP_FOCUS_ATTR = 'data-help-focus';
// A focusable beside a control that is never the control, such as an info dot.
export const HELP_ASIDE_ATTR = 'data-help-aside';

/**
 * Fired alongside every surface event so disclosure components can open
 * themselves when the target control is one of their descendants, without
 * knowing which surface routed the jump.
 */
export const HELP_JUMP_ANY_EVENT = 'help-jump:any';

export interface HelpJumpEventDetail {
  controlId: string;
  /** Whether the keyboard goes to the control. */
  focus?: boolean;
  opensPanel?: boolean;
  opensFolds?: boolean;
}

function helpJumpEvent(surface: string, detail: HelpJumpEventDetail): CustomEvent {
  return new CustomEvent(`${HELP_JUMP_EVENT_PREFIX}${surface}`, { detail });
}

const FOCUSABLE_SELECTOR =
  'button, input, select, textarea, a[href], [role="button"], [tabindex]:not([tabindex="-1"])';

export function isFocusable(el: Element): boolean {
  return el.matches(FOCUSABLE_SELECTOR);
}

export function isAside(el: Element): boolean {
  return el.closest(`[${HELP_ASIDE_ATTR}]`) !== null;
}

/** Whether a marker is that of a target inside `el`, which says nothing about `el`. */
function belongsWithin(marker: Element, el: Element): boolean {
  const holder = marker.hasAttribute(HELP_TARGET_ATTR) ? marker.parentElement : marker;
  const owner = holder?.closest(`[${HELP_TARGET_ATTR}]`);
  return owner instanceof Element && owner !== el && el.contains(owner);
}

/** What takes the keyboard in a marker that wraps it: a field, rather than the button that steps it. */
function focusableIn(marker: HTMLElement): HTMLElement {
  if (isFocusable(marker)) return marker;
  const live = [...marker.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (node) => !node.matches(':disabled')
  );
  const field = live.find((node) => node.matches('input'));
  if (field || marker.hasAttribute('tabindex')) return field ?? marker;
  return live.find((node) => !isAside(node)) ?? marker;
}

export function findFocusTarget(el: HTMLElement): HTMLElement {
  // The marker often wraps the control (e.g., a div around <PrintBedInput>),
  // so look inside before walking outward.
  const markers = [...el.querySelectorAll<HTMLElement>(`[${HELP_FOCUS_ATTR}]`)];
  const focusables = [...el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
  const descendant =
    markers.find((node) => !belongsWithin(node, el)) ??
    focusables.find((node) => !isAside(node)) ??
    focusables.at(0);
  if (descendant) return focusableIn(descendant);

  // Fall back to el itself when the marker IS the control (e.g., a tabIndex=0
  // div with role=checkbox), then walk up if neither matches.
  let cursor: HTMLElement | null = el;
  while (cursor) {
    if (cursor.matches(FOCUSABLE_SELECTOR)) return cursor;
    cursor = cursor.parentElement;
  }
  return el;
}

/**
 * A target is "ready to highlight" only when it's both in the DOM AND not
 * inside an `inert` or `hidden` ancestor. StickyGroupHeader (and other
 * collapsibles) marks collapsed regions with `inert` while keeping their
 * children in the DOM, and a side panel behind its rail keeps them `hidden`.
 * Scrolling/focusing/pulsing there leaves the user staring at nothing. We wait
 * until the region shows.
 */
function isTargetReady(el: HTMLElement): boolean {
  return !el.closest('[inert], [hidden]');
}

function waitForElement(
  selector: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<HTMLElement | null> {
  const existing = document.querySelector<HTMLElement>(selector);
  if (existing && isTargetReady(existing)) return Promise.resolve(existing);

  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const found = document.querySelector<HTMLElement>(selector);
      if (found && isTargetReady(found)) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(found);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'hidden'],
    });

    const timer = window.setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeoutMs);
  });
}

const readyTools = new Map<HelpRoute, number>();
const readyWaiters = new Map<HelpRoute, Set<() => void>>();

/**
 * Marks a tool's panel as mounted until the returned stop. Call it from the
 * panel's root: React runs a parent's effects after its children's, so the
 * jump listeners inside the panel are in place when it runs.
 */
export function markJumpReady(tool: HelpRoute): () => void {
  readyTools.set(tool, (readyTools.get(tool) ?? 0) + 1);
  const waiters = readyWaiters.get(tool);
  readyWaiters.delete(tool);
  for (const wake of waiters ?? []) wake();
  return () => readyTools.set(tool, Math.max(0, (readyTools.get(tool) ?? 0) - 1));
}

/**
 * Resolves true once the panel of a tool listens for jumps, or false after
 * the timeout. A jump event sent before then reaches no listener.
 */
export function whenJumpReady(tool: HelpRoute, timeoutMs = 8000): Promise<boolean> {
  if ((readyTools.get(tool) ?? 0) > 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const waiters = readyWaiters.get(tool) ?? new Set<() => void>();
    readyWaiters.set(tool, waiters);
    const wake = (): void => {
      window.clearTimeout(timer);
      resolve(true);
    };
    waiters.add(wake);
    const timer = window.setTimeout(() => {
      waiters.delete(wake);
      resolve(false);
    }, timeoutMs);
  });
}

export interface JumpOptions {
  /** False leaves the keyboard focus where it is. */
  readonly focus?: boolean;
  /** False only follows along: settings that gave their place to a dock stay behind their rail. */
  readonly opensPanel?: boolean;
  /** False opens only the folds around the control, and leaves those inside a section closed. */
  readonly opensFolds?: boolean;
  /** Asked once the control shows. True opens the way to it and points at nothing. */
  readonly passesOver?: () => boolean;
  /** Drops a jump that is still waiting for its control. */
  readonly signal?: AbortSignal;
}

/**
 * Dispatches the surface-open event, awaits the destination control, then
 * scrolls + focuses + applies a transient pulse class. Idempotent: opening an
 * already-open surface is a no-op at the surface handler level.
 */
export async function jumpToHelpTarget(
  target: HelpTarget,
  { focus = true, opensPanel = true, opensFolds = true, passesOver, signal }: JumpOptions = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  window.dispatchEvent(helpJumpEvent(target.surface, { controlId: target.controlId }));
  window.dispatchEvent(
    new CustomEvent(HELP_JUMP_ANY_EVENT, {
      detail: { controlId: target.controlId, focus, opensPanel, opensFolds },
    })
  );

  const selector = `[${HELP_TARGET_ATTR}="${CSS.escape(target.controlId)}"]`;
  const element = await waitForElement(selector);
  if (!element || signal?.aborted) return false;
  if (!passesOver?.()) pointAt(element, focus ? undefined : null);
  return true;
}

function viewOf(element: HTMLElement): { readonly top: number; readonly bottom: number } {
  const page = { top: 0, bottom: window.innerHeight };
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(node).overflowY)) continue;
    const { top, bottom } = node.getBoundingClientRect();
    return { top: Math.max(top, page.top), bottom: Math.min(bottom, page.bottom) };
  }
  return page;
}

/** Where to scroll to, or null for a control that shows already. */
function scrollBlock(element: HTMLElement): 'start' | 'center' | null {
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(element);
  const view = viewOf(element);
  // Half a pixel, because a panel can stop between two.
  const top = view.top + (parseFloat(scrollMarginTop) || 0) - 0.5;
  const bottom = view.bottom - (parseFloat(scrollMarginBottom) || 0) + 0.5;
  const box = element.getBoundingClientRect();
  if (box.height === 0) return 'center';
  if (box.height <= bottom - top) return box.top >= top && box.bottom <= bottom ? null : 'center';
  return box.top >= top && box.top <= (top + bottom) / 2 ? null : 'start';
}

/** `focus` is null where the keyboard has to stay where it is. */
export function pointAt(
  element: HTMLElement,
  focus: HTMLElement | null = findFocusTarget(element)
): void {
  // The app's own Reduce motion sets an attribute, and CSS can't stop a scroll from here.
  const still =
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reduceMotion === 'true';
  element.classList.remove(PULSE_CLASS);
  // Force reflow so the animation re-triggers on rapid successive jumps.
  void element.offsetWidth;
  // Ahead of the scroll, which its margins keep clear of the stuck headings.
  element.classList.add(PULSE_CLASS);
  const block = scrollBlock(element);
  if (block) element.scrollIntoView({ block, behavior: still ? 'auto' : 'smooth' });
  focus?.focus({ preventScroll: true });
  window.setTimeout(() => element.classList.remove(PULSE_CLASS), PULSE_DURATION_MS);
}

export function waitUntilShown(
  element: HTMLElement,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<boolean> {
  const shown = (): boolean => element.isConnected && isTargetReady(element);
  if (shown()) return Promise.resolve(true);

  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!shown()) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(true);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'hidden'],
    });

    const timer = window.setTimeout(() => {
      observer.disconnect();
      resolve(false);
    }, timeoutMs);
  });
}

export function helpJumpEventName(surface: string): string {
  return `${HELP_JUMP_EVENT_PREFIX}${surface}`;
}
