// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isOk } from '@/core/result';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore, useToastStore } from '@/core/store';
import type { SyncableItem, SyncAdapter } from '@/core/sync/adapters/types';
import { runClaim } from '@/core/sync/claim';
import { flushNow, listen, start, stop } from '@/core/sync/engine';
import { clearAll, getAll } from '@/core/sync/outbox';
import { syncPutBody } from '@/core/sync/payloadKey';
import { pullNow } from '@/core/sync/poller';
import { queueProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { resetPullState } from '@/core/sync/pullState';
import { useSessionStore } from '@/core/sync/session/useSession';
import { layoutId } from '@/core/types';
import {
  clearDesigns,
  listDesigns,
  loadDesign,
  saveDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { deleteDesignWithUndo } from '@/features/bin-designer/utils/undoableDelete';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { offerRestore } from '@/shared/utils/offerRestore';
import { FakeAccount } from '@/test/fakeAccount';
import type { Envelope } from '@/test/fakeAccount';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const USER = { userId: 'ann', email: 'ann@example.com', provider: 'google' } as const;

interface Made {
  readonly id: string;
  readonly deleteHere: () => Promise<void>;
  readonly nameHere: () => Promise<string | undefined>;
  readonly namesHere: () => Promise<string[]>;
}

async function layoutHere(): Promise<Made> {
  const { library } = useLibraryStore.getState();
  const desk = { ...createTestLayout(), name: 'Desk' };
  const empty = { ...library, entries: [] };
  const open = expectOk(await createLayoutEntry(desk, empty, { activate: true }));
  const made = expectOk(
    await createLayoutEntry({ ...createTestLayout(), name: 'Old' }, open.library)
  );
  useLibraryStore.getState().initLibrary(made.library);
  useLayoutStore.getState().importLayout(desk, layoutId(open.layoutId), 'init');
  const id = layoutId(made.layoutId);
  return {
    id,
    deleteHere: async () => {
      const { result, unmount } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        expectOk(await result.current.deleteLayout(id));
      });
      unmount();
    },
    nameHere: async () => (await loadLayoutAsync(id))?.name,
    namesHere: async () =>
      useLibraryStore
        .getState()
        .library.entries.map(({ name }) => name)
        .filter((name) => name !== 'Desk'),
  };
}

async function designHere(): Promise<Made> {
  const content = { params: DEFAULT_BIN_PARAMS, thumbnail: null, exportFileNameConfig: null };
  const { id } = expectOk(await saveDesign({ ...content, name: 'Old' }));
  return {
    id,
    deleteHere: async () => {
      offerRestore('Deleted "Old"', [expectOk(await deleteDesignWithUndo(id))]);
    },
    nameHere: async () => {
      const loaded = await loadDesign(id);
      return isOk(loaded) ? loaded.value.name : undefined;
    },
    namesHere: async () => expectOk(await listDesigns()).map(({ name }) => name),
  };
}

const kinds = [
  { kind: 'layouts', make: layoutHere },
  { kind: 'designs', make: designHere },
] as const;

async function pressUndo(): Promise<void> {
  const { toasts } = useToastStore.getState();
  const undo = toasts.at(-1)?.action;
  expect(undo?.label).toBe('Undo');
  await act(async () => {
    await Promise.resolve(undo?.onClick());
  });
}

async function sent(): Promise<void> {
  await vi.waitFor(async () => {
    await flushNow();
    expect(await getAll()).toEqual([]);
  });
}

