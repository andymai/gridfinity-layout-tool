import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { batch } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store';
import type { Bin } from '@/core/types';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { marginExtendableBins } from '@/shared/utils/marginEdit';
import { useLinkedDesignKinds } from './useLinkedDesignKinds';

interface ExtendToMargin {
  /** Every bin of the layout that can extend into the drawer margin, extended or not. */
  readonly edgeBins: readonly Bin[];
  readonly setExtended: (bins: readonly Bin[], extend: boolean) => void;
}

export function useExtendToMargin(): ExtendToMargin {
  const kinds = useLinkedDesignKinds();
  const { updateBin } = useMutations();
  const { bins, drawer, baseplateParams, heightUnitMm } = useLayoutStore(
    useShallow(({ layout }) => ({
      bins: layout.bins,
      drawer: layout.drawer,
      baseplateParams: layout.baseplateParams,
      heightUnitMm: layout.heightUnitMm,
    }))
  );

  const edgeBins = useMemo(
    () => marginExtendableBins(bins, { drawer, baseplateParams, heightUnitMm }, kinds),
    [bins, drawer, baseplateParams, heightUnitMm, kinds]
  );

  const setExtended = useCallback(
    (targets: readonly Bin[], extend: boolean): void => {
      batch(() => {
        for (const bin of targets) {
          if ((bin.extendToMargin === true) !== extend) {
            updateBin(bin.id, { extendToMargin: extend });
          }
        }
      });
    },
    [updateBin]
  );

  return { edgeBins, setExtended };
}
