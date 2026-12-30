// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Storage from '@/core/storage';
import type * as IndexedDb from '@/core/storage/backends/indexedDB';
import type * as Store from '@/core/store';
import type * as Library from '@/core/store/library';
import type * as Engine from '@/core/sync/engine';
import type * as Outbox from '@/core/sync/outbox';
import type * as Claim from '@/core/sync/claim';
import type * as CatchUp from '@/shared/hooks/openLayoutCatchUp';
import type { SyncAdapters } from '@/core/sync/adapters/types';
import { createDefaultLayout } from '@/core/constants';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutFolder, LayoutId, LayoutLibrary } from '@/core/types';
import { map } from '@/core/result';
import { LIBRARY_STORAGE_KEY } from '@/core/storage/storageKeys';
import { FOLDER_SCHEMA_VERSION, LAYOUT_SCHEMA_VERSION } from '@/core/sync/payloadKey';
import { expectOk } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

const USER = 'ann';
const FOLDER: LayoutFolder = {
  id: 'folder_garage',
  name: 'Garage',
  parentId: null,
  createdAt: 1,
  modifiedAt: 1,
};
const ATTIC: LayoutFolder = { ...FOLDER, id: 'folder_attic', name: 'Attic' };

interface Tab {
  readonly store: typeof Store;
  readonly library: typeof Library;
  readonly storage: typeof Storage;
  readonly indexedDb: typeof IndexedDb;
  readonly catchUp: typeof CatchUp;
  readonly engine: typeof Engine;
  readonly outbox: typeof Outbox;
  readonly claim: typeof Claim;
  readonly adapters: SyncAdapters;
}

const tabs: Tab[] = [];

async function openTab({ listens }: { listens: boolean }): Promise<Tab> {
  vi.resetModules();
  const tab: Tab = {
    store: await import('@/core/store'),
    library: await import('@/core/store/library'),
    storage: await import('@/core/storage'),
    indexedDb: await import('@/core/storage/backends/indexedDB'),
    catchUp: await import('@/shared/hooks/openLayoutCatchUp'),
    engine: await import('@/core/sync/engine'),
    outbox: await import('@/core/sync/outbox'),
    claim: await import('@/core/sync/claim'),
    adapters: (await import('@/shared/sync/syncAdapters')).syncAdapters,
  };
  const read = await tab.storage.loadLibraryAsync();
  if (!read) throw new Error('nothing is stored');
  tab.store.useLibraryStore.getState().initLibrary(read);
  const open = await tab.storage.loadLayoutAsync(read.activeLayoutId);
  if (!open) throw new Error('the open layout is not stored');
  tab.store.useLayoutStore.getState().importLayout(open, read.activeLayoutId, 'init');
  if (listens) tab.engine.listen(tab.adapters);
  tabs.push(tab);
  return tab;
}

function named(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

let open: string;
let desk: string;

async function seed(): Promise<void> {
  const seeder = await openTabWithoutLibrary();
  await seeder.indexedDb.clearAllData();
  await seeder.outbox.clearAll();
  let library: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: toLayoutId(''),
    settings: {},
    entries: [],
    folders: [FOLDER],
  };
  const ids: string[] = [];
  for (const name of ['Drawer', 'Desk']) {
    const created = expectOk(
      await seeder.storage.createLayoutEntry(named(name), library, { activate: ids.length === 0 })
    );
    library = created.library;
    ids.push(created.layoutId);
  }
  [open, desk] = ids;
}

async function openTabWithoutLibrary(): Promise<Pick<Tab, 'storage' | 'indexedDb' | 'outbox'>> {
  vi.resetModules();
  return {
    storage: await import('@/core/storage'),
    indexedDb: await import('@/core/storage/backends/indexedDB'),
    outbox: await import('@/core/sync/outbox'),
  };
}

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 10));
};

async function queued(tab: Tab): Promise<string[]> {
  await settle();
  return (await tab.outbox.getAll()).map(({ op, kind, id }) => `${op} ${kind}/${id}`).sort();
}

async function deletesIn(tab: Tab): Promise<string[]> {
  return (await queued(tab)).filter((line) => line.startsWith('delete'));
}

async function readList(tab: Tab): Promise<void> {
  await tab.catchUp.queueCatchUp();
  await settle();
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('gflt-last-signed-in-user', USER);
  await seed();
});

afterEach(async () => {
  for (const tab of tabs.splice(0)) await tab.engine.stop();
  const cleaner = await openTabWithoutLibrary();
  await cleaner.outbox.clearAll();
  await cleaner.indexedDb.clearAllData();
  vi.unstubAllGlobals();
});

