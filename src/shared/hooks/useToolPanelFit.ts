import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useViewStore } from '@/core/store/view';
import type { SidePanelYield } from '@/design-system';
import { HELP_JUMP_ANY_EVENT } from '@/shared/help/helpJumpDispatcher';

export interface ToolPanelFit {
  /** The panel's widest width: its own, or the room that a dock leaves when that is less. */
  readonly maxWidth: number;
  /** Set while a dock needs the panel's room; undefined otherwise. */
  readonly yielded: SidePanelYield | undefined;
}

/** How a tool's left panel fits beside a dock, such as Ask AI's. */
export function useToolPanelFit(maxWidth: number): ToolPanelFit {
  const { yielded, shown, room, onToggle } = useViewStore(
    useShallow((state) => ({
      yielded: state.leftPanelYielded,
      shown: state.leftPanelPeek,
      room: state.leftPanelRoom,
      onToggle: state.toggleLeftPanel,
    }))
  );

  // Each control that Help points at in these tools is in the left panel, so
  // a panel behind its rail shows for the jump.
  const behindRail = yielded && !shown;
  useEffect(() => {
    if (!behindRail) return;
    window.addEventListener(HELP_JUMP_ANY_EVENT, onToggle);
    return () => window.removeEventListener(HELP_JUMP_ANY_EVENT, onToggle);
  }, [behindRail, onToggle]);

  return {
    maxWidth: room === null ? maxWidth : Math.min(maxWidth, room),
    yielded: yielded ? { shown, onToggle } : undefined,
  };
}
