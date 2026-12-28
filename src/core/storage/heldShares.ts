import type { CloudShareInfo, LayoutEntry, LayoutLibrary } from '@/core/types';

interface HeldShare {
  readonly cloudShare: CloudShareInfo | undefined;
  /**
   * The delete tokens of the stored links that this change may replace, and
   * undefined for no link. Not the share ids: a layout that is shared again gets
   * the id of its old share.
   */
  replaces: ReadonlySet<string | undefined>;
}

const held = new Map<string, HeldShare>();

/** @param replaced - The link that the change was made to */
export function holdShare(
  id: string,
  cloudShare: CloudShareInfo | undefined,
  replaced: CloudShareInfo | undefined
): void {
  const earlier = held.get(id)?.replaces ?? [];
  held.set(id, { cloudShare, replaces: new Set([...earlier, replaced?.deleteToken]) });
}

export function withShare(entry: LayoutEntry, cloudShare: CloudShareInfo | undefined): LayoutEntry {
  if (cloudShare) return { ...entry, cloudShare };
  const { cloudShare: _removed, ...rest } = entry;
  return rest;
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

/** The library that storage holds, with the share changes that it refused. */
export function withHeldShares(stored: LayoutLibrary): LayoutLibrary {
  if (held.size === 0) return stored;
  return {
    ...stored,
    entries: stored.entries.map((entry) => {
      const share = held.get(entry.id);
      return share ? withShare(entry, resolveShare(share, entry.cloudShare)) : entry;
    }),
  };
}

/**
 * The held changes in one write of the index. The write can read storage late, or
 * again on a new connection, so `on` takes the changes that are held at that time.
 */
export function sharesForWrite() {
  let used: (readonly [string, HeldShare])[] = [];
  return {
    /** {@link withHeldShares}, or null as during a data clear, when nothing is written. */
    on(stored: LayoutLibrary | null): LayoutLibrary | null {
      used = [...held].filter(([id]) => stored?.entries.some((entry) => entry.id === id));
      return stored && withHeldShares(stored);
    },
    /** For after the commit: storage has the changes now. */
    release(): void {
      for (const [id, share] of used) if (held.get(id) === share) held.delete(id);
    },
  };
}
