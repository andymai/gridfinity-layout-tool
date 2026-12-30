import { useCallback } from 'react';
import { batch } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import type { BinId, Layout, StoredBaseplateParams } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { fitBinsToPlate } from '@/shared/utils/overhangTrim';
import { plateFollowsDrawer, plateThatFollows } from '@/shared/utils/plateInDrawer';

export interface DrawerChange {
  /** True while a change to the drawer also sizes the margins of the plate. */
  readonly plateFollows: boolean;
  /**
   * Runs a change to the drawer as one undo step, and sizes the margins of a plate that follows
   * it. `otherwise` gives the plate that does not follow.
   */
  readonly changeDrawer: (
    change: () => void,
    otherwise?: (after: Layout) => StoredBaseplateParams | null
  ) => void;
}

export function useDrawerChange(): DrawerChange {
  const t = useTranslation();
  const { setBaseplateParams, updateBin, moveBinToStaging } = useMutations();
  const addToast = useToastStore((state) => state.addToast);
  const plateFollows = useLayoutStore((state) => plateFollowsDrawer(state.layout));

  const changeDrawer = useCallback<DrawerChange['changeDrawer']>(
    (change, otherwise) => {
      const now = (): Layout => useLayoutStore.getState().layout;
      const before = now();
      const stashed = new Set<BinId>();
      batch(() => {
        change();
        const after = now();
        const plate = plateFollowsDrawer(before)
          ? plateThatFollows(after)
          : (otherwise?.(after) ?? null);
        if (plate === null) return;
        setBaseplateParams(plate);
        // A smaller margin can leave a bin that was grown into it past the plate.
        fitBinsToPlate(before, now, {
          updateBin,
          moveBinToStaging: (id) => {
            stashed.add(id);
            return moveBinToStaging(id);
          },
        });
      });
      if (stashed.size > 0) addToast(t('toast.movedToStash', { count: stashed.size }), 'info');
    },
    [setBaseplateParams, updateBin, moveBinToStaging, addToast, t]
  );

  return { plateFollows, changeDrawer };
}
