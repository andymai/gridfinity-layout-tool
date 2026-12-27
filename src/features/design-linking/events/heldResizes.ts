import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { binId } from '@/core/types';
import type { LayoutId } from '@/core/types';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';

interface HeldResize {
  readonly event: BinResizedEvent;
  readonly layoutId: LayoutId | null;
  /** Its undo step. None when the layout refused the resize. */
  step: HistoryEntry | undefined;
  undone: boolean;
  /** The design as it was at the resize. */
  readonly design: LinkedSlantFacts | undefined;
}

// Outside React: the user can go to the designer and back before the listener's file is there.
let held: HeldResize[] = [];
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
  // A resize sends its event and makes its undo step in one task, in either order.
  let made: HistoryEntry | undefined;

  const offResized = onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
    const design = linkedDesignFacts(event.linkedDesignId);
    const { activeLayoutId } = useLayoutStore.getState();
    const resize: HeldResize = {
      event,
      layoutId: activeLayoutId,
      step: made,
      undone: false,
      design,
    };
    held.push(resize);
    queueMicrotask(() => {
      resize.step ??= made;
    });
  });

  // Undo and redo each put a new entry in the place of the one they take.
  const follow = (from: HistoryEntry | undefined, to: HistoryEntry, undone: boolean): void => {
    for (const resize of held) {
      if (resize.step === undefined || resize.step !== from) continue;
      resize.step = to;
      resize.undone = undone;
    }
  };
  const offHistory = useHistoryStore.subscribe(({ past, future }, before) => {
    const newest = past.at(-1);
    if (future.length > before.future.length) {
      follow(before.past.at(-1), future[0], true);
    } else if (newest !== undefined && !before.past.includes(newest)) {
      // Only the entry of a redo has the layout that is still on screen.
      if (newest.layout === useLayoutStore.getState().layout) {
        follow(before.future[0], newest, false);
        return;
      }
      made = newest;
      queueMicrotask(() => {
        made = undefined;
      });
    }
  });

  stop = () => {
    offResized();
    offHistory();
  };
}

/** Leaves out a resize that was undone, or whose design got another size since. */
export function heldResizes(): readonly BinResizedEvent[] {
  const { activeLayoutId } = useLayoutStore.getState();
  return held
    .filter(({ event, step, undone, design }) => {
      const now = linkedDesignFacts(event.linkedDesignId);
      return (
        step !== undefined &&
        !undone &&
        now?.width === design?.width &&
        now?.depth === design?.depth &&
        now?.height === design?.height
      );
    })
    .map(({ event, layoutId }) =>
      // A copy of a layout has the same bin ids, and its bins did not get these sizes.
      layoutId === activeLayoutId ? event : { ...event, binId: binId(`${layoutId}:${event.binId}`) }
    );
}

export function takeHeldResizes(): readonly BinResizedEvent[] {
  const resizes = heldResizes();
  stop?.();
  stop = null;
  held = [];
  return resizes;
}
