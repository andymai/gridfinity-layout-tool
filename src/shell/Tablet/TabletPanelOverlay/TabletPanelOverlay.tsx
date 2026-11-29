import { useEffect, type ReactNode } from 'react';

interface TabletPanelOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  side: 'left' | 'right';
  children: ReactNode;
}

/**
 * Overlay wrapper for tablet panel mode.
 * Slides in from specified side with backdrop.
 */
export function TabletPanelOverlay({ isOpen, onClose, side, children }: TabletPanelOverlayProps) {
  // Close on escape key. Capture phase so grid/canvas keydown handlers that
  // stop propagation can't starve the overlay while it covers the screen. The
  // overlay decides after the key's handlers ran: a control inside that takes
  // Escape, such as an open menu, prevents its default and keeps it open.
  useEffect(() => {
    if (!isOpen) return;
    let timer: number | undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!e.defaultPrevented) onClose();
      }, 0);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  // Prevent body scroll when open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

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
