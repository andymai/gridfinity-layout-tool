import type { Bin } from '@/core/types';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { emitSyncEvent } from './syncEventBus';
import type { BinResizedEvent } from './syncEventBus';

type Dimensions = BinResizedEvent['newDimensions'];

/** Tells a linked bin's design about its new size. `bin` is the bin before the resize. */
export function emitLinkedBinResize(bin: Bin, newDimensions: Dimensions): void {
  if (!sizedByLinkedDesign(bin)) return;
  if (
    newDimensions.width === bin.width &&
    newDimensions.depth === bin.depth &&
    newDimensions.height === bin.height
  ) {
    return;
  }
  emitSyncEvent({
    type: 'bin-resized',
    binId: bin.id,
    linkedDesignId: bin.linkedDesignId,
    newDimensions,
    previousDimensions: { width: bin.width, depth: bin.depth, height: bin.height },
  });
}

/**
 * The same for several bins that got a new height in one action. Pass only the
 * bins that the layout did resize. Each design hears once: two events for one
 * design would write it to storage at the same time.
 */
export function emitLinkedBinHeights(
  resized: readonly { readonly bin: Bin; readonly height: number }[]
): void {
  const told = new Set<string>();
  for (const { bin, height } of resized) {
    if (bin.height === height || !sizedByLinkedDesign(bin) || told.has(bin.linkedDesignId)) {
      continue;
    }
    told.add(bin.linkedDesignId);
    emitLinkedBinResize(bin, { width: bin.width, depth: bin.depth, height });
  }
}
