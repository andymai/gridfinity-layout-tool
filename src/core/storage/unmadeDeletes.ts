import { STARTED_LIST_KEY, UNMADE_DELETES_KEY } from '@/core/storage/storageKeys';
import type { LayoutLibrary } from '@/core/types';

const MAX_KEPT = 500;

function read(): Record<string, number> {
  try {
    const raw = localStorage.getItem(UNMADE_DELETES_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    // The storage is blocked, or its text is broken. Sync sends the delete of an item with no note.
    return {};
  }
}

function write(removals: Record<string, number>): void {
  try {
    localStorage.setItem(UNMADE_DELETES_KEY, JSON.stringify(removals));
  } catch {
    // The storage is full or blocked. Sync sends the delete of an item with no note.
  }
}

export function noteUnmadeDelete(id: string, modifiedAt: number): void {
  const removals = read();
  const at = Math.max(modifiedAt, removals[id] ?? -Infinity);
  const kept = Object.entries(removals)
    .filter(([key]) => key !== id)
    .slice(-(MAX_KEPT - 1));
  write(Object.fromEntries([...kept, [id, at]]));
}

export function forgetUnmadeDelete(id: string, modifiedAt = -Infinity): void {
  const removals = read();
  const at = removals[id];
  if (typeof at !== 'number' || modifiedAt > at) return;
  const { [id]: _forgotten, ...kept } = removals;
  write(kept);
}

export function noteStartedList(layoutId: string): void {
  try {
    localStorage.setItem(STARTED_LIST_KEY, layoutId);
  } catch {
    return;
  }
}

export function startsNewList(before: LayoutLibrary, after: LayoutLibrary): boolean {
  let started: string | null;
  try {
    started = localStorage.getItem(STARTED_LIST_KEY);
  } catch {
    return false;
  }
  const lists = (library: LayoutLibrary): boolean =>
    library.entries.some((entry) => entry.id === started);
  return started !== null && !lists(before) && lists(after);
}

export function isUnmadeDelete(id: string, modifiedAt: number | undefined): boolean {
  const at = read()[id];
  return typeof at === 'number' && modifiedAt !== undefined && modifiedAt <= at;
}
