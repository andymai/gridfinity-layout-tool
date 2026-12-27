import type { Bin } from '@/core/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { hasDesignSize } from '@/shared/utils/placementTurn';

interface HeldResize {
  readonly event: BinResizedEvent;
  /** The design as it was at the resize. */
  readonly design: LinkedSlantFacts | undefined;
}

// Outside React: the user can go to the designer and back before the listener's file is there.
let held: readonly HeldResize[] = [];

/**
 * The listener for resizes is in a file that loads after the grid, and at its
 * start `useDesignSavedListener` gives each bin the size of its design. So an
 * earlier resize waits here, or the bin would go back to its old size.
 */
export function holdResizes(): () => void {
  return onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
    held = [...held, { event, design: linkedDesignFacts(event.linkedDesignId) }];
  });
}

/** Leaves out a resize that was undone, or whose design got another size since. */
export function heldResizes(bins: readonly Bin[]): readonly BinResizedEvent[] {
  const standing = new Map(bins.map((bin) => [bin.id, bin]));
  return held
    .filter(({ event, design }, at) => {
      const now = linkedDesignFacts(event.linkedDesignId);
      if (
        now?.width !== design?.width ||
        now?.depth !== design?.depth ||
        now?.height !== design?.height
      ) {
        return false;
      }
      const bin = standing.get(event.binId);
      return (
        bin === undefined ||
        held
          .slice(at)
          .some(
            ({ event: later }) => later.binId === bin.id && hasDesignSize(bin, later.newDimensions)
          )
      );
    })
    .map(({ event }) => event);
}

export function takeHeldResizes(bins: readonly Bin[]): readonly BinResizedEvent[] {
  const resizes = heldResizes(bins);
  held = [];
  return resizes;
}
