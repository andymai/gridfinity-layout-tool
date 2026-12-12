import { useCallback, useState } from 'react';
import { useDesignerStore } from '@/features/bin-designer/store';

interface CaptionToggle {
  readonly isOpen: boolean;
  readonly toggle: () => void;
}

/**
 * The on/off switch of a caption block. The open state is UI-only: `open ||
 * hasText` opens a loaded design with saved text without a migration. The
 * local flag resets on a design switch, because the panel is not remounted
 * then. Off calls `clear`, so the geometry matches the switch.
 */
export function useCaptionToggle(hasText: boolean, clear: () => void): CaptionToggle {
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  const [open, setOpen] = useState(false);
  const [openDesignId, setOpenDesignId] = useState(currentDesignId);
  if (openDesignId !== currentDesignId) {
    setOpenDesignId(currentDesignId);
    setOpen(false);
  }
  const isOpen = open || hasText;
  const toggle = useCallback(() => {
    if (isOpen) clear();
    setOpen(!isOpen);
  }, [isOpen, clear]);
  return { isOpen, toggle };
}
