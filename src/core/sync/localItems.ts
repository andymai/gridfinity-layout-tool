import type { SyncAdapters, SyncKind } from './adapters/types';

/**
 * Whether a kind's items count toward the number a sign-in, sign-out or
 * delete-account prompt shows. Settings are not something a maker would count
 * among their layouts and designs, and a wipe leaves their values in place.
 */
export function isCountedKind(kind: SyncKind): boolean {
  return kind !== 'settings';
}

export async function countLocalItems(adapters: SyncAdapters): Promise<number> {
  // Iterated rather than destructured per kind: a new SyncKind that is missed
  // here under-reports what the prompt is about.
  const kinds = (Object.keys(adapters) as SyncKind[]).filter(isCountedKind);
  const lists = await Promise.all(kinds.map((kind) => adapters[kind].list()));
  return lists.reduce((total, items) => total + items.length, 0);
}
