import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import { inFolderOf } from '@/core/storage/libraryFolders';
import type { LayoutLibrary } from '@/core/types';
import { useLayoutStore } from './layout';
import { useLibraryStore } from './library';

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

/**
 * {@link queueLibraryWrite} for the atomic storage operations, which return the
 * library they saved: a success puts that library in the store, {@link withOpenEntry}.
 */
export function writeLibrary<T extends { library: LayoutLibrary }, E>(
  write: (library: LayoutLibrary) => Promise<Result<T, E>>
): Promise<Result<T, E>> {
  return queueLibraryWrite(async (library) => {
    const result = await write(library);
    if (isOk(result)) useLibraryStore.getState().setLibrary(withOpenEntry(result.value.library));
    return result;
  });
}
