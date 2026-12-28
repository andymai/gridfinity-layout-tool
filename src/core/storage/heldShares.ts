import { isErr } from '@/core/result';
import type { CloudShareInfo, LayoutLibrary } from '@/core/types';

interface HeldShare {
  readonly cloudShare: CloudShareInfo | undefined;
  // The delete tokens of the stored links that this change may replace, and undefined for
  // no link. Not the share ids: a layout that is shared again gets the id of its old share.
  replaces: ReadonlySet<string | undefined>;
}

interface UsedShare {
  readonly share: HeldShare;
  readonly beaten?: CloudShareInfo;
}

export type HeldShares = Map<string, UsedShare>;

const held = new Map<string, HeldShare>();

const REMOVE_FAILED = '[share] Could not remove a replaced share:';

function removeFromServer({ id, deleteToken }: CloudShareInfo): void {
  import('@/core/api/share')
    .then(({ deleteShare }) => deleteShare(id, deleteToken))
    .then((result) => {
      if (isErr(result)) console.warn(REMOVE_FAILED, result.error.code, result.error.message);
    })
    .catch((error: unknown) => {
      console.warn(REMOVE_FAILED, 'IMPORT_FAILED', String(error));
    });
}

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

function linkOf(
  id: string,
  stored?: CloudShareInfo,
  used?: HeldShares
): CloudShareInfo | undefined {
  const share = held.get(id);
  if (!share) return stored;
  const link = resolveShare(share, stored);
  const { cloudShare } = share;
  if (cloudShare && link !== cloudShare && cloudShare.deleteToken !== link?.deleteToken) {
    held.delete(id);
    removeFromServer(cloudShare);
    return link;
  }
  const beaten = stored && link?.deleteToken !== stored.deleteToken ? stored : undefined;
  used?.set(id, { share, beaten: link && beaten });
  return link;
}

/**
 * The library that storage holds, with the share changes that it refused. A write can read
 * storage late or again, so it calls this in its transaction, and releases `used` after it.
 */
export function withHeldShares(stored: LayoutLibrary, used?: HeldShares): LayoutLibrary {
  used?.clear();
  return {
    ...stored,
    entries: stored.entries.map((entry) => {
      if (!held.has(entry.id)) return entry;
      return { ...entry, cloudShare: linkOf(entry.id, entry.cloudShare, used) };
    }),
  };
}

export function releaseShares(used: HeldShares): void {
  for (const [id, { share, beaten }] of used) {
    if (held.get(id) === share) held.delete(id);
    if (beaten) removeFromServer(beaten);
  }
}