describe.each(kinds)('the Undo of a delete in $kind', ({ kind, make }) => {
  const adapter: SyncAdapter = syncAdapters[kind];
  let account: FakeAccount;
  let made: Made;
  let path: string;
  let before: SyncableItem;
  let requests: string[];

  const live = (): string[] =>
    [...account.items]
      .filter(([key, { deletedAt }]) => key.startsWith(kind) && deletedAt === undefined)
      .map(([key]) => key);

  const expectBack = async (): Promise<void> => {
    expect(await made.nameHere()).toBe('Old');
    expect(await made.namesHere()).toEqual(['Old']);
  };

  const expectGone = async (): Promise<void> => {
    expect(await made.nameHere()).toBeUndefined();
    expect(await made.namesHere()).toEqual([]);
  };

  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    await clearAll();
    await clearAllData();
    await clearDesigns();
    useDesignerStore.setState({ currentDesignId: null });
    account = new FakeAccount();
    requests = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      if (init.method) requests.push(`${init.method} ${url.replace('/api/sync/', '')}`);
      return account.serve(url, init);
    });
    useSessionStore.setState({ status: 'authenticated', user: USER });
    made = await make();
    path = `${kind}/${made.id}`;
    const item = await adapter.get(made.id);
    if (!item) throw new Error('the item is not here');
    before = item;
    account.put(path, syncPutBody(kind, item.payload, item.modifiedAt) as Envelope);
  });

  afterEach(async () => {
    await stop();
    resetPullState();
    vi.restoreAllMocks();
    useSessionStore.setState({ status: 'anonymous', user: null });
    vi.unstubAllGlobals();
  });

  it('keeps the item in the account when it runs before the delete is sent', async () => {
    listen(syncAdapters);
    await made.deleteHere();
    await expectGone();
    await pressUndo();
    start(syncAdapters);
    await sent();
    await pullNow(syncAdapters);

    await expectBack();
    expect(requests.filter((line) => line.endsWith(path))).toEqual([`PUT ${path}`]);
    expect(live()).toContain(path);
  });

  it('keeps the item here when the account still has the delete at the next pull', async () => {
    start(syncAdapters);
    await made.deleteHere();
    await vi.waitFor(async () => {
      await flushNow();
      expect(account.items.get(path)?.deletedAt).toBeDefined();
    });
    vi.spyOn(account, 'put').mockReturnValue(new Response(null, { status: 503 }));
    await pressUndo();
    await pullNow(syncAdapters);
    await expectBack();

    vi.mocked(account.put).mockRestore();
    resetPullState();
    await stop();
    await clearAll();
    await runClaim({
      adapters: syncAdapters,
      userId: USER.userId,
      newAccountLabel: USER.email,
      promptAccountMismatch: async () => 'merge',
    });
    start(syncAdapters);
    await sent();
    await expectBack();
    expect(live()).toContain(path);
  });

  it('gives one copy to a second device, with or without the delete in between', async () => {
    start(syncAdapters);
    await made.deleteHere();
    await vi.waitFor(async () => {
      await flushNow();
      expect(account.items.get(path)?.deletedAt).toBeDefined();
    });
    const whileDeleted = new Map(account.items);
    await pressUndo();
    await sent();
    const afterUndo = new Map(account.items);
    expect(live().filter((key) => key === path)).toHaveLength(1);

    for (const pulls of [[whileDeleted, afterUndo], [afterUndo]]) {
      await stop();
      await adapter.applyRemoteDelete(made.id, Date.now() + 1_000);
      expect(await made.namesHere()).toEqual([]);
      await adapter.applyRemote(before);
      await expectBack();
      resetPullState();
      for (const items of pulls) {
        account.items.clear();
        for (const [key, item] of items) account.items.set(key, item);
        await pullNow(syncAdapters);
        if (items === whileDeleted) expect(await made.namesHere()).toEqual([]);
      }
      await expectBack();
      const item = await adapter.get(made.id);
      expect(item?.modifiedAt).toBe(afterUndo.get(path)?.modifiedAt);
    }
  });

  it('leaves nothing to delete at the next sign-in of a person who is signed out', async () => {
    localStorage.setItem('gflt-last-signed-in-user', USER.userId);
    useSessionStore.setState({ status: 'anonymous', user: null });
    const end = queueProvisionalDeletes(syncAdapters, 'comparison');
    await made.deleteHere();
    await vi.waitFor(async () => {
      expect((await getAll()).map(({ op, id }) => [op, id])).toContainEqual(['delete', made.id]);
    });
    await pressUndo();
    end();
    await vi.waitFor(async () => expect(await getAll()).toEqual([]));

    useSessionStore.setState({ status: 'authenticated', user: USER });
    const claimed = await runClaim({
      adapters: syncAdapters,
      userId: USER.userId,
      newAccountLabel: USER.email,
      promptAccountMismatch: async () => 'merge',
    });
    expect(claimed.status).toBe('merged');
    start(syncAdapters);
    await sent();
    await expectBack();
    expect(live()).toContain(path);
  });

  it('writes no half item when the device is full, and offers Undo again', async () => {
    start(syncAdapters);
    await made.deleteHere();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('No room', 'QuotaExceededError');
    });
    await pressUndo();
    put.mockRestore();
    await expectGone();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      type: 'error',
      message: 'Could not put everything back. Try Undo again.',
    });

    await pressUndo();
    await sent();
    await expectBack();
    expect(live()).toContain(path);
  });

  it('leaves the item deleted everywhere when the page closes instead', async () => {
    start(syncAdapters);
    await made.deleteHere();
    await vi.waitFor(async () => {
      expect((await getAll()).map(({ op, id }) => [op, id])).toContainEqual(['delete', made.id]);
    });
    await stop();
    resetPullState();

    start(syncAdapters);
    await sent();
    await pullNow(syncAdapters);
    await expectGone();
    expect(live()).not.toContain(path);
  });
});
