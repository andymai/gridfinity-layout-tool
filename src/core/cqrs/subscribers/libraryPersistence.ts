/**
 * Library Persistence Event Subscriber
 *
 * Persists cloudShare metadata to IndexedDB immediately when it changes, on that
 * one entry of the stored library. Other library mutations (createEntry,
 * deleteEntry, updateEntry, etc.) are persisted indirectly via
 * {@link useAutoSave}, which atomically saves layout + library together with a
 * 1s debounce.
 *
 * cloudShare needs immediate persistence because it's library-only metadata
 * that wouldn't trigger useAutoSave (which keys off layout changes).
 */

import type { UnsubscribeFn } from '../types';
import type { EventBus } from '../bus/eventBus';
import { useLibraryStore } from '@/core/store/library';
import { holdShare, saveLibraryOverStored } from '@/core/storage';
import { isErr } from '@/core/result';
import type { CloudShareInfo, LayoutId, LayoutLibrary } from '@/core/types';

function persistShare(id: LayoutId, before: LayoutLibrary, cloudShare?: CloudShareInfo): void {
  const { library } = useLibraryStore.getState();
  const linkIn = ({ entries }: LayoutLibrary) => entries.find((entry) => entry.id === id);
  // The answer to a share can come after a delete of the layout.
  if (!linkIn(library)) return;
  holdShare(id, cloudShare, linkIn(before)?.cloudShare);
  void saveLibraryOverStored(library).then((result) => {
    if (isErr(result)) {
      console.warn('[library] Background save failed:', result.error.code, result.error.message);
      return;
    }
    const token = cloudShare?.deleteToken;
    const stored = linkIn(result.value)?.cloudShare;
    const store = useLibraryStore.getState();
    if (stored?.deleteToken === token || linkIn(store.library)?.cloudShare?.deleteToken !== token) {
      return;
    }
    if (stored) store.setCloudShare(id, stored);
    else store.clearCloudShare(id);
  });
}

/**
 * Connect library persistence subscriber to the event bus.
 * Returns an unsubscribe function that removes all subscribers.
 */
export function connectLibraryPersistence(bus: EventBus): UnsubscribeFn {
  const unsubscribers: UnsubscribeFn[] = [];
  // A command changes the store in one step and then publishes its event.
  let before = useLibraryStore.getState().library;
  unsubscribers.push(
    useLibraryStore.subscribe((_state, previous) => {
      before = previous.library;
    })
  );

  unsubscribers.push(
    bus.subscribe('library.cloudShareUpdated', ({ payload }) =>
      persistShare(payload.layoutId, before, payload.shareInfo)
    )
  );
  unsubscribers.push(
    bus.subscribe('library.cloudShareCleared', ({ payload }) =>
      persistShare(payload.layoutId, before)
    )
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}
