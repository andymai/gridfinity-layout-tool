import {
  forgetUnsynced,
  lastRestored,
  linkCopyId,
  linkDesignId,
  noteRestored,
  noteUnsynced,
  restoredCopies,
  unsyncedRestores,
  waitingRestores,
} from '@/core/storage/restoredDesigns';
import type { DesignId } from '@/core/types';
import type {
  DesignAdapter,
  DesignSyncPayload,
  SyncableItem,
  SyncKind,
} from '@/core/sync/adapters/types';
import { repointLayouts } from '@/core/sync/repointLayouts';

interface AccountEntry {
  readonly modifiedAt: number;
  readonly deletedAt?: number;
}

type AccountIndex = Partial<Record<SyncKind, Record<string, AccountEntry>>>;
type LocalDesigns = ReadonlyMap<string, SyncableItem<DesignSyncPayload>>;

interface AccountCopy {
  readonly envelope: { readonly design?: unknown; readonly schemaVersion: number };
}

interface SetAsideContext {
  readonly adapter: DesignAdapter;
  readonly account: AccountIndex;
  readonly isMerge: boolean;
  readonly download: (id: string, listedAt: number) => Promise<AccountCopy | 'retry' | null>;
  readonly write: (op: () => Promise<void>) => Promise<void>;
  readonly onFailure: (id: string, error: unknown) => void;
}

const isIn = (index: Record<string, AccountEntry> | undefined, id: string): boolean =>
  index !== undefined && Object.hasOwn(index, id);

const listed = async (adapter: DesignAdapter): Promise<LocalDesigns> =>
  new Map((await adapter.list()).map((item) => [item.id, item]));

export const hasLinkDesigns = (): boolean =>
  unsyncedRestores().length > 0 || restoredCopies().length > 0;

export function holdLinkDesigns(): void {
  for (const id of unsyncedRestores()) noteUnsynced(id, true);
}

function neverSent({ designs }: AccountIndex, here: LocalDesigns): DesignId[] {
  return restoredCopies()
    .filter(({ id, updatedAt }) => {
      const item = here.get(id);
      if (!item || !designs || !isIn(designs, id)) return false;
      const { modifiedAt, deletedAt } = designs[id];
      const isAsRestored = Date.parse(updatedAt) === item.modifiedAt;
      return isAsRestored && deletedAt === undefined && item.modifiedAt > modifiedAt;
    })
    .map(({ id }) => id);
}

function freeCopy(id: DesignId, { designs }: AccountIndex, here: LocalDesigns): number {
  for (let copy = 1; ; copy += 1) {
    const candidate = linkCopyId(id, copy);
    if (!isIn(designs, candidate) && !here.has(candidate)) return copy;
  }
}

async function isConflict(
  { adapter, account, download }: SetAsideContext,
  id: DesignId,
  item: SyncableItem<DesignSyncPayload>
): Promise<boolean | 'retry'> {
  const { designs } = account;
  if (!designs || !isIn(designs, id)) return false;
  const { modifiedAt, deletedAt } = designs[id];
  if (deletedAt !== undefined) return item.modifiedAt < deletedAt;
  const copy = await download(id, modifiedAt);
  if (copy === 'retry') return 'retry';
  if (copy?.envelope.design === undefined) return false;
  const { design, schemaVersion } = copy.envelope;
  if (await adapter.holdsSame?.(id, design, schemaVersion)) {
    forgetUnsynced(id);
    return false;
  }
  return true;
}

async function setAside(
  { adapter, account }: SetAsideContext,
  id: DesignId,
  here: LocalDesigns
): Promise<void> {
  const linkId = linkDesignId(id);
  const copy = freeCopy(linkId, account, here);
  const newId = linkCopyId(linkId, copy);
  noteUnsynced(newId);
  const copied = await adapter.copyTo?.(id, newId, (kind, itemId) => isIn(account[kind], itemId));
  if (!copied) {
    forgetUnsynced(newId);
    return;
  }
  const last = lastRestored(linkId);
  const isAsRestored =
    last !== null &&
    linkCopyId(linkId, last.copy) === id &&
    Date.parse(last.updatedAt) === copied.from;
  if (isAsRestored) noteRestored(linkId, { copy, updatedAt: new Date(copied.to).toISOString() });
  await repointLayouts(id, newId, (layoutId) => isIn(account.layouts, layoutId));
  await adapter.applyRemoteDelete(id);
}

export async function setLinkDesignsAside(context: SetAsideContext): Promise<ReadonlySet<string>> {
  const { adapter, account } = context;
  const waiting = new Set<string>();
  if (!adapter.copyTo || !hasLinkDesigns()) return waiting;
  const unsynced = unsyncedRestores();
  const older = context.isMerge ? neverSent(account, await listed(adapter)) : [];
  for (const id of new Set([...unsynced, ...older])) {
    try {
      const here = isIn(account.designs, id) ? await listed(adapter) : null;
      const item = here?.get(id);
      const conflict = item ? await isConflict(context, id, item) : false;
      if (conflict === 'retry') waiting.add(id);
      else if (conflict && here) await context.write(() => setAside(context, id, here));
    } catch (error: unknown) {
      waiting.add(id);
      context.onFailure(id, error);
    }
    if (waiting.has(id)) noteUnsynced(id, true);
    else if (waitingRestores().has(id)) noteUnsynced(id, false);
  }
  return waiting;
}
