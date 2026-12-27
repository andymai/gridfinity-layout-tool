import type { SyncableDimensions } from '../types';

/** Stable key for a dimension triple, used to remember a declined sync. */
export function syncDeclineKey(d: SyncableDimensions): string {
  return `${d.width}x${d.depth}x${d.height}`;
}
