import type { CloudShareInfo, LayoutLibrary } from '@/core/types';

interface HeldShare {
  readonly cloudShare: CloudShareInfo | undefined;
  // The delete tokens of the stored links that this change may replace, and undefined for
  // no link. Not the share ids: a layout that is shared again gets the id of its old share.
  replaces: ReadonlySet<string | undefined>;
}

export type HeldShares = Map<string, HeldShare>;

const held: HeldShares = new Map();

/** @param replaced - The link that the change was made to */
export function holdShare(
  id: string,
  cloudShare: CloudShareInfo | undefined,
  replaced: CloudShareInfo | undefined
): void {
  const earlier = held.get(id)?.replaces ?? [];
  held.set(id, { cloudShare, replaces: new Set([...earlier, replaced?.deleteToken]) });
}

function resolveShare(share: HeldShare, stored?: CloudShareInfo): CloudShareInfo | undefined {
  const { cloudShare } = share;
  if (!cloudShare || !stored) return share.replaces.has(stored?.deleteToken) ? cloudShare : stored;
  if (stored.deleteToken !== cloudShare.deleteToken) {
    return stored.sharedAt <= cloudShare.sharedAt ? cloudShare : stored;
  }
  // Storage has this link now, so a later list without it means that a tab removed it.
  share.replaces = new Set();
  return (stored.lastUpdatedAt ?? 0) <= (cloudShare.lastUpdatedAt ?? 0) ? cloudShare : stored;
}

/**
 * The library that storage holds, with the share changes that it refused. A write can read
 * storage late or again, so it calls this in its transaction, and releases `used` after it.
 */
export function withHeldShares(stored: LayoutLibrary, used?: HeldShares): LayoutLibrary {
  return {
    ...stored,
    entries: stored.entries.map((entry) => {
      const share = held.get(entry.id);
      if (!share) return entry;
      used?.set(entry.id, share);
      return { ...entry, cloudShare: resolveShare(share, entry.cloudShare) };
    }),
  };
}

export function releaseShares(used: HeldShares): void {
  for (const [id, share] of used) if (held.get(id) === share) held.delete(id);
}