describe('a tab that hears that another tab took an item out of the list', () => {
  it('sends no delete when the other tab took in the delete of another device', async () => {
    const a = await openTab({ listens: true });
    const b = await openTab({ listens: true });
    const deletedAt = Date.now() + 1_000;

    await a.adapters.layouts.applyRemoteDelete(desk, deletedAt);
    await a.adapters.folders.applyRemoteDelete(FOLDER.id, deletedAt);
    await readList(b);

    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toEqual([open]);
    expect(b.store.useLibraryStore.getState().library.folders).toEqual([]);
    expect(await deletesIn(b)).toEqual([]);
  });

  it('sends no delete when the other tab left out a layout whose content got lost', async () => {
    const b = await openTab({ listens: true });
    const lost = b.storage.getLayoutStorageKey(desk);
    await b.indexedDb.deleteLayout(lost);
    localStorage.removeItem(lost);
    const a = await openTab({ listens: true });

    await a.store.queueLibraryWrite(async (library) => {
      const cleaned = await a.storage.reconcileLibraryAsync(library);
      if (cleaned) a.library.setLibraryWithoutLost(a.store.withOpenEntry(cleaned));
    });
    await readList(b);

    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toEqual([open]);
    expect(await deletesIn(b)).toEqual([]);
  });

  it('sends no delete when the sign-in merge of the other tab took in deletes of another device', async () => {
    const b = await openTab({ listens: true });
    const a = await openTab({ listens: false });
    const deletedAt = Date.now() + 1_000;
    const tombstone = { modifiedAt: 1, sizeBytes: 1, deletedAt };
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/sync/manifest'
        ? Response.json({
            layouts: { [desk]: tombstone },
            folders: { [FOLDER.id]: tombstone },
            indexUpdatedAt: Date.now(),
          })
        : new Response(null, { status: 404 })
    );

    const merged = await a.claim.runClaim({
      adapters: a.adapters,
      userId: USER,
      newAccountLabel: USER,
      promptAccountMismatch: async () => 'merge',
    });
    await readList(b);

    expect(merged.status).toBe('merged');
    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toEqual([open]);
    expect(await deletesIn(b)).toEqual([]);
  });
});

async function openTabAfterLoss(): Promise<Tab> {
  vi.resetModules();
  const tab: Tab = {
    store: await import('@/core/store'),
    library: await import('@/core/store/library'),
    storage: await import('@/core/storage'),
    indexedDb: await import('@/core/storage/backends/indexedDB'),
    catchUp: await import('@/shared/hooks/openLayoutCatchUp'),
    engine: await import('@/core/sync/engine'),
    outbox: await import('@/core/sync/outbox'),
    claim: await import('@/core/sync/claim'),
    adapters: (await import('@/shared/sync/syncAdapters')).syncAdapters,
  };
  const { library, activeLayout } = expectOk(await tab.storage.initializeLayoutLibrary());
  tab.store.useLibraryStore.getState().initLibrary(library);
  tab.store.useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  tab.engine.listen(tab.adapters);
  tabs.push(tab);
  return tab;
}

async function loseListAndContents(tab: Tab): Promise<void> {
  const db = await tab.indexedDb.openLayoutDatabase();
  await db.delete('library', 'index');
  await db.clear('layouts');
}

const losses: ReadonlyArray<[string, (tab: Tab) => Promise<void>, 'listed' | 'lost']> = [
  [
    'the list',
    async (tab) => (await tab.indexedDb.openLayoutDatabase()).delete('library', 'index'),
    'listed',
  ],
  ['the list and the contents', loseListAndContents, 'lost'],
  [
    'the list is damaged',
    async (tab) => {
      await (await tab.indexedDb.openLayoutDatabase()).put('library', { version: '1.0' }, 'index');
    },
    'listed',
  ],
  [
    'the list, and localStorage holds an old copy',
    async (tab) => {
      const { library } = tab.store.useLibraryStore.getState();
      const entries = library.entries.filter(({ id }) => id === open);
      localStorage.setItem(
        LIBRARY_STORAGE_KEY,
        JSON.stringify({ ...library, entries, folders: [] })
      );
      await (await tab.indexedDb.openLayoutDatabase()).delete('library', 'index');
    },
    'listed',
  ],
];

