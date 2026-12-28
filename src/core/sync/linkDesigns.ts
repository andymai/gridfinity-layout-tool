import { useLibraryStore } from '@/core/store';
import {
  forgetUnsynced,
  lastRestored,
  layoutsFromHere,
  linkCopyId,
  linkDesignId,
  noteRestored,
  noteUnsynced,
  unsyncedRestores,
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

interface AccountCopy {
  readonly envelope: { readonly design?: unknown; readonly schemaVersion: number };
}

interface SetAsideContext {
  readonly adapter: DesignAdapter;
  readonly account: AccountIndex;
  readonly download: (id: string) => Promise<AccountCopy | 'retry' | null>;
  readonly write: (op: () => Promise<void>) => Promise<void>;
  readonly onFailure: (id: string, error: unknown) => void;
}

const isIn = (index: Record<string, AccountEntry> | undefined, id: string): boolean =>
  index !== undefined && Object.hasOwn(index, id);

const layoutsNotIn = ({ layouts }: AccountIndex): string[] =>
  useLibraryStore
    .getState()
    .library.entries.map(({ id }) => String(id))
    .filter((id) => !isIn(layouts, id));

function freeCopy(
  id: DesignId,
  { designs }: AccountIndex,
  here: ReadonlyMap<string, unknown>
): number {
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
  const { deletedAt } = designs[id];
  if (deletedAt !== undefined) return item.modifiedAt < deletedAt;
  const copy = await download(id);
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
  item: SyncableItem<DesignSyncPayload>,
  here: ReadonlyMap<string, unknown>
): Promise<void> {
  const linkId = linkDesignId(id);
  const copy = freeCopy(linkId, account, here);
  const newId = linkCopyId(linkId, copy);
  noteUnsynced(newId);
  const copiedAt = await adapter.copyTo?.(id, newId, (versionId) =>
    isIn(account.designVersions, versionId)
  );
  if (typeof copiedAt !== 'number') {
    forgetUnsynced(newId);
    return;
  }
  const last = lastRestored(linkId);
  const isAsRestored =
    last !== null &&
    linkCopyId(linkId, last.copy) === id &&
    Date.parse(last.updatedAt) === item.modifiedAt;
  if (isAsRestored) noteRestored(linkId, { copy, updatedAt: new Date(copiedAt).toISOString() });
  const fromHere = new Set(layoutsFromHere(id));
  await repointLayouts(
    id,
    newId,
    (layoutId) => isIn(account.layouts, layoutId) && !fromHere.has(layoutId)
  );
  await adapter.applyRemoteDelete(id);
}

export async function setLinkDesignsAside(context: SetAsideContext): Promise<ReadonlySet<string>> {
  const waiting = new Set<string>();
  const unsynced = unsyncedRestores().filter((id) => isIn(context.account.designs, id));
  if (unsynced.length === 0 || !context.adapter.copyTo) return waiting;
  for (const id of unsynced) {
    const here = new Map((await context.adapter.list()).map((item) => [item.id, item]));
    const item = here.get(id);
    if (!item) continue;
    try {
      const conflict = await isConflict(context, id, item);
      if (conflict === 'retry') waiting.add(id);
      else if (conflict) await context.write(() => setAside(context, id, item, here));
    } catch (error: unknown) {
      waiting.add(id);
      context.onFailure(id, error);
    }
    if (waiting.has(id)) noteUnsynced(id, layoutsNotIn(context.account));
  }
  return waiting;
}
