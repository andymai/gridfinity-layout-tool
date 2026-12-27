import { currentUndoStep, eventBus } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store/layout';
import type { DesignId, LayoutId } from '@/core/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { hasDesignFootprint, isTurnedPlacement } from '@/shared/utils/placementTurn';

/** A resize with what the listener would have read at that moment. */
export interface HeldResize {
  readonly event: BinResizedEvent;
  readonly step: number | undefined;
  readonly layoutId: LayoutId | null;
}

interface Held extends HeldResize {
  readonly design: LinkedSlantFacts | undefined;
  /** The bin stood a quarter turn from its design before the resize. */
  readonly turned: boolean;
}

// Outside React: the user can go to the designer and back before the listener's file is there.
let held: Held[] = [];
const undone = new Set<number>();
let stop: (() => void) | null = null;

/**
 * Holds every resize until {@link takeHeldResizes}.
 *
 * The listener for resizes is in a file that loads after the grid, and at its
 * start `useDesignSavedListener` gives each bin the size of its design. Without
 * the hold, an earlier resize would go back to the old size.
 */
export function holdResizes(): void {
  if (stop !== null) return;
  const offResized = onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
    const { activeLayoutId: layoutId } = useLayoutStore.getState();
    const design = linkedDesignFacts(event.linkedDesignId);
    const turned = standsTurned(event, layoutId, design);
    held.push({ event, step: currentUndoStep(), layoutId, design, turned });
  });
  const offRestored = eventBus.subscribe('layout.restored', ({ payload }) => {
    if (payload.step === undefined) return;
    if (payload.direction === 'undo') undone.add(payload.step);
    else undone.delete(payload.step);
  });
  stop = () => {
    offResized();
    offRestored();
  };
}

export const isHeldUndone = ({ step }: HeldResize): boolean =>
  step !== undefined && undone.has(step);

const heightOf = ({ height, itemHeight }: LinkedSlantFacts): number | undefined =>
  height ?? itemHeight;

function standsTurned(
  { binId, linkedDesignId, previousDimensions: from }: BinResizedEvent,
  layoutId: LayoutId | null,
  design: LinkedSlantFacts | undefined
): boolean {
  if (from.width === from.depth) return false;
  // The design does not have the size of an earlier held resize, so the turn goes on from the
  // one that the bin stands on. An undo or a new link can have put it on another size since.
  const last = held
    .filter(
      (other) =>
        other.event.binId === binId &&
        other.event.linkedDesignId === linkedDesignId &&
        other.layoutId === layoutId &&
        hasDesignFootprint(from, other.event.newDimensions)
    )
    .at(-1);
  if (last) return isTurnedPlacement(from, last.event.newDimensions) !== last.turned;
  return isTurnedPlacement(from, { width: design?.width ?? 0, depth: design?.depth ?? 0 });
}

/** A side that the design got since, for example in the designer, wins over a held resize of it. */
function isCurrent({ event, design, turned }: Held): boolean {
  // The registry can get to know a design after the resize.
  if (design === undefined) return true;
  const now = linkedDesignFacts(event.linkedDesignId);
  if (now === undefined) return false;
  const { previousDimensions: from, newDimensions: to } = event;
  const [across, along] = turned ? (['depth', 'width'] as const) : (['width', 'depth'] as const);
  return (
    (from.width === to.width || now[across] === design[across]) &&
    (from.depth === to.depth || now[along] === design[along]) &&
    (from.height === to.height || heightOf(now) === heightOf(design))
  );
}

/** The designs that a held resize is about to give another size. */
export function heldDesigns(): ReadonlySet<DesignId> {
  return new Set(
    held
      .filter((resize) => isCurrent(resize) && !isHeldUndone(resize))
      .map(({ event }) => event.linkedDesignId)
  );
}

/** In their order, those that were undone too: redo can still bring them back. */
export function takeHeldResizes(): readonly HeldResize[] {
  const resizes = held.filter(isCurrent);
  stop?.();
  stop = null;
  held = [];
  return resizes;
}
