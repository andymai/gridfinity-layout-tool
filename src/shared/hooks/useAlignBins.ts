import { useCallback } from 'react';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useTranslation } from '@/i18n';
import { computeAlignedPositions } from '@/shared/utils/alignBins';
import type { AlignEdge } from '@/shared/utils/alignBins';
import { batch } from '@/core/cqrs';
import { isErr } from '@/core/result';

/**
 * Hook for aligning selected bins to a common edge.
 *
 * Returns `alignBins(edge)` to execute the operation and `canAlign`
 * which is true when 2+ bins are selected (the minimum for alignment).
 */
export function useAlignBins() {
  const t = useTranslation();
  const bins = useLayoutStore((s) => s.layout.bins);
  const { updateBin } = useMutations();
  const selectedBinIds = useSelectionStore((s) => s.selectedBinIds);
  const addToast = useToastStore((s) => s.addToast);

  const canAlign = selectedBinIds.length >= 2;

  const alignBins = useCallback(
    (edge: AlignEdge) => {
      const targets = computeAlignedPositions(bins, selectedBinIds, edge);
      const binMap = new Map(bins.map((b) => [b.id, b]));
      const moves = targets.filter(({ binId, newX, newY }) => {
        const bin = binMap.get(binId);
        return bin !== undefined && (newX !== bin.x || newY !== bin.y);
      });
      if (moves.length === 0) return;

      const skipped = batch(
        () =>
          moves.filter(({ binId, newX, newY }) => isErr(updateBin(binId, { x: newX, y: newY })))
            .length
      );
      const total = targets.length;
      const aligned = total - skipped;
      if (skipped > 0) {
        addToast({
          message: t('toast.alignSkipped', { aligned, total, skipped }),
          type: 'info',
          duration: 3000,
        });
      } else {
        addToast({
          message: t('toast.alignComplete', { aligned, total }),
          type: 'success',
          duration: 2000,
        });
      }
    },
    [bins, selectedBinIds, updateBin, addToast, t]
  );

  return { alignBins, canAlign };
}