describe('a tab that hears that another tab started a new list after the browser lost it', () => {
  it.each(losses)('sends no delete when the browser lost %s', async (_name, lose, contents) => {
    const b = await openTab({ listens: true });
    await lose(b);

    const a = await openTabAfterLoss();
    await readList(b);

    const inA = a.store.useLibraryStore.getState().library.entries.map(({ id }) => id);
    const inB = b.store.useLibraryStore.getState().library.entries.map(({ id }) => id);
    if (contents === 'listed') {
      expect([...inA].sort()).toEqual([open, desk].sort());
      expect([...inB].sort()).toEqual([open, desk].sort());
    } else {
      expect(inA).toHaveLength(1);
      expect(inB).not.toContain(desk);
    }
    expect(await deletesIn(b)).toEqual([]);
  });

  it('does not list a layout again whose delete came from another device', async () => {
    const b = await openTab({ listens: true });
    await b.adapters.layouts.applyRemoteDelete(desk, Date.now() + 1_000);
    expect(await b.storage.loadLayoutAsync(desk)).not.toBeNull();
    await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');

    const a = await openTabAfterLoss();

    expect(a.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toEqual([open]);
  });

  it('keeps a found copy in the history when a different copy comes from the account', async () => {
    const b = await openTab({ listens: true });
    const same = await b.storage.loadLayoutAsync(open);
    await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');
    const { adapters, storage } = await openTabAfterLoss();
    const remote = { modifiedAt: 5, schemaVersion: LAYOUT_SCHEMA_VERSION };

    await adapters.layouts.applyRemote({ ...remote, id: desk, payload: named('Of the account') });
    await adapters.layouts.applyRemote({ ...remote, id: open, payload: same ?? named('') });

    expect((await storage.loadLayoutAsync(desk))?.name).toBe('Of the account');
    expect(await storage.loadSnapshots(desk)).toHaveLength(1);
    expect(await storage.loadSnapshots(open)).toEqual([]);
  });

  it('sends no delete when the browser loses the list a second time', async () => {
    const b = await openTab({ listens: true });
    for (let loss = 0; loss < 2; loss++) {
      await loseListAndContents(b);
      await openTabAfterLoss();
      await readList(b);
    }

    expect(b.store.useLibraryStore.getState().library.entries).toHaveLength(1);
    expect(await deletesIn(b)).toEqual([]);
  });

  it('sends no delete when the starting layout left the new list before the tab read it', async () => {
    const b = await openTab({ listens: true });
    await loseListAndContents(b);
    const a = await openTabAfterLoss();
    const starting = a.store.useLibraryStore.getState().library.activeLayoutId;
    expectOk(
      await a.store.writeLibrary((library) =>
        a.storage.createLayoutEntry(named('Shelf'), library, { activate: true })
      )
    );
    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(starting, library))
    );
    await settle();
    expect((await queued(a)).filter((line) => line.startsWith('delete'))).toEqual([
      `delete layouts/${starting}`,
    ]);
    await a.outbox.clearAll();

    await readList(b);

    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).not.toContain(
      desk
    );
    expect(await deletesIn(b)).toEqual([]);
  });

  it('sends no delete when it reads the new list after a part of the layouts came back', async () => {
    const b = await openTab({ listens: true });
    await loseListAndContents(b);
    const a = await openTabAfterLoss();
    await a.adapters.layouts.applyRemote({
      id: desk,
      payload: named('Desk'),
      modifiedAt: 1,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });

    await readList(b);

    const ids = b.store.useLibraryStore.getState().library.entries.map(({ id }) => id);
    expect(ids).toContain(desk);
    expect(ids).not.toContain(open);
    expect(await deletesIn(b)).toEqual([]);
  });

  it.each([
    ['no folder', []],
    ['another folder', [ATTIC]],
    ['the same folder', [ATTIC, FOLDER]],
  ])(
    'keeps the folders when it saves before it reads a new list with %s',
    async (_name, pulled) => {
      const b = await openTab({ listens: true });
      await loseListAndContents(b);
      const a = await openTabAfterLoss();
      for (const { id, name, modifiedAt, createdAt } of pulled) {
        await a.adapters.folders.applyRemote({
          id,
          payload: { name, parentId: null, createdAt },
          modifiedAt,
          schemaVersion: FOLDER_SCHEMA_VERSION,
        });
      }

      expectOk(
        await b.store.writeLibrary((library) =>
          b.storage.saveLayoutWithMetadata(open, named('Drawer 2'), library)
        )
      );
      await readList(a);

      for (const tab of [a, b]) {
        const { library } = tab.store.useLibraryStore.getState();
        expect(library.folders).toEqual(pulled.includes(ATTIC) ? [ATTIC, FOLDER] : [FOLDER]);
        expect(library.entries.map(({ id }) => id)).toEqual(expect.arrayContaining([open, desk]));
        expect(await deletesIn(tab)).toEqual([]);
      }
    }
  );

  it('sends no delete of an item that a tab did not know when it saved over the new list', async () => {
    const b = await openTab({ listens: true });
    const c = await openTab({ listens: true });
    const shelf = expectOk(
      await c.store.writeLibrary((library) =>
        c.storage.createLayoutEntry(named('Shelf'), library, { activate: false })
      )
    ).layoutId;
    await c.adapters.folders.applyRemote({
      id: ATTIC.id,
      payload: { name: ATTIC.name, parentId: null, createdAt: ATTIC.createdAt },
      modifiedAt: ATTIC.modifiedAt,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
    await loseListAndContents(b);
    await openTabAfterLoss();

    expectOk(
      await b.store.writeLibrary((library) =>
        b.storage.saveLayoutWithMetadata(open, named('Drawer 2'), library)
      )
    );
    await readList(c);

    const { library } = c.store.useLibraryStore.getState();
    expect(library.entries.map(({ id }) => id)).not.toContain(shelf);
    expect(library.folders).toEqual([FOLDER]);
    expect(await deletesIn(c)).toEqual([]);
  });

  it('sends a delete that a person makes before the tab reads the new list', async () => {
    const b = await openTab({ listens: true });
    await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');
    await openTabAfterLoss();

    expectOk(
      await b.store.writeLibrary((library) => b.storage.deleteLayoutWithEntry(desk, library))
    );
    await readList(b);

    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).not.toContain(
      desk
    );
    expect(await deletesIn(b)).toEqual([`delete layouts/${desk}`]);
  });

  it('gets the layouts and the folders back with the next pull', async () => {
    const b = await openTab({ listens: true });
    const saved = new Map<string, Layout>();
    for (const id of [open, desk]) {
      const layout = await b.storage.loadLayoutAsync(id);
      if (!layout) throw new Error('the layout is not stored');
      saved.set(id, layout);
    }
    const modifiedAt = Date.now() - 1_000;
    const live = { modifiedAt, sizeBytes: 1 };
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/sync/manifest') {
        return Response.json({
          layouts: { [open]: live, [desk]: live },
          folders: { [FOLDER.id]: live },
          indexUpdatedAt: Date.now(),
        });
      }
      const id = url.split('/').pop() ?? '';
      const layout = saved.get(id);
      if (layout) {
        return Response.json({
          envelope: { layout, modifiedAt, schemaVersion: LAYOUT_SCHEMA_VERSION },
          indexEntry: live,
        });
      }
      if (id === FOLDER.id) {
        return Response.json({
          envelope: {
            folder: { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt },
            modifiedAt,
            schemaVersion: FOLDER_SCHEMA_VERSION,
          },
          indexEntry: live,
        });
      }
      return new Response(null, { status: 404 });
    });
    await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');

    const a = await openTabAfterLoss();
    await readList(b);
    const { useSessionStore } = await import('@/core/sync/session/useSession');
    useSessionStore.setState({ status: 'authenticated' });
    await (await import('@/core/sync/poller')).pullNow(a.adapters);
    await readList(b);

    const { library } = a.store.useLibraryStore.getState();
    expect(library.entries.map(({ id }) => id)).toEqual(expect.arrayContaining([open, desk]));
    expect(library.folders?.map(({ id }) => id)).toEqual([FOLDER.id]);
    expect(await deletesIn(b)).toEqual([]);
  });

  it.each(losses)(
    'gets all back in the open tab when the tab that started the new list closed before its pull, after the browser lost %s',
    async (_name, lose) => {
      const b = await openTab({ listens: true });
      const { useSessionStore } = await import('@/core/sync/session/useSession');
      const { pullNow } = await import('@/core/sync/poller');
      useSessionStore.setState({ status: 'authenticated' });
      const modifiedAt = Date.now() + 1_000;
      const live = { modifiedAt, sizeBytes: 1 };
      const envelopes = new Map<string, object>([
        [open, { layout: named('Drawer'), schemaVersion: LAYOUT_SCHEMA_VERSION }],
        [desk, { layout: named('Desk'), schemaVersion: LAYOUT_SCHEMA_VERSION }],
        [
          FOLDER.id,
          {
            folder: { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt },
            schemaVersion: FOLDER_SCHEMA_VERSION,
          },
        ],
      ]);
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (url === '/api/sync/manifest') {
          const since = Number(new Headers(init?.headers).get('If-Modified-Since') ?? 0);
          if (since >= modifiedAt) return new Response(null, { status: 304 });
          return Response.json({
            layouts: { [open]: live, [desk]: live },
            folders: { [FOLDER.id]: live },
            indexUpdatedAt: modifiedAt,
          });
        }
        const envelope = envelopes.get(url.split('/').pop() ?? '');
        if (!envelope) return new Response(null, { status: 404 });
        return Response.json({ envelope: { ...envelope, modifiedAt }, indexEntry: live });
      });
      expect((await pullNow(b.adapters)).status).toBe('applied');
      expect((await pullNow(b.adapters)).status).toBe('not-modified');

      await lose(b);
      const a = await openTabAfterLoss();
      await a.engine.stop();
      await readList(b);
      expect(b.store.useLibraryStore.getState().library.folders ?? []).toEqual([]);

      expect((await pullNow(b.adapters)).status).toBe('applied');
      await readList(b);
      const { library } = b.store.useLibraryStore.getState();
      expect(library.entries.map(({ id }) => id)).toEqual(expect.arrayContaining([open, desk]));
      expect(library.folders?.map(({ id }) => id)).toEqual([FOLDER.id]);
      expect(await deletesIn(b)).toEqual([]);
      expect((await pullNow(b.adapters)).status).toBe('not-modified');
    }
  );

  it('sends a delete that a person makes in the new list from a tab that closes at once', async () => {
    const b = await openTab({ listens: true });
    await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');
    const a = await openTabAfterLoss();
    await readList(b);
    const created = expectOk(
      await a.store.writeLibrary((library) =>
        a.storage.createLayoutEntry(named('Shelf'), library, { activate: false })
      )
    );
    await readList(b);
    await a.engine.stop();

    expectOk(
      await a.store.writeLibrary((library) =>
        a.storage.deleteLayoutWithEntry(created.layoutId, library)
      )
    );
    await readList(b);

    expect(await deletesIn(b)).toEqual([`delete layouts/${created.layoutId}`]);
  });
});

