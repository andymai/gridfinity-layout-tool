import type { LayoutEntry, LayoutLibrary } from '@/core/types';

export function isUsableIndex(stored: unknown): stored is LayoutLibrary {
  const index = stored as Partial<LayoutLibrary> | null | undefined;
  if (!index?.version || !index.activeLayoutId || !Array.isArray(index.entries)) return false;
  const entries: readonly (Partial<LayoutEntry> | null)[] = index.entries;
  return entries.length > 0 && entries.every((entry) => typeof entry?.id === 'string');
}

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
