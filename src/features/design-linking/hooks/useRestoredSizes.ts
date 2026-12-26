import { useEffect } from 'react';
import { eventBus } from '@/core/cqrs';
import { resizesIn } from '../domain';
import { emitSyncEvent } from '../events';

/**
 * Tells the resize listener when undo or redo takes a resize of a linked bin
 * the other way, so its design follows. The layout would otherwise size the bin
 * back to its design on the next visit.
 */
export function useRestoredSizes(): void {
  useEffect(
    () =>
      eventBus.subscribe('layout.restored', ({ payload: { direction, step } }) => {
        if (step === undefined) return;
        for (const [linkedDesignId, { binId, previous, next }] of resizesIn(step)) {
          const [newDimensions, previousDimensions] =
            direction === 'undo' ? [previous, next] : [next, previous];
          emitSyncEvent({
            type: 'bin-resized',
            binId,
            linkedDesignId,
            newDimensions,
            previousDimensions,
            restored: { direction, step },
          });
        }
      }),
    []
  );
}