describe('a delete that a person makes of an item that is older than the list', () => {
  it('is sent for the last layout and the last folder', async () => {
    const seeded = await openTab({ listens: false });
    await seeded.indexedDb.clearAllData();
    const tab = await openTabAfterLoss();
    await tab.adapters.layouts.applyRemote({
      id: desk,
      payload: named('Desk'),
      modifiedAt: 1,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    await tab.adapters.folders.applyRemote({
      id: FOLDER.id,
      payload: { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt },
      modifiedAt: FOLDER.modifiedAt,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });

    expectOk(
      await tab.store.writeLibrary((library) => tab.storage.deleteLayoutWithEntry(desk, library))
    );
    expectOk(
      await tab.store.writeLibrary(async (library) =>
        map(
          await tab.storage.saveLibraryOverStored(
            library,
            (current) => expectOk(tab.storage.deleteFolder(current, FOLDER.id)).library
          ),
          (saved) => ({ library: saved })
        )
      )
    );

    expect(await deletesIn(tab)).toEqual([`delete folders/${FOLDER.id}`, `delete layouts/${desk}`]);
  });
});

describe('a delete that a person makes in a tab that closes before it queues the delete', () => {
  it('is sent by the other tab', async () => {
    const a = await openTab({ listens: false });
    const b = await openTab({ listens: true });

    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(desk, library))
    );
    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(
          await a.storage.saveLibraryOverStored(
            library,
            (current) => expectOk(a.storage.deleteFolder(current, FOLDER.id)).library
          ),
          (saved) => ({ library: saved })
        )
      )
    );
    await readList(b);

    expect(await deletesIn(b)).toEqual([`delete folders/${FOLDER.id}`, `delete layouts/${desk}`]);
  });
});

