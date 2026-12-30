import { useCallback } from 'react';
import { useToastStore } from '@/core/store/toast';
import { showBaseplateSettings } from '@/features/baseplate/utils/showBaseplateSettings';
import { shownOffSettings, type OffSetting } from '@/shared/help/shownOffSettings';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { showDesignerSettings } from '@/features/bin-designer/utils/showDesignerSettings';
import type { FeatureHelpEntry, HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import {
  helpTargetSelector,
  jumpToHelpTarget,
  whenJumpReady,
} from '@/shared/help/helpJumpDispatcher';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { offSettingOf } from './offSettingOf';
import { SETTINGS_SURFACE } from './settingEntries';
import { useHelpRoute } from './useHelpRoute';

/**
 * Whether a jump can land. Off a desktop, the settings of another page can sit
 * in an overlay that a jump does not open, and the baseplate leaves out a
 * setting that does not apply. A jump goes to `off.at` then, where there is one.
 */
export function canOpen(
  entry: HelpEntry,
  page: HelpRoute,
  isDesktop: boolean,
  off?: OffSetting | null
): boolean {
  if (entry.kind !== 'feature') return false;
  if (entry.routes && !entry.routes.includes(page)) return isDesktop;
  if (entry.target.surface !== 'baseplate') return true;
  return document.querySelector(helpTargetSelector(off?.at ?? entry.target.controlId)) !== null;
}

/** Goes to the control of a search result, and opens its page or the Settings window first. */
export function useOpenHelpEntry(): (entry: FeatureHelpEntry) => Promise<void> {
  const page = useHelpRoute();
  const { navigateToDesigner, navigateToPlanner } = useDesignerRouting();
  const { navigateToBaseplate } = useBaseplateRouting();

  return useCallback(
    async (entry) => {
      const { target, routes } = entry;
      if (target.surface.startsWith(SETTINGS_SURFACE)) {
        const detail = {
          tab: target.surface.slice(SETTINGS_SURFACE.length),
          section: target.controlId,
        };
        window.dispatchEvent(new CustomEvent('open-settings-modal', { detail }));
        return;
      }
      const away = routes && !routes.includes(page) ? routes.at(0) : undefined;
      if (away) {
        if (away === 'designer') {
          showDesignerSettings();
          navigateToDesigner();
        } else if (away === 'baseplate') {
          showBaseplateSettings();
          navigateToBaseplate();
        } else {
          navigateToPlanner();
        }
        if (!(await whenJumpReady(away))) return;
      }
      const readOff = (): OffSetting | null => offSettingOf(entry, shownOffSettings());
      // The search row could not say this before the page was open.
      const sayWhy = (off: OffSetting | null): void => {
        if (off && away) useToastStore.getState().addToast(off.reason, 'info');
      };
      if (!target.surface.startsWith('binDesigner')) {
        await jumpToHelpTarget({ ...target, controlId: readOff()?.at ?? target.controlId });
        // Read again: the baseplate knows some reasons only once its split is planned.
        sayWhy(readOff());
        return;
      }
      const off = readOff();
      sayWhy(off);
      if (off?.at) {
        jumpToDesignerControl(off.at, off.mark);
      } else if (target.mark) {
        jumpToDesignerControl(target.controlId, target.mark);
      } else {
        await jumpToHelpTarget(target);
      }
    },
    [page, navigateToDesigner, navigateToPlanner, navigateToBaseplate]
  );
}
