import { eventBus } from '@/core/cqrs';
import type { DesignId } from '@/core/types';
import { queueDesignWrite } from '@/features/bin-designer';
import { emitSyncEvent, onSyncEvent } from '../events';
import type { BinResizedEvent } from '../events';
import { heldDesigns, isHeldUndone, takeHeldResizes } from '../events/heldResizes';
import type { HeldResize } from '../events/heldResizes';
import type { SyncableDimensions } from '../types';
import { resizeOf } from './resizeStep';
import type { Resize } from './resizeStep';

/** Resizes that were undone while they waited. The redo can come after a visit to the designer. */
const undone = new Set<HeldResize>();

const heldResize = (
  { event, step, layoutId }: HeldResize,
  heldFrom: SyncableDimensions = event.previousDimensions
): Resize => resizeOf(event, { step, layoutId, heldFrom });

/** Calls `take` for each resize, those from before this file was there included. */
export function onResize(
  take: (resize: Resize) => void,
  sizeOf: (id: DesignId) => SyncableDimensions | undefined
): () => void {
  let left = false;
  const offs: (() => void)[] = [];
  const waiting = heldDesigns();

  const start = (): void => {
    if (left) return;
    const held = takeHeldResizes();
    const made = held.filter((resize) => !isHeldUndone(resize));
    for (const resize of held.filter(isHeldUndone)) undone.add(resize);
    offs.push(
      onSyncEvent<BinResizedEvent>('bin-resized', (event) => take(resizeOf(event))),
      // For the design, one that was undone while it waited happens at its redo.
      eventBus.subscribe('layout.restored', ({ payload: { direction, step } }) => {
        if (direction !== 'redo') return;
        for (const resize of [...undone].filter((other) => other.step === step)) {
          undone.delete(resize);
          take(heldResize(resize));
        }
      })
    );
    const starts = new Map<string, SyncableDimensions>();
    for (const resize of made) {
      const { binId, linkedDesignId, previousDimensions } = resize.event;
      const key = `${resize.layoutId}:${binId}:${linkedDesignId}`;
      const from = starts.get(key) ?? previousDimensions;
      starts.set(key, from);
      take(heldResize(resize, from));
    }
    // useDesignSavedListener left these for a held resize that does not count any more.
    for (const designId of waiting) {
      const size = sizeOf(designId);
      if (!size || made.some(({ event }) => event.linkedDesignId === designId)) continue;
      const { width, depth, height } = size;
      emitSyncEvent({ type: 'design-saved', designId, dimensions: { width, depth, height } });
    }
  };

  // An edit that the designer still saves is newer than the held resizes, and only its save
  // shows which of them it replaces. The hold keeps the resizes that come in the meantime.
  if (waiting.size === 0) start();
  else void queueDesignWrite(() => Promise.resolve(true)).then(start);

  return () => {
    left = true;
    for (const off of offs) off();
  };
}
