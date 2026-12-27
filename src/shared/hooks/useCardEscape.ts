import { useEffect } from 'react';
import { isDialogOpen } from '@/design-system';

/**
 * Escape closes a card that floats over a page or a workspace. What is open over
 * the card takes the key first, and what is under it does not get the key.
 */
export function useCardEscape(onEscape: () => void): void {
  useEffect(() => {
    // Not in the capture phase: a dialog, a menu or a popover marks the key first.
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isDialogOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      onEscape();
    };
    // Listeners on one target run in the order they were added, so a panel that
    // opened after the card would get the key after it.
    const goLast = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      document.removeEventListener('keydown', handleKeyDown);
      document.addEventListener('keydown', handleKeyDown);
    };
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keydown', goLast, true);
    return () => {
      window.removeEventListener('keydown', goLast, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onEscape]);
}