function stubAccount(account: Map<string, { modifiedAt: number }>): string[] {
  const deletes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method !== 'DELETE') return Response.json({});
    const id = url.split('/').pop() ?? '';
    const deletedAt = Number(new Headers(init.headers).get('X-Sync-Deleted-At'));
    deletes.push(id);
    if (!Number.isFinite(deletedAt)) return Response.json({ error: 'time' }, { status: 400 });
    const stored = account.get(id);
    if (stored && stored.modifiedAt > deletedAt) return Response.json({ stored }, { status: 409 });
    account.delete(id);
    return new Response(null, { status: 204 });
  });
  return deletes;
}

const listed = async (tab: Tab): Promise<string[]> => {
  const stored = await tab.storage.loadLibraryAsync();
  return [...(stored?.entries ?? []), ...(stored?.folders ?? [])].map(({ id }) => id);
};

describe('a delete that a person makes in a tab that did not read the stored time', () => {
  const HOUR = 3_600_000;

  it('removes a layout from the account whose copy is ahead of the clock', async () => {
    const a = await openTab({ listens: true });
    const b = await openTab({ listens: true });
    const ahead = { modifiedAt: Date.now() + HOUR, schemaVersion: LAYOUT_SCHEMA_VERSION };
    await b.adapters.layouts.applyRemote({ ...ahead, id: desk, payload: named('Desk') });
    const account = new Map([[desk, { ...ahead, layout: named('Desk') }]]);
    stubAccount(account);
    a.engine.start(a.adapters);

    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(desk, library))
    );
    await settle();
    await vi.waitFor(async () => expect(await a.outbox.getAll()).toEqual([]));

    expect([...account.keys()]).toEqual([]);
    expect(await listed(a)).not.toContain(desk);
  });

  it('removes a folder from the account whose copy is ahead of the clock', async () => {
    const a = await openTab({ listens: true });
    const { useLayoutFolders } = await import('@/shared/hooks/useLayoutFolders');
    const { renderHook } = await import('@testing-library/react');
    const b = await openTab({ listens: true });
    const ahead = { modifiedAt: Date.now() + HOUR, schemaVersion: FOLDER_SCHEMA_VERSION };
    const payload = { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt };
    await b.adapters.folders.applyRemote({ ...ahead, id: FOLDER.id, payload });
    const account = new Map([[FOLDER.id, { ...ahead, folder: payload }]]);
    stubAccount(account);
    a.engine.start(a.adapters);
    const { result, unmount } = renderHook(() => useLayoutFolders());

    await result.current.deleteFolder(FOLDER.id);
    await settle();
    await vi.waitFor(async () => expect(await a.outbox.getAll()).toEqual([]));
    unmount();

    expect([...account.keys()]).toEqual([]);
    expect(await listed(a)).not.toContain(FOLDER.id);
  });

  const withoutTime = <T extends { id: string }>(item: T): T =>
    item.id === desk || item.id === FOLDER.id ? { ...item, modifiedAt: undefined } : item;

  async function loseStoredTimes(): Promise<void> {
    const seeded = await openTab({ listens: false });
    await seeded.indexedDb.updateLibraryIndex((stored) => {
      if (!stored) throw new Error('nothing is stored');
      return {
        ...stored,
        entries: stored.entries.map(withoutTime),
        folders: stored.folders?.map(withoutTime),
      };
    });
  }

  it.each([
    ['removes items with no time that nobody edited', -1_000, []],
    ['keeps items with no time that another device edited later', HOUR, ['desk', 'folder']],
  ])('%s, when the tab closes and another tab sends the delete', async (_name, age, kept) => {
    await loseStoredTimes();
    const modifiedAt = Date.now() + age;
    const a = await openTab({ listens: false });
    const b = await openTab({ listens: true });
    const layoutCopy = {
      modifiedAt,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
      layout: named('Desk'),
    };
    const folderCopy = {
      modifiedAt,
      schemaVersion: FOLDER_SCHEMA_VERSION,
      folder: { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt },
    };
    const account = new Map<string, { modifiedAt: number }>([
      [desk, layoutCopy],
      [FOLDER.id, folderCopy],
    ]);
    const deletes = stubAccount(account);
    b.engine.start(b.adapters);

    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(desk, library))
    );
    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(
          await a.storage.saveLibraryOverStored(
            library,
            (current) => expectOk(a.storage.deleteFolder(current, FOLDER.id)).library
          ),
          (saved) => ({ library: saved })
        )
      )
    );
    await readList(b);
    await vi.waitFor(async () => {
      expect([...deletes].sort()).toEqual([desk, FOLDER.id].sort());
      expect(await b.outbox.getAll()).toEqual([]);
    });

    const ids = kept.map((item) => (item === 'desk' ? desk : FOLDER.id));
    expect([...account.keys()]).toEqual(ids);
    expect((await listed(b)).filter((id) => id !== open)).toEqual(ids);
  });

  it('sends one delete of a layout whose stored entry has no time', async () => {
    await loseStoredTimes();
    const a = await openTab({ listens: true });
    const account = new Map([[desk, { modifiedAt: Date.now() - 1 }]]);
    const deletes = stubAccount(account);
    a.engine.start(a.adapters);

    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(desk, library))
    );
    await settle();

    expect(await a.outbox.getAll()).toEqual([]);
    expect(deletes).toEqual([desk]);
    expect([...account.keys()]).toEqual([]);
  });
});

