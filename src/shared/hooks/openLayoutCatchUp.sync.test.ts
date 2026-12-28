/**
 * Two open tabs of one signed-in browser. Each tab has its own copy of every
 * module, with the real stores, adapters and engine, and both share the real
 * storage and the outbox. Only the server is a stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import type { SyncAdapter, SyncAdapters } from '@/core/sync/adapters/types';
import * as outbox from '@/core/sync/outbox';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { expectOk } from '@/test/testUtils';

interface Sent {
  readonly method: string;
  readonly item: string;
  readonly name?: string;
}

const requests: Sent[] = [];
let isServerUp = true;

const quiet: SyncAdapter = {
  list: async () => [],
  get: async () => null,
  applyRemote: async () => undefined,
  applyRemoteDelete: async () => undefined,
  subscribe: () => () => undefined,
};

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });

const turns = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

async function openTab(id: LayoutId) {
  vi.resetModules();
  const engine = await import('@/core/sync/engine');
  const { layoutAdapter } = await import('@/core/sync/adapters/layoutAdapter');
  const { folderAdapter } = await import('@/core/sync/adapters/folderAdapter');
  const { layoutCommands } = await import('@/test/layoutCommands');
  const { createLayoutEntry, deleteLayoutWithEntry, loadLayoutAsync, loadLibraryAsync } =
    await import('@/core/storage');
  const store = await import('@/core/store');
  const { queueCatchUp } = await import('./openLayoutCatchUp');
  const { renameLibraryLayout } = await import('./renameLayout');
  const { connectLibraryPersistence, eventBus } = await import('@/core/cqrs');

  const library = await loadLibraryAsync();
  const layout = await loadLayoutAsync(id);
  if (!library || !layout) throw new Error('nothing in storage');
  store.useLibraryStore.getState().initLibrary(library);
  store.useLayoutStore.getState().importLayout(layout, id, 'init');
  store.noteStoredCopy(id, store.useLayoutStore.getState().layout);
  const disconnect = connectLibraryPersistence(eventBus);
  engine.start({
    designs: quiet,
    baseplates: quiet,
    designVersions: quiet,
    cutoutItems: quiet,
    cutoutFolders: quiet,
    settings: quiet,
    folders: folderAdapter,
    layouts: layoutAdapter,
  } as unknown as SyncAdapters);
  const events: string[] = [];
  engine.onEngineEvent(({ type }) => events.push(type));
  // The engine sends what is queued at its start. Here nothing is.
  await turns();
  return {
    events,
    openName: () => store.useLayoutStore.getState().layout.name,
    listed: () => store.useLibraryStore.getState().library.entries.map((entry) => entry.name),
    async rename(name: string): Promise<void> {
      layoutCommands.setName(name);
      expect(await store.saveOpenLayout()).toMatchObject({ ok: true });
    },
    async create(name: string): Promise<LayoutId> {
      const created = await store.writeLibrary((held) => createLayoutEntry(named(name), held));
      return toLayoutId(expectOk(created).layoutId);
    },
    async renameInLibrary(name: string): Promise<void> {
      expect(await renameLibraryLayout(id, name, layoutCommands)).toMatchObject({ ok: true });
    },
    async remove(gone: LayoutId): Promise<void> {
      const removed = await store.writeLibrary((held) => deleteLayoutWithEntry(gone, held));
      expect(removed).toMatchObject({ ok: true });
    },
    async share(): Promise<void> {
      await layoutCommands.setCloudShare(id, {
        id: 'share-1',
        deleteToken: 'token-1',
        permission: 'view',
        sharedAt: 1,
      });
      await vi.waitFor(async () => {
        const stored = await loadLibraryAsync();
        expect(stored?.entries.find((entry) => entry.id === id)?.cloudShare).toBeDefined();
      });
    },
    /** What each tab does when another one tells it that the library changed. */
    catchUp: () => queueCatchUp(),
    /** What a tab does 3 seconds after an edit, and when it goes to the background. */
    flush: () => engine.flushNow(),
    close: () => {
      disconnect();
      return engine.stop();
    },
  };
}

type Tab = Awaited<ReturnType<typeof openTab>>;

const uploads = (): (string | undefined)[] =>
  requests.filter(({ method }) => method === 'PUT').map(({ name }) => name);

async function allSent(): Promise<void> {
  await vi.waitFor(async () => {
    expect(requests).not.toEqual([]);
    expect(await outbox.getAll()).toEqual([]);
  });
}

