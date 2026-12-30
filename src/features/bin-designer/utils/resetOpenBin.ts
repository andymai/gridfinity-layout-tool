import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { withLayoutUnits } from '@/shared/generation/layoutUnits';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import { sameJson } from '@/shared/utils/stableJson';
import { blockedByDesignPreview } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import { defaultsForNewDesign } from '../store/helpers';
import { offerUndo } from './offerUndo';

/** Gives the open bin the settings of a new one, in one undo step. Its name and links stay. */
export function resetOpenBin(t: TFunction): void {
  if (blockedByDesignPreview()) return;
  const { params, resetToDefaults } = useDesignerStore.getState();
  const start = withLayoutUnits(defaultsForNewDesign(), useLayoutStore.getState().layout);
  const message = t('binDesigner.resetBinDone');
  if (sameJson(params, withStoreSyncs(start))) {
    useToastStore.getState().addToast(message, 'info');
    return;
  }
  resetToDefaults();
  offerUndo(message, t('common.undo'));
}
