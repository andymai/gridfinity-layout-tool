import { useEffect } from 'react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import type { Bin, Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { useLatestRef } from '@/shared/hooks';
import { reloadApp } from '@/shared/pwa/staleRecovery';

type Size = BinResizedEvent['previousDimensions'];

const hasSize = (bin: Bin, size: Size): boolean =>
  bin.width === size.width && bin.depth === size.depth && bin.height === size.height;

/**
 * The event names the first bin of its design in the drag, and the layout can
 * refuse that one and still resize another, so this asks every bin of the design.
 */
function resizedInStep(
  before: Layout,
  now: Layout,
  { linkedDesignId, previousDimensions }: BinResizedEvent
): boolean {
  const standing = new Map(now.bins.map((bin) => [bin.id, bin]));
  return before.bins.some((bin) => {
    const after = standing.get(bin.id);
    return (
      bin.linkedDesignId === linkedDesignId &&
      after !== undefined &&
      hasSize(bin, previousDimensions) &&
      !hasSize(after, previousDimensions)
    );
  });
}

/** Takes back the undo step that resized these bins. False when the layout had refused the resize. */
function takeBack(events: readonly BinResizedEvent[]): boolean {
  const { past, rollBack } = useHistoryStore.getState();
  const step = past.at(-1);
  const { layout } = useLayoutStore.getState();
  const resized =
    step !== undefined && events.some((event) => resizedInStep(step.layout, layout, event));
  if (resized) rollBack({ past: past.slice(0, -1), future: [] });
  return resized;
}

/**
 * Stands in for `DesignLinkingDialogs` when its file does not load. The resize
 * listener is in that file, so a new size cannot reach the design, and the next
 * visit would give the bin its old size back. This refuses the resize instead.
 *
 * Import it by its path. In the barrel it could move into the file it replaces.
 */
export function DesignLinkingFallback(): null {
  const tRef = useLatestRef(useTranslation());

  useEffect(() => {
    let events: BinResizedEvent[] = [];
    return onSyncEvent<BinResizedEvent>('bin-resized', (event) => {
      events.push(event);
      if (events.length > 1) return;
      // One resize sends an event for each design, and it can send them before
      // its undo step exists.
      queueMicrotask(() => {
        const taken = takeBack(events);
        events = [];
        if (!taken) return;
        useToastStore.getState().addToast({
          key: 'design-linking-fallback',
          message: tRef.current('designLinking.toast.designUpdateFailed'),
          type: 'error',
          duration: 8000,
          action: {
            label: tRef.current('pwaUpdate.reload'),
            onClick: () => reloadApp('design_linking_chunk_load'),
          },
        });
      });
    });
  }, [tRef]);

  return null;
}
