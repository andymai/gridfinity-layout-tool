import { useCallback } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { batch } from '@/core/cqrs';
import { useLayoutStore, useLibraryStore, useToastStore } from '@/core/store';
import { isMarked, useAutoMarginsStore } from '@/core/store/autoMargins';
import type { BinId, Layout, StoredBaseplateParams } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { fitBinsToPlate } from '@/shared/utils/overhangTrim';
import { plateFollowsDrawer, plateThatFillsDrawer } from '@/shared/utils/plateInDrawer';

const plateOf = (layout: Layout): StoredBaseplateParams =>
  layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

const follows = (layout: Layout, layoutId: string, marks: ReadonlySet<string>): boolean =>
  plateFollowsDrawer(layout) || isMarked(marks, layoutId, plateOf(layout));

export interface DrawerChange {
  /** True while a change to the drawer also sizes the margins of the plate. */
  readonly plateFollows: boolean;
  /**
   * Runs a change to the drawer as one undo step, and fills the gap that it leaves with the
   * margins of a plate that follows. `otherwise` gives the plate when none is filled.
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
  const layoutId = useLibraryStore((state) => state.library.activeLayoutId);
  const marks = useAutoMarginsStore((state) => state.marks);
  const plateFollows = useLayoutStore((state) => follows(state.layout, layoutId, marks));

  const changeDrawer = useCallback<DrawerChange['changeDrawer']>(
    (change, otherwise) => {
      const now = (): Layout => useLayoutStore.getState().layout;
      const before = now();
      const { marks: known, mark } = useAutoMarginsStore.getState();
      const following = follows(before, layoutId, known);
      const stashed = new Set<BinId>();
      batch(() => {
        change();
        const after = now();
        const plate =
          (following ? plateThatFillsDrawer(after) : null) ?? otherwise?.(after) ?? null;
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
      if (following) mark(layoutId, plateOf(before), plateOf(now()));
      if (stashed.size > 0) addToast(t('toast.movedToStash', { count: stashed.size }), 'info');
    },
    [layoutId, setBaseplateParams, updateBin, moveBinToStaging, addToast, t]
  );

  return { plateFollows, changeDrawer };
}
