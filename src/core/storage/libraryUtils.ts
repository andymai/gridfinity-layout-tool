import type { LayoutEntry, LayoutLibrary } from '@/core/types';

/**
 * Find a library entry by layout ID.
 *
 * @param library - The layout library to search
 * @param layoutId - The ID of the layout to find
 * @returns The entry and its index, or null if not found
 */
export function findLibraryEntry(
  library: LayoutLibrary,
  layoutId: string
): { entry: LayoutEntry; index: number } | null {
  const index = library.entries.findIndex((e) => e.id === layoutId);
  if (index === -1) {
    return null;
  }
  return { entry: library.entries[index], index };
}

/**
 * Update a single library entry immutably by its index.
 *
 * This replaces the common pattern:
 * ```ts
 * const updatedLibrary = {
 *   ...library,
 *   entries: [
 *     ...library.entries.slice(0, entryIndex),
 *     updatedEntry,
 *     ...library.entries.slice(entryIndex + 1),
 *   ],
 * };
 * ```
 *
 * @param library - The current library state
 * @param entryIndex - The index of the entry to update
 * @param updates - Partial updates to apply to the entry
 * @returns New library with the updated entry
 */
export function updateLibraryEntryAtIndex(
  library: LayoutLibrary,
  entryIndex: number,
  updates: Partial<LayoutEntry>
): LayoutLibrary {
  const existingEntry = library.entries[entryIndex];
  const updatedEntry: LayoutEntry = {
    ...existingEntry,
    ...updates,
  };

  return {
    ...library,
    entries: [
      ...library.entries.slice(0, entryIndex),
      updatedEntry,
      ...library.entries.slice(entryIndex + 1),
    ],
  };
}

/**
 * `library` with the entries of the other layouts brought up to `stored`: an
 * entry that another tab saved later stays as stored, and an entry that only
 * storage holds stays in the index. A save then never moves another layout
 * back to an older save, which would let a stale copy of that layout pass the
 * `baseModifiedAt` check of a layout save.
 *
 * @param savedId - The layout whose entry in `library` is the one to keep
 */
export function withStoredEntries(
  library: LayoutLibrary,
  stored: LayoutLibrary | null,
  savedId?: string
): LayoutLibrary {
  if (!stored) return library;
  const storedById = new Map(stored.entries.map((entry) => [entry.id, entry]));
  const entries = library.entries.map((entry) => {
    const storedEntry = storedById.get(entry.id);
    return entry.id !== savedId && storedEntry && storedEntry.modifiedAt > entry.modifiedAt
      ? storedEntry
      : entry;
  });
  const known = new Set(library.entries.map((entry) => entry.id));
  const onlyStored = stored.entries.filter((entry) => !known.has(entry.id));
  return { ...library, entries: [...entries, ...onlyStored] };
}
