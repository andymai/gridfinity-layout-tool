import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { batch } from '@/core/cqrs';
import { isErr } from '@/core/result';
import type { LayoutError } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { Bin } from '@/core/types';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { marginExtendableBins } from '@/shared/utils/marginEdit';
import { useLinkedDesignKinds } from './useLinkedDesignKinds';
import { showErrorToast } from './useResultToast';

interface ExtendToMargin {
  readonly edgeBins: readonly Bin[];
  /** False when a bin refused the change, which a toast explains. The other bins keep theirs. */
  readonly setExtended: (bins: readonly Bin[], extend: boolean) => boolean;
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
    (targets: readonly Bin[], extend: boolean): boolean => {
      const refused: LayoutError[] = [];
      batch(() => {
        for (const bin of targets) {
          if ((bin.extendToMargin === true) === extend) continue;
          const updated = updateBin(bin.id, { extendToMargin: extend });
          if (isErr(updated)) refused.push(updated.error);
        }
      });
      if (refused.length > 0) showErrorToast(refused[0]);
      return refused.length === 0;
    },
    [updateBin]
  );

  return { edgeBins, setExtended };
}
