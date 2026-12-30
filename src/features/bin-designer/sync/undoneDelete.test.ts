// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { map } from '@/core/result';
import {
  createLayoutEntry,
  deleteLayoutToRestore,
  loadLayoutAsync,
  restoreLayout,
} from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLibraryStore, writeLibrary } from '@/core/store';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { flushNow, start, stop } from '@/core/sync/engine';
import { clearAll, getAll } from '@/core/sync/outbox';
import { PAYLOAD_KEY, syncPutBody } from '@/core/sync/payloadKey';
import { pullNow } from '@/core/sync/poller';
import { resetPullState } from '@/core/sync/pullState';
import { useSessionStore } from '@/core/sync/session/useSession';
import type { DesignId } from '@/core/types';
import {
  deleteDesignToRestore,
  restoreDesign,
} from '@/features/bin-designer/storage/deletedDesign';
import {
  clearDesigns,
  loadDesign,
  saveDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { stampAfter } from '@/shared/utils/editStamp';
import { FakeAccount } from '@/test/fakeAccount';
import type { AccountKind, Envelope } from '@/test/fakeAccount';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const USER = { userId: 'ann', email: 'ann@example.com', provider: 'google' } as const;

let account: FakeAccount;

async function makeLayout(): Promise<string> {
  const { library } = useLibraryStore.getState();
  const empty = { ...library, entries: [] };
  const open = expectOk(await createLayoutEntry(createTestLayout(), empty, { activate: true }));
  const named = { ...createTestLayout(), name: 'Old' };
  const made = expectOk(await createLayoutEntry(named, open.library));
  useLibraryStore.getState().initLibrary(made.library);
  return made.layoutId;
}

async function deleteLayoutHere(id: string): Promise<() => Promise<void>> {
  const { copy } = expectOk(
    await writeLibrary(async (library) =>
      map(await deleteLayoutToRestore(id, library, () => true), (gone) => {
        if (!gone) throw new Error('the layout is not stored');
        return gone;
      })
    )
  );
  return async () => {
    expectOk(
      await writeLibrary(async (library) =>
        map(await restoreLayout(copy, library), (back) => ({ library: back }))
      )
    );
  };
}

async function deleteDesignHere(id: DesignId): Promise<() => Promise<void>> {
  const copy = expectOk(await deleteDesignToRestore(id, () => true));
  if (!copy) throw new Error('the design is not stored');
  return async () => {
    expectOk(await restoreDesign(copy));
  };
}

interface Made {
  readonly id: string;
  readonly deleteHere: () => Promise<() => Promise<void>>;
  readonly nameHere: () => Promise<string | undefined>;
}

async function layoutHere(): Promise<Made> {
  const id = await makeLayout();
  return {
    id,
    deleteHere: () => deleteLayoutHere(id),
    nameHere: async () => (await loadLayoutAsync(id))?.name,
  };
}

async function designHere(): Promise<Made> {
  const content = { params: DEFAULT_BIN_PARAMS, thumbnail: null, exportFileNameConfig: null };
  const { id } = expectOk(await saveDesign({ ...content, name: 'Old' }));
  return {
    id,
    deleteHere: () => deleteDesignHere(id),
    nameHere: async () => expectOk(await loadDesign(id)).name,
  };
}

const kinds = [
  { kind: 'layouts', make: layoutHere },
  { kind: 'designs', make: designHere },
] as const;

async function sent(): Promise<void> {
  await vi.waitFor(async () => {
    await flushNow();
    expect(await getAll()).toEqual([]);
  });
}

async function copyHere(
  kind: AccountKind,
  id: string
): Promise<{ payload: object; modifiedAt: number }> {
  const item = await syncAdapters[kind].get(id);
  if (!item) throw new Error('the item is not here');
  return { payload: item.payload, modifiedAt: item.modifiedAt };
}

describe.each(kinds)('an undone delete in $kind', ({ kind, make }) => {
  let made: Made;
  let path: string;
  let before: { payload: object; modifiedAt: number };
  let changes: AdapterChange[];
  let unsubscribe: () => void;

  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    await clearAll();
    await clearAllData();
    await clearDesigns();
    account = new FakeAccount();
    vi.stubGlobal('fetch', account.serve);
    useSessionStore.setState({ status: 'authenticated', user: USER });
    made = await make();
    path = `${kind}/${made.id}`;
    before = await copyHere(kind, made.id);
    account.put(path, syncPutBody(kind, before.payload, before.modifiedAt) as Envelope);
    changes = [];
    unsubscribe = syncAdapters[kind].subscribe((change) => changes.push(change));
    start(syncAdapters);
  });

  afterEach(async () => {
    unsubscribe();
    await stop();
    resetPullState();
    useSessionStore.setState({ status: 'anonymous', user: null });
    vi.unstubAllGlobals();
  });

  it('gives way to an edit that another device made 20 seconds later', async () => {
    const undo = await made.deleteHere();
    await vi.waitFor(async () => {
      await flushNow();
      expect(account.items.get(path)?.deletedAt).toBeDefined();
    });
    await undo();
    await sent();
    expect(account.items.get(path)?.deletedAt).toBeUndefined();

    const editedAt = stampAfter(before.modifiedAt, Date.now() + 20_000);
    const renamed = syncPutBody(kind, { ...before.payload, name: 'New' }, editedAt) as Envelope;
    expect(account.put(path, renamed).status).toBe(200);
    await pullNow(syncAdapters);
    await sent();

    expect(account.items.get(path)?.stored?.[PAYLOAD_KEY[kind]]).toMatchObject({ name: 'New' });
    expect(await made.nameHere()).toBe('New');
  });

  it('stays when its PUT arrives before the DELETE', async () => {
    const undo = await made.deleteHere();
    await undo();
    await sent();
    const deletedAt = changes.find((change) => change.kind === 'delete')?.modifiedAt;
    expect(deletedAt).toBeDefined();

    expect(account.remove(path, deletedAt ?? Infinity).status).toBe(409);
    await pullNow(syncAdapters);

    expect(account.items.get(path)?.deletedAt).toBeUndefined();
    expect(await made.nameHere()).toBe('Old');
  });
});
