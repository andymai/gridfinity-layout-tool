import { useEffect, useRef, type ReactNode } from 'react';
import { useBodyScrollLock } from '@/design-system';
import { inOtherDialog } from './inOtherDialog';

interface TabletPanelOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  side: 'left' | 'right';
  children: ReactNode;
}

/**
 * A key from a field that points at an option of its open list, from the button
 * of an open popover, or from inside a menu or a list box.
 */
function inOpenMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.getAttribute('aria-activedescendant')) return true;
  const open = '[aria-haspopup][aria-expanded="true"], [role="listbox"], [role="menu"]';
  return target.closest(open) !== null;
}

/**
 * Overlay wrapper for tablet panel mode.
 * Slides in from specified side with backdrop.
 */
export function TabletPanelOverlay({ isOpen, onClose, side, children }: TabletPanelOverlayProps) {
  // Close on escape key. Capture phase so grid/canvas keydown handlers that
  // stop propagation can't starve the overlay while it covers the screen. An
  // open menu inside takes its own Escape first: background shortcuts also
  // prevent Escape's default, so the overlay asks the key's target instead.
  const panelRef = useRef<HTMLDivElement>(null);
  const closingKey = useRef<KeyboardEvent | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || inOpenMenu(e.target)) return;
      if (inOtherDialog(e.target, panelRef.current)) return;
      closingKey.current = e;
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  // The app shortcuts are on the window and clear the selection behind the panel.
  // Stopping the key here, not in the capture phase, still lets a field in the panel
  // cancel its edit. It does not depend on isOpen, which the key has changed by now.
  useEffect(() => {
    const keepFromShortcuts = (e: KeyboardEvent) => {
      if (e === closingKey.current) e.stopPropagation();
    };
    document.addEventListener('keydown', keepFromShortcuts);
    return () => document.removeEventListener('keydown', keepFromShortcuts);
  }, []);

  useBodyScrollLock(isOpen);

  const translateX =
    side === 'left'
      ? isOpen
        ? 'translateX(0)'
        : 'translateX(-100%)'
      : isOpen
        ? 'translateX(0)'
        : 'translateX(100%)';

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 transition-opacity duration-300"
        style={{
          backgroundColor: 'var(--overlay-medium)',
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
        }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel container */}
      <div
        ref={panelRef}
        className="fixed top-0 bottom-0 z-50 flex transition-transform duration-300 ease-out"
        style={{
          [side]: 0,
          transform: translateX,
          maxWidth: '85vw',
        }}
      >
        {children}
      </div>
    </>
  );
}
