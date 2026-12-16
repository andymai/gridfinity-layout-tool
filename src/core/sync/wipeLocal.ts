import { clearStoredLayouts } from '@/core/storage';
import { queueLibraryWrite } from '@/core/store';
import type { SyncAdapters, SyncKind } from './adapters/types';

/**
 * Removes a person's synced items, and what is stored for them alone, from this
 * device. Every open tab still shows them, so it must run in `runDataClear`.
 */
export async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  const kinds = Object.keys(adapters) as SyncKind[];
  for (const kind of kinds) {
    const adapter = adapters[kind];
    if (adapter.wipe) {
      await adapter.wipe();
      continue;
    }
    for (const item of await adapter.list()) {
      await adapter.applyRemoteDelete(item.id, { keepOpen: true });
    }
  }
  // The layout adapter removes only the entries, because a layout that another
  // device deleted stays in storage.
  await queueLibraryWrite(() => clearStoredLayouts());
  // Items of several kinds can share a file.
  for (const kind of kinds) await adapters[kind].removeUnusedFiles?.();
}