/** Real turns for anything that a tab still wants to send. */
async function settle(tabs: readonly Tab[]): Promise<void> {
  await turns();
  await Promise.all(tabs.map((tab) => tab.flush()));
}

describe('a save in one of two open tabs', () => {
  let saving: Tab;
  let idle: Tab;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    requests.length = 0;
    isServerUp = true;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (!isServerUp) return new Response(null, { status: 503 });
      const body = init.body === undefined ? null : JSON.parse(init.body as string);
      requests.push({
        method: init.method ?? 'GET',
        item: url.replace('/api/sync/', ''),
        name: body?.layout?.name,
      });
      return new Response(null, { status: 200 });
    });
    await clearAllData();
    await outbox.clearAll();
    const { createLayoutEntry } = await import('@/core/storage');
    const empty: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: toLayoutId(''),
      settings: {},
      entries: [],
    };
    const created = expectOk(await createLayoutEntry(named('Drawer'), empty, { activate: true }));
    const id = toLayoutId(created.layoutId);
    saving = await openTab(id);
    idle = await openTab(id);
  });

  afterEach(async () => {
    await Promise.all([saving.close(), idle.close()]);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is uploaded once, by the tab that made it', async () => {
    await saving.rename('Edited');
    await allSent();

    expect(await idle.catchUp()).toBe('reloaded');
    await settle([saving, idle]);

    expect(idle.openName()).toBe('Edited');
    expect(uploads()).toEqual(['Edited']);
    expect([...saving.events, ...idle.events]).toEqual([]);
  });

  it('is uploaded once when it makes a new layout', async () => {
    await saving.create('New');
    await allSent();

    await idle.catchUp();
    await settle([saving, idle]);

    expect(idle.listed()).toEqual(['Drawer', 'New']);
    expect(uploads()).toEqual(['New']);
  });

  it('does not keep an edit in the other tab from being uploaded', async () => {
    await saving.rename('Edited');
    await allSent();
    await idle.catchUp();

    await idle.rename('Edited again');
    await vi.waitFor(() => expect(uploads()).toContain('Edited again'));
    await settle([saving, idle]);

    expect(uploads()).toEqual(['Edited', 'Edited again']);
  });

  it('is sent by the other tab when its own tab closes with the upload still queued', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    isServerUp = false;
    await saving.rename('Edited');
    await vi.waitFor(async () => {
      const [queued] = await outbox.getAll();
      expect(queued.attempts).toBeGreaterThan(0);
    });
    await saving.close();
    isServerUp = true;

    await idle.catchUp();
    // Nobody edits, pulls or flushes here.
    for (let second = 0; second < 10; second++) {
      await vi.advanceTimersByTimeAsync(1_000);
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(uploads()).toEqual(['Edited']);
    expect(await outbox.getAll()).toEqual([]);
  });

  describe('keeps a new layout of the other tab, which it has not read yet, when it', () => {
    let shelf: LayoutId;

    beforeEach(async () => {
      shelf = await idle.create('Shelf');
      await saving.catchUp();
      await idle.create('New');
    });

    const deleted = (): string[] =>
      requests.filter(({ method }) => method === 'DELETE').map(({ item }) => item);

    async function bothTabsRead(): Promise<void> {
      await idle.catchUp();
      await saving.catchUp();
      await settle([saving, idle]);
    }

    it('renames a layout', async () => {
      await saving.renameInLibrary('Garage');
      await bothTabsRead();

      expect(deleted()).toEqual([]);
      expect(idle.listed()).toEqual(['Garage', 'Shelf', 'New']);
      expect(saving.listed()).toEqual(['Garage', 'Shelf', 'New']);
    });

    it('shares a layout', async () => {
      await saving.share();
      await bothTabsRead();

      expect(deleted()).toEqual([]);
      expect(idle.listed()).toEqual(['Drawer', 'Shelf', 'New']);
      expect(saving.listed()).toEqual(['Drawer', 'Shelf', 'New']);
    });

    it('deletes a layout', async () => {
      await saving.remove(shelf);
      await bothTabsRead();

      expect(new Set(deleted())).toEqual(new Set([`layouts/${shelf}`]));
      expect(idle.listed()).toEqual(['Drawer', 'New']);
      expect(saving.listed()).toEqual(['Drawer', 'New']);
    });
  });
});
