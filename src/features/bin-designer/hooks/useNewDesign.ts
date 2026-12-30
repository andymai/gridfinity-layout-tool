import { useCallback } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { dispatchSyntheticPopstate, useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import type { ItemKind } from '@/shared/types/item';
import { blockedByDesignPreview } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import { saveFirstDesign } from '../utils/saveFirstDesign';
import { settleDesignSaves } from './designSaveGate';

/**
 * Resolves true once the new design is open. False when the open design's edits
 * could not be stored, or when another design opened or `stillWanted` says no
 * while they were.
 */
export type StartNewDesign = (kind?: ItemKind, stillWanted?: () => boolean) => Promise<boolean>;

export function useNewDesign(): StartNewDesign {
  const t = useTranslation();
  const { syncUrlToDesign } = useDesignerRouting();
  const addToast = useToastStore((s) => s.addToast);

  return useCallback(
    async (kind = 'bin', stillWanted = () => true) => {
      const { designSession, currentDesignId, itemKind, history, designName } =
        useDesignerStore.getState();
      // Replacing the editor drops the open design's only in-memory copy.
      const hasNoRecord = currentDesignId === null && itemKind === 'bin' && history.past.length > 0;
      if (hasNoRecord && blockedByDesignPreview()) return false;
      const saved =
        (!hasNoRecord || isOk(await saveFirstDesign(designName, t))) && (await settleDesignSaves());
      const { designSession: sessionNow, newDesign } = useDesignerStore.getState();
      if (!stillWanted() || sessionNow !== designSession) return false;
      if (!saved) {
        addToast({ message: t('header.saveFailed'), type: 'error', duration: 4000 });
        return false;
      }
      newDesign(kind);
      syncUrlToDesign(null);
      // Each routing hook has its own copy of the address, and the one that gives
      // the new design its record waits for as long as its copy names a design.
      dispatchSyntheticPopstate();
      addToast({ message: t('binDesigner.newDesignCreated'), type: 'success', duration: 2000 });
      return true;
    },
    [t, syncUrlToDesign, addToast]
  );
}
