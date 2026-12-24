import { useEffect, useRef, useState } from 'react';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { EditorSurface } from '@/shared/analytics/posthog/editorEvents';

/**
 * Open state of a 3D preview toolbar's Color popover. Escape closes it. As a
 * popover, a click outside `desktopRef` closes it too; as a sheet, its backdrop
 * does.
 */
export function usePreviewColorMenu(surface: EditorSurface, isPopover: boolean) {
  const [open, setOpen] = useState(false);
  const desktopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) trackViewToolUsed(surface, 'color');
  }, [open, surface]);

  useEffect(() => {
    if (!open || !isPopover) return;
    const handleClick = (e: MouseEvent) => {
      if (!desktopRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open, isPopover]);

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
