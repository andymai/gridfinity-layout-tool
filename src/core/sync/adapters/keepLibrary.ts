import { isErr } from '@/core/result';
import { useLibraryStore, withOpenEntry } from '@/core/store';
import { saveLibraryOverStored } from '@/core/storage';
import type { LayoutLibrary } from '@/core/types';
import { syncPersistError } from './persistError';

interface PulledChange {
  /** The library before the change. The store gets it back when the save fails. */
  from: LayoutLibrary;
  change: (current: LayoutLibrary) => LayoutLibrary;
  /** Runs before each change of the store, so that the change is not sent. */
  suppress: () => void;
}

/**
 * Saves a pulled change that the store already shows as `shown`, and takes it
 * back when the save fails. A pull compares the times in memory, so it would
 * never bring a change again that only looks stored.
 */
export async function keepLibrary(
  shown: LayoutLibrary,
  { from, change, suppress }: PulledChange,
  id: string
): Promise<void> {
  const { setLibrary } = useLibraryStore.getState();
  const saved = await saveLibraryOverStored(from, change);
  if (!isErr(saved)) {
    suppress();
    setLibrary(withOpenEntry(saved.value));
    return;
  }
  // A newer library in the store holds this change too, and has its own save.
  if (useLibraryStore.getState().library === shown) {
    suppress();
    setLibrary(from);
  }
  throw syncPersistError('saveLibraryOverStored', id, saved.error);
}
