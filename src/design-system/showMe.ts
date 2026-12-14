import { useEffect, useRef, type RefObject } from 'react';

/**
 * Marks the visible label of a control, so that Ask AI can point at the
 * control that an answer names. `group` heads a set of controls, `row` is one
 * control, and `more` is a fold of extra controls.
 */
export const SHOW_LABEL_ATTR = 'data-show-label';
export const SHOW_KIND_ATTR = 'data-show-kind';

export type ShowKind = 'group' | 'row' | 'more';

export function showLabelProps(label: string, kind: ShowKind): Record<string, string> {
  return { [SHOW_LABEL_ATTR]: label, [SHOW_KIND_ATTR]: kind };
}

/**
 * Marks the region that a fold makes `inert` or `hidden` while closed. A
 * control under a closed region without this mark has no fold to open it.
 */
export const SHOW_FOLD_ATTR = 'data-show-fold';
export const showFoldProps = { 'data-show-fold': '' } as const;

/**
 * Sent on a control to open each fold around it. It bubbles, so each fold
 * hears it from its own header or content, and needs no list of its controls.
 */
export const REVEAL_EVENT = 'show-me:reveal';

export function revealControl(element: Element): void {
  element.dispatchEvent(new Event(REVEAL_EVENT, { bubbles: true }));
}

/** Calls `open` when a reveal comes from inside `rootRef`. */
export function useRevealWithin(rootRef: RefObject<HTMLElement | null>, open: () => void): void {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  // No dependency list: a root that mounts later, such as a panel that a
  // parent renders only in some states, still gets its listener.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const handler = (): void => openRef.current();
    root.addEventListener(REVEAL_EVENT, handler);
    return () => root.removeEventListener(REVEAL_EVENT, handler);
  });
}
