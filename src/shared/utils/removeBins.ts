import { batch } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import type { BinId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { expandPairIds } from './binPairs';

/** Short, because on a phone the toast covers the Undo button. */
const SHOWN_MS = 2000;

interface RemoveBinsDeps {
  readonly deleteBins: (ids: BinId[]) => unknown;
  readonly addToast: (message: string, type: 'success', duration: number) => void;
  readonly t: TFunction;
}

/**
 * Deletes the bins and their pair partners as one undo step, records the
 * deletion and clears the selection. Only a `bulk` delete shows how many bins
 * went: after the others the message hides Undo or the totals, and quick
 * deletes stack it.
 */
export function removeBins(
  ids: readonly BinId[],
  method: DeleteMethod,
  { deleteBins, addToast, t }: RemoveBinsDeps
): void {
  const { bins } = useLayoutStore.getState().layout;
  const removedIds = expandPairIds(new Set(ids), bins);
  const removed = bins.filter((bin) => removedIds.has(bin.id));

  if (removed.length > 0) {
    // The record reads the layout, so it needs the bins still in place.
    mlTracking.trackBinsDeletion(removed, method);
    batch(() => deleteBins(removed.map((bin) => bin.id)));
    if (method === 'bulk') {
      addToast(t('toast.binsDeleted', { count: removed.length }), 'success', SHOWN_MS);
    }
  }
  // After the batch: its undo step holds the selection to bring back.
  useSelectionStore.getState().clearSelection();
}
