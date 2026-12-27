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
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onEscape]);
}
