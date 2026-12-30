import { useCallback } from 'react';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import { useTranslation } from '@/i18n';
import { dispatchSyntheticPopstate, useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import type { ItemKind } from '@/shared/types/item';
import { sameJson } from '@/shared/utils/stableJson';
import { loadDesign } from '../storage/DesignerStorage';
import { blockedByDesignPreview, isDesignPreviewActive } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '../utils/fileNaming';
import { newBinParams } from '../utils/resetOpenBin';
import { saveFirstDesign } from '../utils/saveFirstDesign';
import { isUntouchedSince } from '../utils/untouchedDesign';
import { settleDesignSaves } from './designSaveGate';

/** True when a new bin would be a second copy of the open one, whose record this is. */
function isNewAndUntouched({ id, tags, variantOf }: SavedDesign): boolean {
  const { itemKind, designName, params, exportFileNameConfig } = useDesignerStore.getState();
  return (
    itemKind === 'bin' &&
    designName === 'Untitled Bin' &&
    !tags?.length &&
    variantOf === undefined &&
    sameJson(exportFileNameConfig, DEFAULT_EXPORT_FILE_NAME_CONFIG) &&
    isUntouchedSince(newBinParams(), params) &&
    !useLayoutStore.getState().layout.bins.some((bin) => bin.linkedDesignId === id) &&
    !isDesignPreviewActive()
  );
}

/**
 * Resolves true once a new design is open; an open bin that nobody changed stays as the
 * new one. False when the open design's edits could not be stored, or when another design
 * opened or `stillWanted` says no while they were.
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
      const openId = useDesignerStore.getState().currentDesignId;
      const stored = openId === null ? null : await loadDesign(designId(openId));
      const last = stored !== null && isOk(stored) ? stored.value : null;
      const { designSession: sessionNow, newDesign } = useDesignerStore.getState();
      if (!stillWanted() || sessionNow !== designSession) return false;
      if (!saved) {
        addToast({ message: t('header.saveFailed'), type: 'error', duration: 4000 });
        return false;
      }
      if (kind === 'bin' && last !== null && isNewAndUntouched(last)) {
        addToast({
          message: t('binDesigner.newDesignOpen'),
          type: 'info',
          duration: 3000,
          key: 'new-design-open',
        });
        return true;
      }
      newDesign(kind);
      syncUrlToDesign(null);
      // Each routing hook has its own copy of the address, and the one that gives
      // the new design its record waits for as long as its copy names a design.
      dispatchSyntheticPopstate();
      addToast({
        message: t(last ? 'binDesigner.newDesignLastSaved' : 'binDesigner.newDesignCreated'),
        type: 'success',
        duration: 5000,
      });
      return true;
    },
    [t, syncUrlToDesign, addToast]
  );
}
