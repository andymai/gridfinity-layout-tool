import { useEffect } from 'react';
import { HELP_JUMP_EVENT_PREFIX, type HelpJumpEventDetail } from '@/shared/help/helpJumpDispatcher';
import {
  DESIGNER_HELP_SURFACES,
  groupForControl,
  redirectRetiredJump,
} from '@/features/bin-designer/settingsManifest';
import type { PanelGroup } from './groupModified';

/**
 * A help deep link names a control: open its group first, so the
 * dispatcher's DOM watch finds the target visible.
 */
export function useDesignerHelpJump(openGroup: (group: PanelGroup) => void): void {
  useEffect(() => {
    const handler = (e: Event) => {
      const controlId = (e as CustomEvent<HelpJumpEventDetail | undefined>).detail?.controlId;
      if (!controlId) return;
      const group = groupForControl(controlId);
      if (group) openGroup(group);
      redirectRetiredJump(controlId);
    };
    for (const surface of DESIGNER_HELP_SURFACES) {
      window.addEventListener(`${HELP_JUMP_EVENT_PREFIX}${surface}`, handler);
    }
    return () => {
      for (const surface of DESIGNER_HELP_SURFACES) {
        window.removeEventListener(`${HELP_JUMP_EVENT_PREFIX}${surface}`, handler);
      }
    };
  }, [openGroup]);
}
