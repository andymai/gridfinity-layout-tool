import { useEffect, useRef } from 'react';
import {
  DIALOG_MESSAGES,
  isInMessages,
  isTopmostContent,
} from '@/design-system/Dialog/dialogStack';

// Focus Trap Hook

export type DialogInitialFocus = 'first' | 'container' | React.RefObject<HTMLElement | null>;

const focusableSelector = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Whether Tab from `from` meets no other control on this side of it, in the order of the page. */
function isAtEnd(from: Element | null, last: HTMLElement | undefined, side: number): boolean {
  if (!from || !last || from === last) return true;
  return (last.compareDocumentPosition(from) & side) !== 0;
}

// jsdom has no checkVisibility.
const isVisible = (el: HTMLElement): boolean => !('checkVisibility' in el) || el.checkVisibility();

/**
 * Keeps Tab in a dialog, and applies the initial focus on activation.
 *
 * While the dialog is the top one of the dialog stack, Tab also goes through the controls of
 * each `[data-dialog-messages]` element on the page, and when a message goes away with the
 * focus, the focus returns to the last control that had it in the dialog, or to the dialog.
 *
 * @param containerRef - The dialog element. It needs a `tabIndex` to take the focus itself.
 * @param isActive - Whether the trap is on. The listeners go away when it turns off and on
 *   unmount. The hook does not give the focus back to the control that opened the dialog.
 * @param initialFocus - What gets the focus on activation: the first control (default), the
 *   container, or the element of a ref. A later change does not move the focus.
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  isActive: boolean,
  initialFocus: DialogInitialFocus = 'first'
): void {
  const initialFocusRef = useRef(initialFocus);

  useEffect(() => {
    initialFocusRef.current = initialFocus;
  }, [initialFocus]);

  useEffect(() => {
    if (!isActive) return;

    const container = containerRef.current;
    if (!container) return;

    const getFocusableElements = (root: ParentNode = container) => {
      return Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (el) => el.tabIndex >= 0 && el.closest('[inert]') === null && isVisible(el)
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      const { activeElement } = document;
      const controls = getFocusableElements();
      const messages = isTopmostContent(container)
        ? Array.from(document.querySelectorAll(DIALOG_MESSAGES)).flatMap(getFocusableElements)
        : [];
      const [here, there] = isInMessages(activeElement)
        ? [messages, controls]
        : [controls, messages];

      // A text with `tabIndex={-1}` can hold the focus before the first or after the last control.
      const isAtEdge = e.shiftKey
        ? isAtEnd(activeElement, here.at(0), Node.DOCUMENT_POSITION_PRECEDING)
        : isAtEnd(activeElement, here.at(-1), Node.DOCUMENT_POSITION_FOLLOWING);
      if (!isAtEdge) return;

      e.preventDefault();
      const next = there.length > 0 ? there : here;
      next.at(e.shiftKey ? -1 : 0)?.focus();
    };

    let lastInside: HTMLElement | null = null;
    let focusedMessage: HTMLElement | null = null;
    const messageGone = new MutationObserver(() => {
      if (focusedMessage?.isConnected) return;
      messageGone.disconnect();
      if (document.activeElement !== document.body || !isTopmostContent(container)) return;
      lastInside?.focus();
      if (!container.contains(document.activeElement)) container.focus();
    });
    const handleFocusIn = ({ target }: FocusEvent) => {
      messageGone.disconnect();
      if (!(target instanceof HTMLElement)) return;
      if (container.contains(target)) {
        lastInside = target;
      } else if (isInMessages(target)) {
        focusedMessage = target;
        messageGone.observe(document.body, { childList: true, subtree: true });
      }
    };
    document.addEventListener('focusin', handleFocusIn);

    const target = initialFocusRef.current;
    if (target === 'container') {
      container.focus();
    } else if (target !== 'first' && target.current) {
      target.current.focus();
    } else {
      const focusable = getFocusableElements();
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        container.focus();
      }
    }

    container.addEventListener('keydown', handleKeyDown);
    return () => {
      container.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
      messageGone.disconnect();
    };
  }, [containerRef, isActive]);
}
