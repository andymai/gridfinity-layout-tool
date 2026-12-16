import { clearEventLogBestEffort } from '@/core/cqrs/store/eventDb';
import { clearStoredLayouts } from '@/core/storage';
import { stopSavesInOtherTabs } from '@/core/storage/dataCleared';
import { queueLibraryWrite } from '@/core/store';
import type { SyncAdapters, SyncKind } from './adapters/types';

/**
 * Removes a person's synced items and the history of their edits from this
 * device. The page still shows them afterwards, so the caller leaves it with
 * `leaveWipedPages`.
 */
export async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  for (const kind of Object.keys(adapters) as SyncKind[]) {
    const adapter = adapters[kind];
    for (const item of await adapter.list()) {
      await adapter.applyRemoteDelete(item.id, { keepOpen: true });
    }
  }
  // The layout adapter removes only the entries, because a layout that another
  // device deleted stays in storage.
  await queueLibraryWrite(() => clearStoredLayouts());
  stopSavesInOtherTabs();
  await clearEventLogBestEffort();
}
