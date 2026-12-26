import { useEffect } from 'react';
import { eventBus } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import type { DesignId } from '@/core/types';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { dimensionsFitAllowingRotation, extractBinDimensions } from '../domain';
import { emitSyncEvent } from '../events';

/**
 * Tells the resize listener when undo or redo changes the size of a linked bin,
 * so its design takes that size too. The layout would otherwise size the bin back
 * to its design on the next visit.
 */
export function useRestoredSizes(): void {
  useEffect(
    () =>
      eventBus.subscribe('layout.restored', ({ payload }) => {
        const { past, future } = useHistoryStore.getState();
        // The history has already moved, so the layout that was left is on the other stack.
        const left = (payload.direction === 'undo' ? future.at(0) : past.at(-1))?.layout;
        if (!left) return;
        const before = new Map(left.bins.map((bin) => [bin.id, bin]));
        const told = new Set<DesignId>();
        for (const bin of useLayoutStore.getState().layout.bins) {
          const old = before.get(bin.id);
          if (!old || !sizedByLinkedDesign(bin) || told.has(bin.linkedDesignId)) continue;
          if (old.linkedDesignId !== bin.linkedDesignId) continue;
          const newDimensions = extractBinDimensions(bin);
          const previousDimensions = extractBinDimensions(old);
          if (dimensionsFitAllowingRotation(newDimensions, previousDimensions)) continue;
          told.add(bin.linkedDesignId);
          emitSyncEvent({
            type: 'bin-resized',
            binId: bin.id,
            linkedDesignId: bin.linkedDesignId,
            newDimensions,
            previousDimensions,
            restored: true,
          });
        }
      }),
    []
  );
}
