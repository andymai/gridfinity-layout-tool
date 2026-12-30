import { useLayoutEffect, type RefObject } from 'react';

const VIEWPORT_MARGIN = 8;

interface UseClampedMenuPositionOptions {
  /** Whether the menu is currently rendered. */
  isOpen: boolean;
  /** Wanted left edge in CSS pixels, relative to the window. */
  x: number;
  /** Wanted top edge in CSS pixels, relative to the window. */
  y: number;
  /** The menu element. It must have `position: fixed`. */
  menuRef: RefObject<HTMLElement | null>;
}

/**
 * Keeps a menu that opens at the pointer inside the window, with a margin of 8 px.
 *
 * Side effect: writes `left` and `top` to the element's style before the browser
 * paints, and again when the menu or the window changes size. Returns nothing, and
 * removes its observer and listener when the menu closes or unmounts.
 *
 * The caller renders `left: x` and `top: y`, and limits the size of the menu to
 * the window less both margins, with a scroll: this hook only moves the menu.
 */
export function useClampedMenuPosition({ isOpen, x, y, menuRef }: UseClampedMenuPositionOptions) {
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!isOpen || !menu) return;

    const clamp = () => {
      const rect = menu.getBoundingClientRect();
      const maxLeft = window.innerWidth - rect.width - VIEWPORT_MARGIN;
      const maxTop = window.innerHeight - rect.height - VIEWPORT_MARGIN;
      menu.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft))}px`;
      menu.style.top = `${Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop))}px`;
    };

    clamp();
    const observer = new ResizeObserver(clamp);
    observer.observe(menu);
    window.addEventListener('resize', clamp);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', clamp);
    };
  }, [isOpen, x, y, menuRef]);
}
