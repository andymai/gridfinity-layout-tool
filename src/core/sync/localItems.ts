import { createLogger } from '@/core/logger';
import type { SyncAdapters, SyncKind } from './adapters/types';

const log = createLogger('SyncItems');

/**
 * Whether a kind's items count toward the number a sign-in, sign-out or
 * delete-account prompt shows. Settings are not something a maker would count
 * among their layouts and designs, and a wipe leaves their values in place.
 */
export function isCountedKind(kind: SyncKind): boolean {
  return kind !== 'settings';
}

/** Null when a kind cannot be read: the prompt must open all the same, and must not name a wrong number. */
export async function countLocalItems(adapters: SyncAdapters): Promise<number | null> {
  // Iterated rather than destructured per kind: a new SyncKind that is missed
  // here under-reports what the prompt is about.
  const kinds = (Object.keys(adapters) as SyncKind[]).filter(isCountedKind);
  const counts = await Promise.all(
    kinds.map(async (kind) => {
      try {
        return (await adapters[kind].list()).length;
      } catch (error: unknown) {
        log.warn('Could not count the items on this device', { kind, error: String(error) });
        return null;
      }
    })
  );
  return counts.reduce<number | null>(
    (total, count) => (total === null || count === null ? null : total + count),
    0
  );
}
