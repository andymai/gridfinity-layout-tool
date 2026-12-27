import { useEffect } from 'react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import { LoadFailureDialog } from '@/shared/components/BackgroundMountBoundary';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';
import { useLatestRef } from '@/shared/hooks';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { takeHeldResizes } from '../../events/heldResizes';
import { useLinkingStore } from '../../store';

const RELOAD_REASON = 'design_linking_chunk_load';

/**
 * The event names the first bin of its design in the drag, and the layout can
 * refuse that one and still resize another, so this asks every bin of the design.
 */
function resizedInStep(before: Layout, now: Layout, designs: ReadonlySet<string>): boolean {
  const standing = new Map(now.bins.map((bin) => [bin.id, bin]));
  return before.bins.some((bin) => {
    const after = standing.get(bin.id);
    return (
      sizedByLinkedDesign(bin) &&
      designs.has(bin.linkedDesignId) &&
      after !== undefined &&
      (bin.width !== after.width || bin.depth !== after.depth || bin.height !== after.height)
    );
  });
}

/** Takes back `step` when it resized a bin of these designs. False when the layout had refused that. */
function takeBack(step: HistoryEntry | undefined, designs: ReadonlySet<string>): boolean {
  const { past, rollBack } = useHistoryStore.getState();
  if (step === undefined || past.at(-1) !== step) return false;
  if (!resizedInStep(step.layout, useLayoutStore.getState().layout, designs)) return false;
  rollBack({ past: past.slice(0, -1), future: [] });
  return true;
}

/**
 * Stands in for `DesignLinkingDialogs` when its file does not load. The resize
 * listener is in that file, so a new size cannot reach the design, and the next
 * visit would give the bin its old size back. This refuses the resize instead.
 * It also answers the two requests that this file would act on, which would
 * otherwise do nothing: to link a design, and to design a bin that was just drawn.
 *
 * Import it by its path. In the barrel it could move into the file it replaces.
 */
export function DesignLinkingFallback() {
  const tRef = useLatestRef(useTranslation());
  const linking = useLinkingStore((s) => s.pendingLinkDesign !== null);
  const drawn = useInteractionStore((s) => s.newDesignBinId !== null);

  useEffect(() => {
    const sayNotUpdated = (): void => {
      useToastStore.getState().addToast({
        key: 'design-linking-fallback',
        message: tRef.current('designLinking.toast.designUpdateFailed'),
        type: 'error',
        duration: 8000,
        action: {
          label: tRef.current('pwaUpdate.reload'),
          onClick: () => reloadApp(RELOAD_REASON),
        },
      });
    };
    // Other edits can have followed these, so there may be no undo step to take back.
    if (takeHeldResizes(useLayoutStore.getState().layout.bins).length > 0) sayNotUpdated();

    const designs = new Set<string>();
    let step: HistoryEntry | undefined;
    // A resize sends its events and makes its undo step in one task, in either
    // order. When the layout refuses all of it, the last step is an older action.
    const offHistory = useHistoryStore.subscribe(({ past }, before) => {
      const made = past.at(-1);
      if (made === undefined || before.past.includes(made)) return;
      step = made;
      queueMicrotask(() => {
        if (designs.size === 0) step = undefined;
      });
    });
    const offResized = onSyncEvent<BinResizedEvent>('bin-resized', ({ linkedDesignId }) => {
      designs.add(linkedDesignId);
      if (designs.size > 1) return;
      queueMicrotask(() => {
        const taken = takeBack(step, designs);
        designs.clear();
        step = undefined;
        if (taken) sayNotUpdated();
      });
    });
    return () => {
      offHistory();
      offResized();
    };
  }, [tRef]);

  return (
    <LoadFailureDialog
      isOpen={linking || drawn}
      reason={RELOAD_REASON}
      onClose={() => {
        useLinkingStore.getState().hideLinkDesignDialog();
        useInteractionStore.getState().takeNewDesignBin();
      }}
    />
  );
}
