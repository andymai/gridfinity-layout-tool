import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { layerAboveDialog } from '@/design-system';
import { useMenuKeyboardNav } from './useMenuKeyboardNav';

interface UseAnchoredMenuOptions {
  /** Runs on every close, whichever way it happens: toggle, click outside, Escape or an item. */
  onClose?: () => void;
}

const MIN_SPACE_BELOW_PX = 200;
const GAP_PX = 4;

function placedAt(button: HTMLElement, openAbove: boolean): CSSProperties {
  const rect = button.getBoundingClientRect();
  const spaceBelowPx = window.innerHeight - rect.bottom;
  return {
    position: 'fixed',
    zIndex: layerAboveDialog(button),
    right: window.innerWidth - rect.right,
    maxHeight: Math.max(0, (openAbove ? rect.top : spaceBelowPx) - GAP_PX),
    overflowY: 'auto',
    ...(openAbove
      ? { bottom: window.innerHeight - rect.top + GAP_PX }
      : { top: rect.bottom + GAP_PX }),
  };
}

/**
 * An overflow menu portaled next to its button. The position is fixed so the
 * menu escapes a modal's transform, and it is measured on open rather than
 * tracked, so a scroll while open leaves it where it was.
 */
export function useAnchoredMenu({ onClose }: UseAnchoredMenuOptions = {}) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const close = useCallback(() => {
    setIsOpen(false);
    onCloseRef.current?.();
  }, []);

  const closeToButton = useCallback(() => {
    menuButtonRef.current?.focus();
    close();
  }, [close]);

  const onNavKeyDown = useMenuKeyboardNav({ isOpen, menuRef, onClose: closeToButton });
  const onMenuKeyDown = useCallback(
    (e: ReactKeyboardEvent) => {
      // The menu is outside the modal in the DOM, where the modal's focus trap does not hear Tab.
      if (e.key === 'Tab') {
        e.preventDefault();
        closeToButton();
        return;
      }
      onNavKeyDown(e);
    },
    [closeToButton, onNavKeyDown]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        menuButtonRef.current &&
        !menuButtonRef.current.contains(e.target as Node)
      ) {
        close();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [isOpen, close]);

  // Only the open menu knows its height, so one that has to scroll turns to the larger room here.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const button = menuButtonRef.current;
    if (!isOpen || !menu || !button || menu.scrollHeight <= menu.clientHeight) return;
    const rect = button.getBoundingClientRect();
    if (rect.top > window.innerHeight - rect.bottom) setMenuStyle(placedAt(button, true));
  }, [isOpen]);

  const toggle = useCallback(
    (e: ReactMouseEvent) => {
      e.stopPropagation();
      if (isOpen) {
        close();
        return;
      }
      const button = menuButtonRef.current;
      if (button) {
        const spaceBelowPx = window.innerHeight - button.getBoundingClientRect().bottom;
        setMenuStyle(placedAt(button, spaceBelowPx < MIN_SPACE_BELOW_PX));
      }
      setIsOpen(true);
    },
    [isOpen, close]
  );

  const withClose = useCallback(
    (action: () => void) => (e: ReactMouseEvent) => {
      e.stopPropagation();
      // First, so a field or a dialog that the action opens can take it over.
      if (isOpen) menuButtonRef.current?.focus();
      action();
      close();
    },
    [isOpen, close]
  );

  return {
    isOpen,
    menuStyle,
    menuButtonRef,
    menuRef,
    toggle,
    closeToButton,
    withClose,
    onMenuKeyDown,
  };
}
