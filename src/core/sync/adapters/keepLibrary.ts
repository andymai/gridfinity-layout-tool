import { isErr } from '@/core/result';
import { useLibraryStore } from '@/core/store';
import { saveLibrary } from '@/core/storage';
import type { LayoutLibrary } from '@/core/types';
import { syncPersistError } from './persistError';

interface TakenBack {
  /** What the store gets when the save fails. */
  to: LayoutLibrary;
  /** Runs before the store changes back, so that the change is not sent. */
  suppress: () => void;
}

/**
 * Saves `library`, which the store already has, and takes it back when the save
 * fails. A pull compares the times in memory, so it would never bring an entry
 * again that only looks stored.
 */
export async function keepLibrary(
  library: LayoutLibrary,
  { to, suppress }: TakenBack,
  operation: string,
  id: string
): Promise<void> {
  const result = await saveLibrary(library);
  if (!isErr(result)) return;
  // A newer library in the store holds this change too, and has its own save.
  if (useLibraryStore.getState().library === library) {
    suppress();
    useLibraryStore.getState().setLibrary(to);
  }
  throw syncPersistError(operation, id, result.error);
}