describe('a delete that a person makes of an item that came back with the time it had when it left', () => {
  it('is sent', async () => {
    const a = await openTab({ listens: true });
    const layout = await a.storage.loadLayoutAsync(desk);
    const entry = a.store.useLibraryStore.getState().library.entries.find(({ id }) => id === desk);
    if (!layout || !entry) throw new Error('the layout is not stored');
    const deletedAt = Date.now() + 1_000;
    await a.adapters.layouts.applyRemoteDelete(desk, deletedAt);
    await a.adapters.folders.applyRemoteDelete(FOLDER.id, deletedAt);
    await a.adapters.layouts.applyRemote({
      id: desk,
      payload: layout,
      modifiedAt: entry.modifiedAt,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    await a.adapters.folders.applyRemote({
      id: FOLDER.id,
      payload: { name: FOLDER.name, parentId: null, createdAt: FOLDER.createdAt },
      modifiedAt: FOLDER.modifiedAt,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
    expect(await queued(a)).toEqual([]);

    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(desk, library))
    );
    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(
          await a.storage.saveLibraryOverStored(
            library,
            (current) => expectOk(a.storage.deleteFolder(current, FOLDER.id)).library
          ),
          (saved) => ({ library: saved })
        )
      )
    );

    expect(await deletesIn(a)).toEqual([`delete folders/${FOLDER.id}`, `delete layouts/${desk}`]);
  });
});

describe('a delete that a person makes while a note of the item stands', () => {
  it('is sent when the tab had not read yet that another tab left out the lost layout', async () => {
    const b = await openTab({ listens: true });
    const lost = b.storage.getLayoutStorageKey(desk);
    await b.indexedDb.deleteLayout(lost);
    localStorage.removeItem(lost);
    const a = await openTab({ listens: true });
    await a.store.queueLibraryWrite((library) => a.storage.reconcileLibraryAsync(library));

    expectOk(
      await b.store.writeLibrary((library) => b.storage.deleteLayoutWithEntry(desk, library))
    );

    expect(await deletesIn(b)).toEqual([`delete layouts/${desk}`]);
  });

  it('is sent when storage refused to take the item out before', async () => {
    const a = await openTab({ listens: true });
    const refusal = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(a.adapters.layouts.applyRemoteDelete(desk, Date.now() + 1_000)).rejects.toThrow();
    refusal.mockRestore();
    expect(a.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toContain(desk);

    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(await a.storage.deleteLayoutToRestore(desk, library, () => true), (gone) => {
          if (!gone) throw new Error('the layout is not stored');
          return gone;
        })
      )
    );

    expect(await deletesIn(a)).toEqual([`delete layouts/${desk}`]);
  });
});

async function takeDesk(tab: Tab): Promise<Storage.LayoutCopy> {
  const { copy } = expectOk(
    await tab.store.writeLibrary(async (library) =>
      map(await tab.storage.deleteLayoutToRestore(desk, library, () => true), (gone) => {
        if (!gone) throw new Error('the layout is not stored');
        return gone;
      })
    )
  );
  return copy;
}

async function putDeskBack(tab: Tab, copy: Storage.LayoutCopy): Promise<void> {
  expectOk(
    await tab.store.writeLibrary(async (library) =>
      map(await tab.storage.restoreLayout(copy, library), (back) => ({ library: back }))
    )
  );
}

