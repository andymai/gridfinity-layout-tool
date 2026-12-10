import { useEffect, useRef, useState } from 'react';

/**
 * Open state of a 3D preview toolbar's Color popover. Escape closes it; on
 * desktop a click outside `desktopRef` closes it too, and on mobile the sheet's
 * backdrop does.
 */
export function usePreviewColorMenu(isDesktop: boolean) {
  const [open, setOpen] = useState(false);
  const desktopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !isDesktop) return;
    const handleClick = (e: MouseEvent) => {
      if (!desktopRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open, isDesktop]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  return { open, setOpen, desktopRef };
}
