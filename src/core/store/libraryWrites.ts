import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import { loadLibraryAsync } from '@/core/storage';
import { inFolderOf } from '@/core/storage/libraryFolders';
import type { LayoutLibrary } from '@/core/types';
import { useLayoutStore } from './layout';
import { setStoredLibrary, useLibraryStore } from './library';

let tail: Promise<void> | null = null;

const settle = (): void => undefined;

/**
 * Runs `write` after every library write queued before it settles, and gives
 * it the library as it is then. When nothing is queued, `write` starts at once.
 *
 * A write that reads the library, awaits storage, and then stores a library
 * made from what it read drops every change that lands during the await. Each
 * write of that kind goes through this queue, and stores its library before it
 * resolves.
 *
 * A write must not await another queued write: the other write waits for this
 * one, so neither finishes.
 */
export function queueLibraryWrite<T>(
  write: (library: LayoutLibrary) => T | Promise<T>
): Promise<T> {
  const run = (): T | Promise<T> => write(useLibraryStore.getState().library);
  const turn = tail
    ? tail.then(run)
    : new Promise<T>((resolve) => {
        resolve(run());
      });
  const settled = turn.then(settle, settle);
  tail = settled;
  void settled.then(() => {
    if (tail === settled) tail = null;
  });
  return turn;
}

/**
 * `library` with the open layout's entry as the store has it. A write
 * of another layout can return another tab's later entry for the open layout, and
 * only a catch-up moves that entry on, because it brings the open copy along.
 * The entry's folder is no part of that copy, and `library` can lack the old one.
 */
export function withOpenEntry(library: LayoutLibrary): LayoutLibrary {
  const { activeLayoutId } = useLayoutStore.getState();
  const own = useLibraryStore
    .getState()
    .library.entries.find((entry) => entry.id === activeLayoutId);
  if (!own) return library;
  return {
    ...library,
    entries: library.entries.map((entry) => (entry.id === own.id ? inFolderOf(own, entry) : entry)),
  };
}

function timesIn(library: LayoutLibrary): ReadonlyMap<string, number> {
  const items = [...library.entries, ...(library.folders ?? [])];
  return new Map(items.map(({ id, modifiedAt }) => [id, modifiedAt]));
}

/**
 * Tells what a write over the stored library `before` changed. A save of another
 * tab after the read of `before` counts too, and everything counts when that
 * read failed: a change that is sent twice does no harm, one that is not sent is
 * lost to the account.
 */
function changedSince(
  before: LayoutLibrary | null,
  written: LayoutLibrary
): (id: string) => boolean {
  if (!before) return () => true;
  const [earlier, now] = [timesIn(before), timesIn(written)];
  return (id) => earlier.get(id) !== now.get(id);
}

/**
 * {@link queueLibraryWrite} for the atomic storage operations, which return the
 * library they saved: a success puts that library in the store, {@link withOpenEntry}.
 */
export function writeLibrary<T extends { library: LayoutLibrary }, E>(
  write: (library: LayoutLibrary) => Promise<Result<T, E>>
): Promise<Result<T, E>> {
  return queueLibraryWrite(async () => {
    const before = await loadLibraryAsync();
    const result = await write(useLibraryStore.getState().library);
    if (isOk(result)) {
      const written = result.value.library;
      setStoredLibrary(withOpenEntry(written), changedSince(before, written));
    }
    return result;
  });
}
