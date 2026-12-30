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
  return (id) => earlier.has(id) !== now.has(id) || earlier.get(id) !== now.get(id);
}

interface Timed {
  readonly id: string;
  readonly modifiedAt: number;
}

function withStoredCopies<T extends Timed>(shown: readonly T[], copies: readonly T[]): T[] {
  const ids = new Set(copies.map(({ id }) => id));
  return [...shown.filter(({ id }) => !ids.has(id)), ...copies];
}

function showStoredCopiesOfDeleted(
  known: LayoutLibrary,
  before: LayoutLibrary,
  written: LayoutLibrary
): void {
  const [knownTimes, kept] = [timesIn(known), timesIn(written)];
  const isDeletedUnread = ({ id, modifiedAt }: Timed): boolean =>
    knownTimes.has(id) && !kept.has(id) && modifiedAt > (knownTimes.get(id) ?? 0);
  const entries = before.entries.filter(isDeletedUnread);
  const folders = (before.folders ?? []).filter(isDeletedUnread);
  if (entries.length + folders.length === 0) return;
  const { library } = useLibraryStore.getState();
  setStoredLibrary({
    ...library,
    entries: withStoredCopies(library.entries, entries),
    folders: withStoredCopies(library.folders ?? [], folders),
  });
}

interface LibraryWrite {
  readonly known: LayoutLibrary;
  readonly before: LayoutLibrary | null;
  readonly written: LayoutLibrary;
}

export function showWrittenLibrary(
  shown: LayoutLibrary,
  { known, before, written }: LibraryWrite
): void {
  if (before) showStoredCopiesOfDeleted(known, before, written);
  setStoredLibrary(shown, changedSince(before, written));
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
    const known = useLibraryStore.getState().library;
    const result = await write(known);
    if (isOk(result)) {
      const written = result.value.library;
      showWrittenLibrary(withOpenEntry(written), { known, before, written });
    }
    return result;
  });
}
