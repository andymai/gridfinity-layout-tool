import { UNMADE_DELETES_KEY } from '@/core/storage/storageKeys';

const MAX_KEPT = 500;

function read(): Record<string, number> {
  try {
    const raw = localStorage.getItem(UNMADE_DELETES_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

export function noteUnmadeDelete(id: string, modifiedAt: number): void {
  const removals = read();
  const at = Math.max(modifiedAt, removals[id] ?? -Infinity);
  const kept = Object.entries(removals)
    .filter(([key]) => key !== id)
    .slice(-(MAX_KEPT - 1));
  try {
    localStorage.setItem(
      UNMADE_DELETES_KEY,
      JSON.stringify(Object.fromEntries([...kept, [id, at]]))
    );
  } catch {
    return;
  }
}

export function forgetUnmadeDelete(id: string, modifiedAt: number): void {
  const removals = read();
  const at = removals[id];
  if (typeof at !== 'number' || modifiedAt > at) return;
  const { [id]: _forgotten, ...kept } = removals;
  try {
    localStorage.setItem(UNMADE_DELETES_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}

export function isUnmadeDelete(id: string, modifiedAt: number | undefined): boolean {
  const at = read()[id];
  return typeof at === 'number' && modifiedAt !== undefined && modifiedAt <= at;
}
