import { clearStoredLayouts, runDataClear } from '@/core/storage';
import { queueLibraryWrite } from '@/core/store';
import type { SyncAdapters, SyncKind } from './adapters/types';

/** The stores that `clearStoredLayouts` empties hold these. */
const STORED_WITH_LAYOUTS = new Set<SyncKind>(['layouts', 'folders']);

/**
 * `runDataClear` in the library's write queue. A write ahead of it can hold a
 * design save that waits for a clear to end, so the clear must not start before
 * that write is done. A save of the open layout behind it finds out whether the
 * clear failed, and that the layout then still needs the save.
 */
export function runWipe(wipe: () => Promise<void>): Promise<void> {
  return queueLibraryWrite(() => runDataClear(wipe));
}

/**
 * Removes a person's synced items, and what is stored for them alone, from this
 * device. Every open tab still shows them, so it must run in {@link runWipe}.
 */
export async function wipeLocal(adapters: SyncAdapters): Promise<void> {
  const kinds = Object.keys(adapters) as SyncKind[];
  for (const kind of kinds) {
    if (STORED_WITH_LAYOUTS.has(kind)) continue;
    const adapter = adapters[kind];
    if (adapter.wipe) {
      await adapter.wipe();
      continue;
    }
    for (const item of await adapter.list()) {
      await adapter.applyRemoteDelete(item.id);
    }
  }
  // Items of several kinds can share a file.
  for (const kind of kinds) await adapters[kind].removeUnusedFiles?.();
  // Last and all at once: a wipe that fails leaves this tab in use, and edits to
  // an open layout that storage has no entry for are not saved.
  await clearStoredLayouts();
}
