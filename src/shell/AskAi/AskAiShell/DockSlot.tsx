import { useLayoutEffect, useRef } from 'react';

const KEEP_SCROLL = '[data-keep-scroll]';
// The element that had the focus inside a panel when its slot let it go.
const keptFocus = new WeakMap<HTMLElement, HTMLElement>();

export interface DockSlotProps {
  /** The element that the panel renders into, once for every tool. */
  readonly dock: HTMLElement;
  /** The side sheet takes no room in the row: it lies over the work area's right edge. */
  readonly side: boolean;
}

/**
 * Where a page puts the desktop panel. The slot only moves the panel's
 * element in, so the chat keeps its state as the reader moves between tools.
 * A moved element loses its scroll offsets, so the slot carries them across.
 */
export function DockSlot({ dock, side }: DockSlotProps) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    el.appendChild(dock);
    for (const scroller of dock.querySelectorAll<HTMLElement>(KEEP_SCROLL)) {
      scroller.scrollTop = Number(scroller.dataset.scrollTop ?? 0);
    }
    const focused = keptFocus.get(dock);
    keptFocus.delete(dock);
    if (focused && dock.contains(focused)) focused.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && dock.contains(active)) keptFocus.set(dock, active);
      for (const scroller of dock.querySelectorAll<HTMLElement>(KEEP_SCROLL)) {
        scroller.dataset.scrollTop = String(scroller.scrollTop);
      }
      dock.remove();
    };
  }, [dock]);
  return <div ref={host} className={side ? 'relative w-0 flex-none' : 'flex flex-none'} />;
}
