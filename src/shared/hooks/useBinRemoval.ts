import { useCallback } from 'react';
import { useToastStore } from '@/core/store/toast';
import type { BinId } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { removeBins } from '@/shared/utils/removeBins';

/**
 * Deletes the bins that a person picked. Clearing the stash has its own message,
 * so it does not come here.
 *
 * @returns A stable `(ids, method) => void`. It deletes the bins in `ids` and
 * their pair partners as one undo step, records the deletion as `method`, and
 * then clears the selection. With the method `bulk` it also shows a toast with
 * the number of bins for 2 seconds. Ids of bins that are already gone are
 * ignored.
 */
export function useBinRemoval(): (ids: readonly BinId[], method: DeleteMethod) => void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { deleteBins } = useMutations();

  return useCallback(
    (ids, method) => removeBins(ids, method, { deleteBins, addToast, t }),
    [deleteBins, addToast, t]
  );
}
