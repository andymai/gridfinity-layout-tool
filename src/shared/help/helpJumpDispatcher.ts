/**
 * Routes a help-entry deep-link to the right surface, awaits the destination
 * DOM node, then focuses + pulses it.
 *
 * Each surface (Sidebar, SettingsModal, BinDesigner, ...) listens for
 * `help-jump:<surface>` window events and handles its own "open + expand
 * sections" logic. This module just fires the event and watches the DOM —
 * it does not import feature stores, keeping coupling unidirectional.
 */

import type { HelpTarget } from './helpEntry';

const PULSE_CLASS = 'help-target-pulse';
const PULSE_DURATION_MS = 1500;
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

export function findFocusTarget(el: HTMLElement): HTMLElement {
  // The marker often wraps the control (e.g., a div around <PrintBedInput>),
  // so look inside before walking outward.
  const focusables = [...el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
  const descendant =
    el.querySelector<HTMLElement>(`[${HELP_FOCUS_ATTR}]`) ??
    focusables.find((node) => !isAside(node)) ??
    focusables.at(0);
  if (descendant) return descendant;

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

/**
 * Dispatches the surface-open event, awaits the destination control, then
 * scrolls + focuses + applies a transient pulse class. Idempotent: opening an
 * already-open surface is a no-op at the surface handler level.
 */
export async function jumpToHelpTarget(target: HelpTarget): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  window.dispatchEvent(helpJumpEvent(target.surface, { controlId: target.controlId }));
  window.dispatchEvent(
    new CustomEvent(HELP_JUMP_ANY_EVENT, { detail: { controlId: target.controlId } })
  );

  const selector = `[${HELP_TARGET_ATTR}="${CSS.escape(target.controlId)}"]`;
  const element = await waitForElement(selector);
  if (!element) return false;
  pointAt(element);
  return true;
}

export function pointAt(element: HTMLElement, focus: HTMLElement = findFocusTarget(element)): void {
  element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  focus.focus({ preventScroll: true });

  element.classList.remove(PULSE_CLASS);
  // Force reflow so the animation re-triggers on rapid successive jumps.
  void element.offsetWidth;
  element.classList.add(PULSE_CLASS);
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