describe('a delete or an undo in a tab that did not read the folders of another tab', () => {
  const changes: ReadonlyArray<
    [string, (tab: Tab, library: LayoutLibrary) => LayoutLibrary, string[], string[]]
  > = [
    [
      'made',
      (tab, library) =>
        expectOk(tab.storage.createFolder(library, ATTIC.name, null, 1, ATTIC.id)).library,
      ['Garage', 'Attic'],
      [],
    ],
    [
      'renamed',
      (tab, library) => expectOk(tab.storage.renameFolder(library, FOLDER.id, 'Shed')),
      ['Shed'],
      [],
    ],
    [
      'deleted',
      (tab, library) => expectOk(tab.storage.deleteFolder(library, FOLDER.id)).library,
      [],
      [`delete folders/${FOLDER.id}`],
    ],
  ];

  async function expectFolders(readers: Tab[], names: string[]): Promise<void> {
    const stored = await readers[0].storage.loadLibraryAsync();
    expect(stored?.folders?.map(({ name }) => name)).toEqual(names);
    for (const tab of readers) {
      await readList(tab);
      const { library } = tab.store.useLibraryStore.getState();
      expect(library.folders?.map(({ name }) => name)).toEqual(names);
    }
  }

  async function changeFolders(
    tab: Tab,
    change: (tab: Tab, library: LayoutLibrary) => LayoutLibrary
  ): Promise<void> {
    expectOk(
      await tab.store.writeLibrary(async (library) =>
        map(
          await tab.storage.saveLibraryOverStored(library, (current) => change(tab, current)),
          (saved) => ({ library: saved })
        )
      )
    );
  }

  it.each(changes)(
    'keeps a folder as the other tab %s it, after a delete',
    async (_name, change, names, deletes) => {
      const a = await openTab({ listens: true });
      const b = await openTab({ listens: true });
      await changeFolders(a, change);

      await takeDesk(b);

      await expectFolders([a, b], names);
      expect(await deletesIn(b)).toEqual([...deletes, `delete layouts/${desk}`]);
    }
  );

  it.each(changes)(
    'keeps a folder as the other tab %s it, after an undo',
    async (_name, change, names, deletes) => {
      const a = await openTab({ listens: true });
      const b = await openTab({ listens: true });
      const copy = await takeDesk(b);
      await changeFolders(a, change);

      await putDeskBack(b, copy);

      await expectFolders([a, b], names);
      expect(await deletesIn(b)).toEqual(deletes);
    }
  );

  it('puts the layout in the parent folder when the other tab deleted its folder', async () => {
    const seeder = await openTab({ listens: false });
    await changeFolders(seeder, (tab, library) => {
      const nested = expectOk(
        tab.storage.createFolder(library, ATTIC.name, FOLDER.id, 1, ATTIC.id)
      ).library;
      return expectOk(tab.storage.setEntryFolder(nested, toLayoutId(desk), ATTIC.id));
    });
    const a = await openTab({ listens: true });
    const b = await openTab({ listens: true });
    const copy = await takeDesk(b);
    await changeFolders(
      a,
      (tab, library) => expectOk(tab.storage.deleteFolder(library, ATTIC.id)).library
    );

    await putDeskBack(b, copy);

    await expectFolders([a, b], ['Garage']);
    for (const tab of [a, b]) {
      const { entries } = tab.store.useLibraryStore.getState().library;
      expect(entries.find(({ id }) => id === desk)?.folderId).toBe(FOLDER.id);
    }
  });

  it.each(['a delete', 'an undo'])(
    'keeps the folders of both lists, after the browser lost the list and %s',
    async (write) => {
      const b = await openTab({ listens: true });
      const copy = write === 'an undo' ? await takeDesk(b) : null;
      await (await b.indexedDb.openLayoutDatabase()).delete('library', 'index');
      const a = await openTabAfterLoss();
      await a.adapters.folders.applyRemote({
        id: ATTIC.id,
        payload: { name: ATTIC.name, parentId: null, createdAt: ATTIC.createdAt },
        modifiedAt: ATTIC.modifiedAt,
        schemaVersion: FOLDER_SCHEMA_VERSION,
      });
      const { listId } = a.store.useLibraryStore.getState().library;

      if (copy) await putDeskBack(b, copy);
      else await takeDesk(b);

      expect((await b.storage.loadLibraryAsync())?.listId).toBe(listId);
      await expectFolders([a, b], ['Attic', 'Garage']);
      expect(await deletesIn(b)).toEqual(copy ? [] : [`delete layouts/${desk}`]);
    }
  );
});

describe('a delete or an undo of the assistant in a tab that did not read the list of another tab', () => {
  async function addShelf(tab: Tab): Promise<LayoutId> {
    const created = expectOk(
      await tab.store.writeLibrary((library) =>
        tab.storage.createLayoutEntry(named('Shelf'), library, { activate: false })
      )
    );
    return toLayoutId(created.layoutId);
  }

  const listedIn = (tab: Tab): LayoutId[] =>
    tab.store.useLibraryStore.getState().library.entries.map(({ id }) => id);

  it.each(losses)('sends no delete after an undo when the browser lost %s', async (_name, lose) => {
    const b = await openTab({ listens: true });
    const shelf = await addShelf(b);
    const copy = await takeDesk(b);
    expect(await deletesIn(b)).toEqual([`delete layouts/${desk}`]);
    await lose(b);
    const a = await openTabAfterLoss();

    await putDeskBack(b, copy);

    expect(await deletesIn(b)).toEqual([]);
    for (const tab of [a, b]) {
      await readList(tab);
      expect(listedIn(tab)).toEqual(expect.arrayContaining([open, desk, shelf]));
      expect(await deletesIn(tab)).toEqual([]);
    }
  });

  it('sends only the delete of the assistant after a part of the layouts came back', async () => {
    const b = await openTab({ listens: true });
    const shelf = await addShelf(b);
    const content = await b.storage.loadLayoutAsync(desk);
    const entry = b.store.useLibraryStore.getState().library.entries.find(({ id }) => id === desk);
    if (!content || !entry) throw new Error('the layout is not stored');
    await loseListAndContents(b);
    const a = await openTabAfterLoss();
    await a.adapters.layouts.applyRemote({
      id: desk,
      payload: content,
      modifiedAt: entry.modifiedAt,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });

    await takeDesk(b);

    expect(await deletesIn(b)).toEqual([`delete layouts/${desk}`]);
    for (const tab of [a, b]) {
      await readList(tab);
      expect(listedIn(tab)).toEqual(expect.arrayContaining([open, shelf]));
      expect(listedIn(tab)).not.toContain(desk);
      expect(await deletesIn(tab)).toEqual([`delete layouts/${desk}`]);
    }
  });

  it.each(['a delete', 'an undo'])(
    'keeps the edit of another device, after the browser lost the list and %s',
    async (write) => {
      const b = await openTab({ listens: true });
      const { useSessionStore } = await import('@/core/sync/session/useSession');
      const { pullNow } = await import('@/core/sync/poller');
      useSessionStore.setState({ status: 'authenticated' });
      const shelf = await addShelf(b);
      const { entry } = expectOk(
        await b.store.writeLibrary((library) =>
          b.storage.saveLayoutWithMetadata(shelf, named('Edited in the tab'), library)
        )
      );
      const content = await b.storage.loadLayoutAsync(desk);
      if (!content) throw new Error('the layout is not stored');
      const copy = write === 'an undo' ? await takeDesk(b) : null;
      await settle();
      await loseListAndContents(b);
      await b.outbox.clearAll();
      const a = await openTabAfterLoss();
      const pulled = { modifiedAt: 1, schemaVersion: LAYOUT_SCHEMA_VERSION };
      await a.adapters.layouts.applyRemote({ ...pulled, id: shelf, payload: named('Old') });
      if (!copy) await a.adapters.layouts.applyRemote({ ...pulled, id: desk, payload: content });

      const account = new Map([
        [shelf as string, { layout: named('Other device'), modifiedAt: entry.modifiedAt - 1 }],
      ]);
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (url === '/api/sync/manifest') {
          const live = [...account].map(([id, { modifiedAt }]) => [
            id,
            { modifiedAt, sizeBytes: 1 },
          ]);
          return Response.json({ layouts: Object.fromEntries(live), indexUpdatedAt: Date.now() });
        }
        const id = url.split('/').pop() ?? '';
        if (init?.method === 'DELETE') {
          account.delete(id);
          return new Response(null, { status: 204 });
        }
        const held = account.get(id);
        if (init?.method === 'PUT' && url.includes('/layouts/')) {
          const sent = JSON.parse(init.body as string) as { layout: Layout; modifiedAt: number };
          if (held && held.modifiedAt > sent.modifiedAt) {
            return Response.json({ stored: held }, { status: 409 });
          }
          account.set(id, sent);
          return Response.json({});
        }
        if (init?.method === 'PUT') return Response.json({});
        if (!held) return new Response(null, { status: 404 });
        return Response.json({
          envelope: { ...held, schemaVersion: LAYOUT_SCHEMA_VERSION },
          indexEntry: { modifiedAt: held.modifiedAt, sizeBytes: 1 },
        });
      });

      if (copy) await putDeskBack(b, copy);
      else await takeDesk(b);
      b.engine.start(b.adapters);
      expect((await pullNow(b.adapters)).status).toBe('applied');
      await vi.waitFor(async () => expect(await b.outbox.getAll()).toEqual([]));

      expect((await b.storage.loadLayoutAsync(shelf))?.name).toBe('Other device');
      expect(account.get(shelf)?.layout.name).toBe('Other device');
    }
  );

  it('lists no layout again after an undo that the other tab deleted from the same list', async () => {
    const b = await openTab({ listens: true });
    const shelf = await addShelf(b);
    const a = await openTab({ listens: true });
    const copy = await takeDesk(b);
    expectOk(
      await a.store.writeLibrary((library) => a.storage.deleteLayoutWithEntry(shelf, library))
    );

    await putDeskBack(b, copy);

    for (const tab of [a, b]) {
      await readList(tab);
      expect([...listedIn(tab)].sort()).toEqual([open, desk].sort());
      expect(await deletesIn(tab)).toEqual([`delete layouts/${shelf}`]);
    }
  });
});

