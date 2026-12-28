import { joinLinks, linksOf } from '@/core/shareLinks';
import type { CloudShareInfo, LayoutLibrary, ShareLink } from '@/core/types';

interface HeldShare {
  readonly links: readonly ShareLink[];
  readonly added: Set<string>;
  readonly removed: ReadonlySet<string>;
}

export type HeldShares = Map<string, HeldShare>;

const held: HeldShares = new Map();

const tokensOf = (share: CloudShareInfo | undefined): Set<string> =>
  new Set(linksOf(share).map(({ deleteToken }) => deleteToken));

/** @param replaced - The link that the change was made to */
export function holdShare(
  id: string,
  cloudShare: CloudShareInfo | undefined,
  replaced: CloudShareInfo | undefined
): void {
  const earlier = held.get(id);
  const [before, after] = [tokensOf(replaced), tokensOf(cloudShare)];
  held.set(id, {
    links: linksOf(cloudShare),
    added: new Set([...after].filter((token) => !before.has(token) || earlier?.added.has(token))),
    removed: new Set([
      ...(earlier?.removed ?? []),
      ...[...before].filter((token) => !after.has(token)),
    ]),
  });
}

function resolveShare(
  { links, added, removed }: HeldShare,
  stored?: CloudShareInfo
): CloudShareInfo | undefined {
  const kept = linksOf(stored).flatMap((link) => {
    const { deleteToken, lastUpdatedAt = 0 } = link;
    added.delete(deleteToken);
    if (removed.has(deleteToken)) return [];
    const own = links.find((one) => one.deleteToken === deleteToken);
    return own && lastUpdatedAt <= (own.lastUpdatedAt ?? 0) ? own : link;
  });
  return joinLinks([...links.filter(({ deleteToken }) => added.has(deleteToken)), ...kept]);
}

export const holdsShareOf = ({ entries }: LayoutLibrary): boolean =>
  entries.some(({ id }) => held.has(id));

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
