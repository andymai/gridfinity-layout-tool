import type { CloudShareInfo, LayoutEntry, LayoutLibrary } from '@/core/types';

interface HeldShare {
  readonly cloudShare: CloudShareInfo | undefined;
  readonly at: number;
}

export type HeldShares = ReadonlyMap<string, HeldShare>;

const held = new Map<string, HeldShare>();

export function holdShare(id: string, cloudShare: CloudShareInfo | undefined): void {
  held.set(id, { cloudShare, at: Date.now() });
}

function isNewerThan(entry: LayoutEntry, share: HeldShare): boolean {
  const current = entry.cloudShare;
  return (
    current !== undefined && current.id !== share.cloudShare?.id && current.sharedAt > share.at
  );
}

export function heldShares(): HeldShares {
  return new Map(held);
}

export function releaseShares(stored: HeldShares): void {
  for (const [id, share] of stored) {
    if (held.get(id) === share) held.delete(id);
  }
}

export function withShare(entry: LayoutEntry, cloudShare: CloudShareInfo | undefined): LayoutEntry {
  if (cloudShare) return entry.cloudShare === cloudShare ? entry : { ...entry, cloudShare };
  if (!('cloudShare' in entry)) return entry;
  const { cloudShare: _removed, ...rest } = entry;
  return rest;
}

export function withHeldShares(library: LayoutLibrary, shares: HeldShares = held): LayoutLibrary {
  if (shares.size === 0) return library;
  return {
    ...library,
    entries: library.entries.map((entry) => {
      const share = shares.get(entry.id);
      return share && !isNewerThan(entry, share) ? withShare(entry, share.cloudShare) : entry;
    }),
  };
}

export function _resetHeldShares(): void {
  held.clear();
}