describe('an undo of a delete that a person made in a tab', () => {
  it('stays in the account when the other tab heard the delete', async () => {
    const a = await openTab({ listens: true });
    const b = await openTab({ listens: true });

    const deleted = expectOk(
      await a.store.writeLibrary(async (library) =>
        map(await a.storage.deleteLayoutToRestore(desk, library, () => true), (gone) => {
          if (!gone) throw new Error('the layout is not stored');
          return gone;
        })
      )
    );
    await readList(b);
    expect(await deletesIn(b)).toEqual([`delete layouts/${desk}`]);

    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(await a.storage.restoreLayout(deleted.copy, library), (back) => ({ library: back }))
      )
    );
    await readList(b);

    expect(b.store.useLibraryStore.getState().library.entries.map(({ id }) => id)).toContain(desk);
    expect(await queued(b)).toContain(`put layouts/${desk}`);
    expect(await deletesIn(b)).toEqual([]);
  });

  it('stays in the account when the delete of the other tab arrives last', async () => {
    const a = await openTab({ listens: false });
    const b = await openTab({ listens: true });
    const { copy } = expectOk(
      await a.store.writeLibrary(async (library) =>
        map(await a.storage.deleteLayoutToRestore(desk, library, () => true), (gone) => {
          if (!gone) throw new Error('the layout is not stored');
          return gone;
        })
      )
    );
    await readList(b);
    expectOk(
      await a.store.writeLibrary(async (library) =>
        map(await a.storage.restoreLayout(copy, library), (back) => ({ library: back }))
      )
    );
    await readList(b);
    const entryIn = (tab: Tab) =>
      tab.store.useLibraryStore.getState().library.entries.find(({ id }) => id === desk);
    const restoredAt = entryIn(a)?.modifiedAt ?? 0;
    expect(await b.outbox.getAll()).toMatchObject([
      { op: 'delete', id: desk, modifiedAt: copy.entry.modifiedAt + 1 },
    ]);

    const account = new Map([[desk, { layout: named('Desk'), modifiedAt: restoredAt }]]);
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const id = url.split('/').pop() ?? '';
      if (init?.method !== 'DELETE') return Response.json({});
      const deletedAt = Number(new Headers(init.headers).get('X-Sync-Deleted-At') ?? Infinity);
      const stored = account.get(id);
      if (stored && stored.modifiedAt > deletedAt)
        return Response.json({ stored }, { status: 409 });
      account.delete(id);
      return new Response(null, { status: 204 });
    });
    b.engine.start(b.adapters);

    await vi.waitFor(async () => expect(await b.outbox.getAll()).toEqual([]));
    expect([...account.keys()]).toEqual([desk]);
    expect(entryIn(b)?.modifiedAt).toBe(restoredAt);
  });
});
