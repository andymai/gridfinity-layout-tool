import { currentUndoStep, eventBus } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store/layout';
import type { DesignId, LayoutId } from '@/core/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { isTurnedPlacement } from '@/shared/utils/placementTurn';

/** A resize with what the listener would have read at that moment. */
export interface HeldResize {
  readonly event: BinResizedEvent;
  readonly step: number | undefined;
  readonly layoutId: LayoutId | null;
}

interface Held extends HeldResize {
  readonly design: LinkedSlantFacts | undefined;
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
    held.push({ event, step: currentUndoStep(), layoutId, design });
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

/** A side that the design got since, for example in the designer, wins over a held resize of it. */
function isCurrent({ event, design }: Held): boolean {
  // The registry can get to know a design after the resize.
  if (design === undefined) return true;
  const now = linkedDesignFacts(event.linkedDesignId);
  if (now === undefined) return false;
  const { previousDimensions: from, newDimensions: to } = event;
  const { width = 0, depth = 0 } = design;
  const [across, along] = isTurnedPlacement(from, { width, depth })
    ? (['depth', 'width'] as const)
    : (['width', 'depth'] as const);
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
