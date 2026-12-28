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
import { saveLibraryOverStored } from '@/core/storage';
import { isErr } from '@/core/result';
import type { CloudShareInfo, LayoutId } from '@/core/types';

function persistShare(id: LayoutId, cloudShare: CloudShareInfo | undefined): void {
  void saveLibraryOverStored(useLibraryStore.getState().library, (current) => ({
    ...current,
    entries: current.entries.map((entry) => (entry.id === id ? { ...entry, cloudShare } : entry)),
  })).then((result) => {
    if (isErr(result)) {
      console.warn('[library] Background save failed:', result.error.code, result.error.message);
    }
  });
}

/**
 * Connect library persistence subscriber to the event bus.
 * Returns an unsubscribe function that removes all subscribers.
 */
export function connectLibraryPersistence(bus: EventBus): UnsubscribeFn {
  const unsubscribers: UnsubscribeFn[] = [];

  unsubscribers.push(
    bus.subscribe('library.cloudShareUpdated', ({ payload }) =>
      persistShare(payload.layoutId, payload.shareInfo)
    )
  );
  unsubscribers.push(
    bus.subscribe('library.cloudShareCleared', ({ payload }) =>
      persistShare(payload.layoutId, undefined)
    )
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}
