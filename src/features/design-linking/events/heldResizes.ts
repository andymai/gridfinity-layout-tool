import { useLayoutStore } from '@/core/store/layout';
import type { Bin, BinId, DesignId } from '@/core/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { hasDesignSize } from '@/shared/utils/placementTurn';

type Size = BinResizedEvent['newDimensions'];

interface Wait {
  readonly stop: () => void;
  /** The open layout's bins when the wait began, or when that layout opened. */
  bins: readonly Bin[];
  /** The resizes in the open layout. */
  resizes: readonly BinResizedEvent[];
  /** What is left of the resizes in the layouts that closed. */
  closed: readonly BinResizedEvent[];
  /** Each design as it was at the newest resize of one of its bins. */
  readonly designs: Map<DesignId, LinkedSlantFacts | undefined>;
}

// Outside React: the user can go to the designer and back before the file is there.
let wait: Wait | null = null;

const sizeOf = ({ width, depth, height }: Size): Size => ({ width, depth, height });

/**
 * One resize for each bin, from its first size to the one it has now. The
 * layout is asked, not the events, because an undo sends none.
 */
function netResizes({ bins, resizes }: Wait, now: readonly Bin[]): readonly BinResizedEvent[] {
  const before = new Map<BinId, Size>(bins.map((bin) => [bin.id, bin]));
  const resized = new Set<BinId>();
  for (const { binId, previousDimensions } of resizes) {
    if (!resized.has(binId)) before.set(binId, previousDimensions);
    // Last in the order of its newest resize, which wins over another bin's.
    resized.delete(binId);
    resized.add(binId);
  }
  const standing = new Map(now.map((bin) => [bin.id, bin]));
  const net = (id: BinId, design: DesignId): BinResizedEvent[] => {
    const bin = standing.get(id);
    const first = before.get(id);
    if (bin?.linkedDesignId !== design || !sizedByLinkedDesign(bin) || first === undefined)
      return [];
    if (hasDesignSize(bin, first)) return [];
    // A bin that was turned since stands across the size that its design gets.
    const asked = resizes.findLast(
      ({ binId, newDimensions }) => binId === id && hasDesignSize(bin, newDimensions)
    );
    return [
      {
        type: 'bin-resized',
        binId: id,
        linkedDesignId: design,
        newDimensions: asked?.newDimensions ?? sizeOf(bin),
        previousDimensions: sizeOf(first),
      },
    ];
  };
  return [...new Set(resizes.map(({ linkedDesignId }) => linkedDesignId))].flatMap((design) => {
    const named = [...resized].flatMap((id) => net(id, design));
    if (named.length > 0) return named;
    // A drag names only the first bin of its design, which the layout can refuse.
    return now.flatMap(({ id }) => net(id, design)).slice(0, 1);
  });
}

/**
 * Holds every resize until {@link takeHeldResizes}.
 *
 * The listener for resizes is in a file that loads after the grid, and at its
 * start `useDesignSavedListener` gives each bin the size of its design. Without
 * the hold, an earlier resize would go back to the old size.
 */
export function holdResizes(): void {
  if (wait !== null) return;
  const { bins } = useLayoutStore.getState().layout;
  const offResized = onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
    holding.designs.set(event.linkedDesignId, linkedDesignFacts(event.linkedDesignId));
    holding.resizes = [...holding.resizes, event];
  });
  const offLayout = useLayoutStore.subscribe((state, previous) => {
    if (state.activeLayoutId === previous.activeLayoutId) return;
    holding.closed = [...holding.closed, ...netResizes(holding, previous.layout.bins)];
    holding.bins = state.layout.bins;
    holding.resizes = [];
  });
  const holding: Wait = {
    stop: () => {
      offResized();
      offLayout();
    },
    bins,
    resizes: [],
    closed: [],
    designs: new Map(),
  };
  wait = holding;
}

/** Leaves out a resize whose design got another size since, as in the designer. */
export function heldResizes(): readonly BinResizedEvent[] {
  if (wait === null) return [];
  const { closed, designs } = wait;
  return [...closed, ...netResizes(wait, useLayoutStore.getState().layout.bins)].filter(
    ({ linkedDesignId }) => {
      const before = designs.get(linkedDesignId);
      const now = linkedDesignFacts(linkedDesignId);
      return (
        now?.width === before?.width &&
        now?.depth === before?.depth &&
        now?.height === before?.height
      );
    }
  );
}

export function takeHeldResizes(): readonly BinResizedEvent[] {
  const resizes = heldResizes();
  wait?.stop();
  wait = null;
  return resizes;
}
