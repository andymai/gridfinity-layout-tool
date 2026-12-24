import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useViewStore } from '@/core/store/view';
import type { SidePanelYield } from '@/design-system';
import type { HelpJumpEventDetail } from '@/shared/help/helpJumpDispatcher';
import { HELP_JUMP_ANY_EVENT } from '@/shared/help/helpJumpDispatcher';

export interface ToolPanelFit {
  /** The room that an open dock leaves for the panel; undefined with no dock. */
  readonly widthCap: number | undefined;
  /** Set while a dock needs the panel's room; undefined otherwise. */
  readonly yielded: SidePanelYield | undefined;
}

/** How a tool's left panel fits beside a dock, such as Ask AI's. */
export function useToolPanelFit(): ToolPanelFit {
  const { yielded, shown, room, onToggle } = useViewStore(
    useShallow((state) => ({
      yielded: state.leftPanelYielded,
      shown: state.leftPanelPeek,
      room: state.leftPanelRoom,
      onToggle: state.toggleLeftPanel,
    }))
  );

  // Each control that Help points at in these tools is in the left panel, so
  // a panel behind its rail shows for the jump. One that leaves the keyboard
  // where it is only follows along, such as when a part is selected.
  const behindRail = yielded && !shown;
  useEffect(() => {
    if (!behindRail) return;
    const onJump = (e: Event): void => {
      const { detail } = e as CustomEvent<HelpJumpEventDetail | null>;
      if (detail?.focus !== false) onToggle();
    };
    window.addEventListener(HELP_JUMP_ANY_EVENT, onJump);
    return () => window.removeEventListener(HELP_JUMP_ANY_EVENT, onJump);
  }, [behindRail, onToggle]);

  return {
    widthCap: room ?? undefined,
    yielded: yielded ? { shown, onToggle } : undefined,
  };
}
