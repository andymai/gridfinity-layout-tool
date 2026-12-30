// @vitest-environment jsdom
import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { eventStore } from '@/core/cqrs/store/eventStore';
import {
  clearAllAppData,
  createSnapshot,
  initializeLayoutLibrary,
  loadLayoutAsync,
  loadSnapshots,
  resetStorageBackendCache,
  saveLayoutSync,
} from '@/core/storage';
import { EVENTS_STORE, eventDb } from '@/core/storage/backends/eventDb';
import {
  clearAllData,
  closeDatabase,
  getAllLayoutIds,
  loadMlData,
  saveMlData,
} from '@/core/storage/backends/indexedDB';
import {
  ClearRefusedError,
  _resetAppDataCleared,
  clearHereEnded,
  followClearsInOtherTabs,
  isAppDataCleared,
  restartApp,
  takeTurnToClear,
} from '@/core/storage/dataCleared';
import type * as DataCleared from '@/core/storage/dataCleared';
import { DATA_CLEAR_KEY } from '@/core/storage/storageKeys';
import { queueLibraryWrite, saveOpenLayout, useLayoutStore, useLibraryStore } from '@/core/store';
import { runClaim } from '@/core/sync/claim';
import { enqueue, getAll } from '@/core/sync/outbox';
import { unlessSignedOut } from '@/core/sync/session/pendingSignOut';
import { useSessionStore } from '@/core/sync/session/useSession';
import { runSignOut } from '@/core/sync/signOut';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { failNextTransaction, installIndexedDbFaults } from '@/test/indexedDbFaults';
import { fakeLocks } from '@/test/mocks/locks';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { folderAdapter } from './adapters/folderAdapter';
import { layoutAdapter } from './adapters/layoutAdapter';
import type { AdapterChange, SyncAdapter, SyncAdapters } from './adapters/types';
import { isWipePending, noteWipe, withdrawWipe } from '@/core/storage/pendingWipe';
import { WipeUnfinishedError, finishPendingWipe, runWipe } from './wipeLocal';

vi.mock('@/core/storage/dataCleared', async (importOriginal) => ({
  ...(await importOriginal<typeof DataCleared>()),
  restartApp: vi.fn(),
}));

const NOTHING: SyncAdapter = {
  list: () => Promise.resolve([]),
  get: () => Promise.resolve(null),
  applyRemote: () => Promise.resolve(),
  applyRemoteDelete: () => Promise.resolve(),
  subscribe: () => () => undefined,
};

const adapters = {
  layouts: layoutAdapter,
  folders: folderAdapter,
  designs: NOTHING,
  baseplates: NOTHING,
  designVersions: NOTHING,
  cutoutItems: NOTHING,
  cutoutFolders: NOTHING,
  settings: NOTHING,
} as unknown as SyncAdapters;

/** The page is leaving after a wipe, so what is left shows on the next one only. */
async function wipeAndStartAgain(running = adapters): Promise<void> {
  await runWipe(running);
  _resetAppDataCleared();
}

async function startApp() {
  const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
  useLibraryStore.getState().initLibrary(library);
  useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  return library;
}

beforeEach(async () => {
  resetAllStores();
  _resetAppDataCleared();
  localStorage.clear();
  await clearAllData();
  await eventStore.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a wipe', () => {
  it('lets a kind remove what its list leaves out, and reports a failure', async () => {
    const wipe = vi.fn(() => Promise.resolve());
    const applyRemoteDelete = vi.fn(() => Promise.resolve());
    const list = () => Promise.resolve([{ id: 'd1', payload: {}, modifiedAt: 1 }]);
    const designs = { ...NOTHING, list, applyRemoteDelete, wipe };
    const withDesigns = { ...adapters, designs } as unknown as SyncAdapters;
    await wipeAndStartAgain(withDesigns);
    expect(wipe).toHaveBeenCalledOnce();
    expect(applyRemoteDelete).not.toHaveBeenCalled();

    wipe.mockRejectedValueOnce(new Error('no database'));
    await expect(runWipe(withDesigns)).rejects.toThrow('no database');
  });

  it('leaves no layout, no history and no label data on the device', async () => {
    const { activeLayoutId: id } = await startApp();
    await createSnapshot(id, useLayoutStore.getState().layout, 'before');
    await saveMlData('label-sizes', { screws: ['1x1'] });

    await wipeAndStartAgain(adapters);

    expect(await getAllLayoutIds()).toEqual([]);
    expect(await loadLayoutAsync(id)).toBeNull();
    expect(await loadSnapshots(id)).toEqual([]);
    expect(await loadMlData('label-sizes')).toBeNull();
  });

  it('removes the copies that an older version kept in localStorage', async () => {
    await startApp();
    saveLayoutSync('old-copy', createTestLayout({ name: 'Old copy' }));
    localStorage.setItem('gridfinity-layout-v1', JSON.stringify(createTestLayout()));
    localStorage.setItem('gridfinity-ml-label-sizes-v1', JSON.stringify({ screws: ['1x1'] }));
    localStorage.setItem('gridfinity-settings-v1', '{}');

    await wipeAndStartAgain(adapters);

    const left = Object.keys(localStorage).filter((key) => key !== 'gridfinity-data-cleared');
    expect(left).toEqual(['gridfinity-settings-v1']);
    const library = await startApp();
    expect(library.entries.map((entry) => entry.name)).toEqual(['Untitled layout']);
  });

  it('removes what the person typed, published or looked at outside of any layout', async () => {
    localStorage.setItem('gridfinity-labels-v1', '{"state":{"entries":[]}}');
    localStorage.setItem('gridfinity-community-display-name-v1', 'Sam');
    localStorage.setItem('gridfinity-community-recently-viewed-v1', '[]');
    localStorage.setItem('gridfinity-community-digest-v1', '{"u1":{}}');
    localStorage.setItem('gridfinity-community-milestones-v1', '{"u1":[]}');
    localStorage.setItem('gridfinity-owned-share-revisions', '{"share-a":{}}');
    localStorage.setItem('gridfinity-designer-default-params-v1', '{"width":2}');
    localStorage.setItem('gflt-last-signed-in-user', 'u1');
    await wipeAndStartAgain();
    expect(Object.keys(localStorage)).toEqual(['gridfinity-data-cleared']);
  });

  it('reports no deletion, so the account keeps its layouts', async () => {
    await startApp();
    const changes: AdapterChange[] = [];
    const stop = layoutAdapter.subscribe((change) => changes.push(change));
    await wipeAndStartAgain(adapters);
    stop();
    expect(changes).toEqual([]);
  });

  it('removes what is there when it runs, in every kind', async () => {
    const items = new Set(['a']);
    const designs: SyncAdapter = {
      ...NOTHING,
      list: () => Promise.resolve([...items].map((id) => ({ id, payload: {}, modifiedAt: 1 }))),
      applyRemoteDelete: (id) => {
        items.delete(id);
        return Promise.resolve();
      },
    };
    items.add('saved-while-the-dialog-was-open');
    await wipeAndStartAgain({ ...adapters, designs } as unknown as SyncAdapters);
    expect(items.size).toBe(0);
  });

  it('removes the files of every kind once no item names them', async () => {
    const done: string[] = [];
    const adapter = (kind: string): SyncAdapter => ({
      ...NOTHING,
      list: () => Promise.resolve([{ id: kind, payload: {}, modifiedAt: 1 }]),
      applyRemoteDelete: (id) => Promise.resolve(void done.push(id)),
      removeUnusedFiles: () => Promise.resolve(void done.push('files')),
    });
    await wipeAndStartAgain({
      ...adapters,
      designs: adapter('design'),
      cutoutItems: { ...adapter('cutout'), removeUnusedFiles: undefined },
    } as unknown as SyncAdapters);
    expect(done).toEqual(['cutout', 'design', 'files']);
  });

  it('leaves the layouts, the open one with its entry, and every file when a kind fails', async () => {
    const { activeLayoutId: id } = await startApp();
    const removeUnusedFiles = vi.fn(() => Promise.resolve());
    const wipe = () => Promise.reject(new Error('no database'));
    const designs = { ...NOTHING, wipe, removeUnusedFiles };
    await expect(runWipe({ ...adapters, designs } as unknown as SyncAdapters)).rejects.toThrow(
      'no database'
    );
    expect(removeUnusedFiles).not.toHaveBeenCalled();
    expect(isAppDataCleared()).toBe(false);
    expect(await getAllLayoutIds()).toHaveLength(1);
    expect(useLibraryStore.getState().library.entries.map((entry) => entry.id)).toEqual([id]);
  });
});

describe('runWipe', () => {
  const failing = { ...NOTHING, wipe: () => Promise.reject(new Error('no database')) };

  it('is dropped when it fails before it has removed an item', async () => {
    await startApp();
    const running = { ...adapters, cutoutItems: failing } as unknown as SyncAdapters;
    await expect(runWipe(running)).rejects.not.toBeInstanceOf(WipeUnfinishedError);
    expect(isWipePending()).toBe(false);
  });

  it.each(['cutoutFolders', 'settings', 'baseplates', 'designs'])(
    'stays to be finished when it fails after that: %s',
    async (kind) => {
      await startApp();
      const running: SyncAdapters = { ...adapters, [kind]: failing };
      await expect(runWipe(running)).rejects.toBeInstanceOf(WipeUnfinishedError);
      expect(isWipePending()).toBe(true);
    }
  );

  it('empties the cutout library first, which loses all or nothing', async () => {
    const order: string[] = [];
    const noting = Object.fromEntries(
      Object.entries(adapters).map(([kind, adapter]) => [
        kind,
        { ...adapter, wipe: () => Promise.resolve(void order.push(kind)) },
      ])
    ) as unknown as SyncAdapters;
    await runWipe(noting);
    expect(order).toHaveLength(6);
    expect(order[0]).toBe('cutoutItems');
  });

  it('takes the session back from a sign-out that still sends changes, before it removes any', async () => {
    const order: string[] = [];
    const { request } = fakeLocks();
    const noteSteal = (name: string, options: LockOptions, ...rest: unknown[]) => {
      if (options.steal) order.push(name);
      return request(name, options, ...rest);
    };
    vi.stubGlobal('navigator', { locks: { request: noteSteal } });
    const cutoutItems = { ...NOTHING, wipe: () => Promise.resolve(void order.push('wipe')) };
    await runWipe({ ...adapters, cutoutItems } as unknown as SyncAdapters);
    vi.unstubAllGlobals();
    expect(order).toEqual(['gflt-pending-sign-out', 'wipe']);
  });

  it('starts after a write ahead of it, which can wait for a clear to end', async () => {
    const order: string[] = [];
    const ahead = queueLibraryWrite(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await clearHereEnded();
      order.push('import');
    });
    const designs = { ...NOTHING, wipe: () => Promise.resolve(void order.push('wipe')) };
    await Promise.all([ahead, runWipe({ ...adapters, designs } as unknown as SyncAdapters)]);
    expect(order).toEqual(['import', 'wipe']);
  });

  it('stores an edit that was saved while it ran, once it has failed', async () => {
    const { activeLayoutId: id } = await startApp();
    let saved: Promise<unknown> = Promise.resolve();
    const wipe = () => {
      const { layout, importLayout } = useLayoutStore.getState();
      importLayout({ ...layout, name: 'Edited' }, id, 'init');
      saved = saveOpenLayout().then(expectOk);
      return Promise.reject(new Error('no database'));
    };
    const designs = { ...NOTHING, wipe };
    await expect(runWipe({ ...adapters, designs } as unknown as SyncAdapters)).rejects.toThrow(
      'no database'
    );
    await saved;
    expect((await loadLayoutAsync(id))?.name).toBe('Edited');
  });
});

function takeDatabaseAway(): void {
  closeDatabase();
  eventDb.close();
  resetStorageBackendCache();
  vi.stubGlobal('indexedDB', undefined);
}

function refuseNotesOfWipes(): void {
  const { setItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('gflt-pending-wipe:')) throw new DOMException('QuotaExceededError');
    setItem.call(this, key, value);
  });
}

describe('the Ask AI chats', () => {
  const HISTORY = 'gridfinity-ask-ai-history-v1';
  const OPEN_CHAT = 'gridfinity:ask-ai';
  const KEPT = { isHistoryHere: true, openChat: 'before', isGoneInOtherTabs: false };
  const GONE = { isHistoryHere: false, openChat: null, isGoneInOtherTabs: true };

  const chats = async () => ({
    isHistoryHere: (await indexedDB.databases()).some(({ name }) => name === HISTORY),
    openChat: sessionStorage.getItem(OPEN_CHAT),
    isGoneInOtherTabs: localStorage.getItem(DATA_CLEAR_KEY)?.split(' ')[1] !== '',
  });
  const signOut = (choice: 'keep' | 'wipe') => () =>
    runSignOut({ adapters, promptKeepLocal: () => Promise.resolve(choice), onAnonymous: vi.fn() });
  const discard = () => {
    localStorage.setItem('gflt-last-signed-in-user', 'u1');
    const promptAccountMismatch = () => Promise.resolve('discard' as const);
    return runClaim({ adapters, userId: 'u2', newAccountLabel: 'b@x', promptAccountMismatch });
  };

  beforeEach(async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    await startApp();
    const upgrade = (db: IDBPDatabase) => void db.createObjectStore('chats').add('a chat', 1);
    (await openDB(HISTORY, 1, { upgrade })).close();
    sessionStorage.setItem(OPEN_CHAT, 'before');
    localStorage.setItem(DATA_CLEAR_KEY, 'earlier  done');
    _resetAppDataCleared();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it.each([
    ['go with "Wipe & sign out"', signOut('wipe'), 'wiped', GONE],
    ['go with "Discard" at the next sign-in', discard, 'discarded', GONE],
    ['stay with "Keep & sign out"', signOut('keep'), 'kept', KEPT],
  ])('%s', async (_title, run, status, expected) => {
    expect((await run()).status).toBe(status);
    expect(await chats()).toEqual(expected);
  });

  it('stay when the wipe fails before it has removed an item', async () => {
    const cutoutItems = { ...NOTHING, wipe: () => Promise.reject(new Error('no database')) };
    const failing = { ...adapters, cutoutItems } as unknown as SyncAdapters;
    await expect(runWipe(failing)).rejects.toThrow();
    expect(await chats()).toEqual(KEPT);
  });

  it.each([
    ['go also when a tab that does not answer has the database open', true, 0],
    ['leave the wipe to the next start when nothing can empty that database', false, 1],
  ])('%s', async (_title, canEmpty, left) => {
    const otherTab = await openDB(HISTORY);
    onTestFinished(() => otherTab.close());
    onTestFinished(installIndexedDbFaults());
    if (!canEmpty) failNextTransaction(HISTORY);
    expect(await runWipe(adapters).catch(() => false)).toBe(canEmpty);
    expect([isWipePending(), await otherTab.count('chats')]).toEqual([!canEmpty, left]);
  });

  it('go at the next start after a wipe that stopped in the middle', async () => {
    noteWipe();
    await finishPendingWipe(adapters, vi.fn());
    expect(await chats()).toEqual(GONE);
  });

  it('go at the first start with the database, which leaves a chat from after the wipe', async () => {
    takeDatabaseAway();
    await runWipe(adapters);
    expect(sessionStorage.getItem(OPEN_CHAT)).toBeNull();
    sessionStorage.setItem(OPEN_CHAT, 'since');
    localStorage.setItem(DATA_CLEAR_KEY, 'earlier  done');
    vi.unstubAllGlobals();
    expect((await chats()).isHistoryHere).toBe(true);
    _resetAppDataCleared();
    await finishPendingWipe(adapters, vi.fn());
    expect(await chats()).toEqual({ ...KEPT, isHistoryHere: false, openChat: 'since' });
  });
});

describe('in a browser without IndexedDB', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    takeDatabaseAway();
    await startApp();
    localStorage.setItem('gflt-last-signed-in-user', 'u1');
    localStorage.setItem('gridfinity-community-display-name-v1', 'Sam');
    localStorage.setItem('gridfinity-custom-bins-v1', '[{"id":"d1","name":"Client A"}]');
    localStorage.setItem('gridfinity-baseplate-registry-v1', '[{"id":"b1","name":"Client A"}]');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const expectWiped = (): void => {
    expect(isWipePending()).toBe(false);
    expect(JSON.stringify(Object.entries(localStorage))).not.toMatch(/Client A|Sam/);
    const layouts = Object.keys(localStorage).filter((key) => key.startsWith('gridfinity-layout-'));
    expect(layouts).toEqual([]);
    expect(localStorage.getItem('gridfinity-made-without-database')).toBeNull();
  };

  it('removes what localStorage holds, with the note of the account', async () => {
    expect(await runWipe(syncAdapters)).toBe(true);
    expectWiped();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
  });

  it('keeps the note of the account when the storage takes no note of the wipe', async () => {
    refuseNotesOfWipes();
    expect(await runWipe(syncAdapters)).toBe(true);
    expectWiped();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('u1');
  });

  it('finishes a pending wipe at the start, so the app does not stay closed', async () => {
    noteWipe();
    await finishPendingWipe(syncAdapters, vi.fn());
    expect(restartApp).toHaveBeenCalledOnce();
    expectWiped();
  });
});

describe('a wipe that has no database to empty', () => {
  const stopFollowing = vi.fn();
  const user = { userId: 'u1', provider: 'google', email: 'a@x', signedInAt: 100 } as const;

  /** Starts the app as the next page does, and again after a wipe that it finished. */
  async function openNextPage() {
    _resetAppDataCleared();
    vi.mocked(restartApp).mockClear();
    await finishPendingWipe(syncAdapters, stopFollowing);
    const restarts = vi.mocked(restartApp).mock.calls.length;
    _resetAppDataCleared();
    await finishPendingWipe(syncAdapters, stopFollowing);
    expect(restartApp).toHaveBeenCalledTimes(restarts);
    const library = await startApp();
    return { restarts, names: library.entries.map((entry) => entry.name) };
  }

  async function renameOpenLayout(name: string): Promise<void> {
    const { layout, importLayout } = useLayoutStore.getState();
    importLayout({ ...layout, name }, useLibraryStore.getState().library.activeLayoutId, 'init');
    await saveOpenLayout();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    await startApp();
    await renameOpenLayout('Stored');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1, op: 'put' });
    localStorage.setItem('gflt-last-signed-in-user', 'u1');
    takeDatabaseAway();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(stopFollowing).not.toHaveBeenCalled();
  });

  it.each([
    ['runs', () => runWipe(syncAdapters)],
    [
      'is finished by a start',
      async () => {
        noteWipe();
        await finishPendingWipe(syncAdapters, stopFollowing);
      },
    ],
  ])('empties it at the first start that has it, when the wipe %s', async (_title, wipe) => {
    await wipe();
    vi.unstubAllGlobals();
    expect(isWipePending()).toBe(true);
    expect(await openNextPage()).toEqual({ restarts: 1, names: ['Untitled layout'] });
    expect(await getAll()).toEqual([]);
    expect(isWipePending()).toBe(false);
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
  });

  it('keeps what was made since, at each start without it and at the one that empties it', async () => {
    await runWipe(syncAdapters);
    expect(await openNextPage()).toEqual({ restarts: 0, names: ['Untitled layout'] });
    await renameOpenLayout('Made since');
    localStorage.setItem('gridfinity-community-display-name-v1', 'Alex');
    localStorage.setItem('gflt-synced-settings-modified-at', '5');
    localStorage.setItem('gflt-last-signed-in-user', 'u2');
    expect(await openNextPage()).toEqual({ restarts: 0, names: ['Made since'] });

    vi.unstubAllGlobals();
    expect(await openNextPage()).toEqual({ restarts: 1, names: ['Made since'] });
    expect(useLayoutStore.getState().layout.name).toBe('Made since');
    expect(localStorage.getItem('gridfinity-community-display-name-v1')).toBe('Alex');
    expect(localStorage.getItem('gflt-synced-settings-modified-at')).toBe('5');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('u2');
    expect(await openNextPage()).toEqual({ restarts: 0, names: ['Made since'] });
  });

  it('leaves a whole wipe that another tab asks for meanwhile to the next start', async () => {
    await runWipe(syncAdapters);
    await openNextPage();
    await renameOpenLayout('Made since');
    vi.unstubAllGlobals();
    _resetAppDataCleared();
    const designs = { ...NOTHING, wipe: () => Promise.resolve(void noteWipe()) };
    await finishPendingWipe({ ...syncAdapters, designs } as unknown as SyncAdapters, stopFollowing);
    expect(restartApp).toHaveBeenCalledOnce();
    expect(isWipePending()).toBe(true);
    expect(await openNextPage()).toEqual({ restarts: 1, names: ['Untitled layout'] });
  });

  it('removes what was made since when the person asks for a wipe that storage cannot note', async () => {
    await runWipe(syncAdapters);
    await openNextPage();
    await renameOpenLayout('Made since');
    vi.unstubAllGlobals();
    refuseNotesOfWipes();
    expect(await runWipe(syncAdapters)).toBe(true);
    expect(await openNextPage()).toEqual({ restarts: 0, names: ['Untitled layout'] });
  });

  it('completes the sign-out, also at a start before the server has confirmed it', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const onAnonymous = vi.fn();
    const promptKeepLocal = () => Promise.resolve('wipe' as const);
    useSessionStore.setState({ status: 'authenticated', user });
    const result = await runSignOut({ adapters: syncAdapters, promptKeepLocal, onAnonymous });
    useSessionStore.setState({ user: null });
    expect(result.status).toBe('wiped');
    expect(onAnonymous).toHaveBeenCalledOnce();
    await openNextPage();
    expect(await unlessSignedOut(user)).toBeNull();
  });

  describe('and that "Clear all data" asked for', () => {
    const HISTORY = 'gridfinity-ask-ai-history-v1';
    const DELETED = [HISTORY, 'gridfinity-mesh-cache', 'gridfinity-baseplate-export-v1'];

    const databasesLeft = async (): Promise<string[]> => {
      const names = (await indexedDB.databases()).map(({ name }) => name);
      return DELETED.filter((name) => names.includes(name));
    };

    async function makeDatabase(name: string): Promise<void> {
      await new Promise<void>((resolve) => {
        const request = indexedDB.open(name, 1);
        request.onsuccess = () => resolve(request.result.close());
      });
    }

    it.each(['with the database', 'without it'])(
      'leaves the next start with the database the same data, %s',
      async (kind) => {
        vi.unstubAllGlobals();
        const id = useLibraryStore.getState().library.activeLayoutId;
        await createSnapshot(id, useLayoutStore.getState().layout, 'before');
        await saveMlData('label-sizes', { screws: ['1x1'] });
        await eventDb.run((db) => db.put(EVENTS_STORE, { meta: { id: 'evt_1' } }));
        for (const name of DELETED) await makeDatabase(name);
        const payload = { name: 'Box', params: DEFAULT_BIN_PARAMS };
        await syncAdapters.designs.applyRemote({
          id: 'design_box',
          payload,
          modifiedAt: 1,
          schemaVersion: 1,
        });
        if (kind === 'without it') takeDatabaseAway();

        await clearAllAppData();
        vi.unstubAllGlobals();
        const { names } = await openNextPage();

        const left = {
          names,
          layout: await loadLayoutAsync(id),
          snapshots: await loadSnapshots(id),
          mlData: await loadMlData('label-sizes'),
          events: await eventDb.run((db) => db.count(EVENTS_STORE)),
          databases: await databasesLeft(),
          designs: (await syncAdapters.designs.list()).map((design) => design.id),
          outbox: (await getAll()).map((entry) => entry.key),
          account: localStorage.getItem('gflt-last-signed-in-user'),
        };
        await syncAdapters.designs.applyRemoteDelete('design_box');
        expect(left).toEqual({
          names: ['Untitled layout'],
          layout: null,
          snapshots: [],
          mlData: null,
          events: 0,
          databases: [],
          designs: ['design_box'],
          outbox: ['layouts:a'],
          account: 'u1',
        });
      }
    );

    it('opens the app at each start in a browser that never has one', async () => {
      await clearAllAppData();
      expect(await openNextPage()).toEqual({ restarts: 0, names: ['Untitled layout'] });
      expect(await openNextPage()).toEqual({ restarts: 0, names: ['Untitled layout'] });
    });

    it('keeps what was made since, at the start that empties it and after that', async () => {
      await clearAllAppData();
      await openNextPage();
      await renameOpenLayout('Made since');
      localStorage.setItem('gridfinity-community-display-name-v1', 'Alex');

      vi.unstubAllGlobals();
      expect(await openNextPage()).toEqual({ restarts: 1, names: ['Made since'] });
      expect(useLayoutStore.getState().layout.name).toBe('Made since');
      expect(localStorage.getItem('gridfinity-community-display-name-v1')).toBe('Alex');
      expect(await openNextPage()).toEqual({ restarts: 0, names: ['Made since'] });
    });

    it('finishes next to a wipe after a sign-out, which removes other data', async () => {
      vi.unstubAllGlobals();
      await makeDatabase(HISTORY);
      takeDatabaseAway();
      await clearAllAppData();
      await openNextPage();
      await runWipe(syncAdapters);

      vi.unstubAllGlobals();
      for (let start = 0; start < 2; start++) {
        _resetAppDataCleared();
        await finishPendingWipe(syncAdapters, stopFollowing);
      }
      expect(restartApp).toHaveBeenCalledTimes(2);
      expect(await openNextPage()).toEqual({ restarts: 0, names: ['Untitled layout'] });
      expect([await databasesLeft(), await getAll()]).toEqual([[], []]);
    });

    const failToDeleteDatabase = () =>
      vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
        throw new Error('damaged');
      });

    const failToRemoveNote = () => {
      const { removeItem } = Storage.prototype;
      return vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
        this: Storage,
        key
      ) {
        if (key === 'gflt-pending-clear') throw new Error('damaged');
        removeItem.call(this, key);
      });
    };

    it.each([
      ['the database fails', failToDeleteDatabase],
      ['the note stays', failToRemoveNote],
    ])('keeps the app closed while %s, and tries again', async (_title, fail) => {
      await clearAllAppData();
      vi.unstubAllGlobals();
      _resetAppDataCleared();
      const failure = fail();
      const closed = finishPendingWipe(syncAdapters, vi.fn());
      await expect(closed).rejects.toBeInstanceOf(WipeUnfinishedError);
      expect(restartApp).not.toHaveBeenCalled();
      failure.mockRestore();
      expect(await openNextPage()).toEqual({ restarts: 1, names: ['Untitled layout'] });
    });

    it('stays for the next start when the person asks again and the database fails', async () => {
      vi.unstubAllGlobals();
      await makeDatabase(HISTORY);
      takeDatabaseAway();
      await clearAllAppData();
      vi.unstubAllGlobals();
      _resetAppDataCleared();
      const failure = failToDeleteDatabase();
      await expect(clearAllAppData()).rejects.toThrow('damaged');
      failure.mockRestore();
      expect(await databasesLeft()).toEqual([HISTORY]);
      expect(await openNextPage()).toEqual({ restarts: 1, names: ['Untitled layout'] });
      expect(await databasesLeft()).toEqual([]);
    });
  });
});

describe('the start of the app', () => {
  const logged = { ...NOTHING, wipe: vi.fn(() => Promise.resolve()) };
  const withDesigns = { ...adapters, designs: logged } as unknown as SyncAdapters;
  const stopFollowing = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finishes a wipe that the last page did not', async () => {
    await startApp();
    noteWipe();
    await finishPendingWipe(withDesigns, stopFollowing);
    expect(restartApp).toHaveBeenCalledOnce();
    expect(isWipePending()).toBe(false);
    _resetAppDataCleared();
    expect(await getAllLayoutIds()).toEqual([]);
  });

  it('can finish any wipe whose page closes halfway', async () => {
    await startApp();
    const halfway: boolean[] = [];
    logged.wipe.mockImplementationOnce(() => Promise.resolve(void halfway.push(isWipePending())));
    await runWipe(withDesigns);
    expect(halfway).toEqual([true]);
    expect(isWipePending()).toBe(false);
  });

  it('can finish a wipe whose page closes while it waits for its turn', async () => {
    await startApp();
    let goOn = (): void => undefined;
    const blocked = new Promise<void>((resolve) => (goOn = resolve));
    const ahead = queueLibraryWrite(() => blocked);
    const wipe = runWipe(withDesigns);
    const meanwhile = isWipePending();
    goOn();
    await Promise.all([ahead, wipe]);
    expect(meanwhile).toBe(true);
    expect(isWipePending()).toBe(false);
  });

  it('can finish the wipe that another tab asked for while this one failed', async () => {
    await startApp();
    let theirs = '';
    const wipe = () => {
      theirs = noteWipe();
      return Promise.reject(new Error('no database'));
    };
    const cutoutItems = { ...NOTHING, wipe };
    const failing = { ...adapters, cutoutItems } as unknown as SyncAdapters;
    await expect(runWipe(failing)).rejects.toThrow('no database');
    expect(isWipePending()).toBe(true);
    withdrawWipe(theirs);
    expect(isWipePending()).toBe(false);
  });

  it('has nothing to finish when one wipe did what several tabs asked for', async () => {
    await startApp();
    noteWipe();
    noteWipe();
    await runWipe(withDesigns);
    expect(isWipePending()).toBe(false);
  });

  it('drops a wipe that is no longer wanted at its turn', async () => {
    await startApp();
    expect(await runWipe(withDesigns, () => false)).toBe(false);
    expect(isWipePending()).toBe(false);
    expect(logged.wipe).not.toHaveBeenCalled();
  });

  it('asks once more whether it is wanted when it has got its turn among the tabs', async () => {
    await startApp();
    let wanted = true;
    const locks = fakeLocks();
    vi.stubGlobal('navigator', { locks });
    const giveBack = await takeTurnToClear();
    const wipe = runWipe(withDesigns, () => wanted);
    wanted = false;
    giveBack();
    expect(await wipe).toBe(false);
    vi.unstubAllGlobals();
    await vi.waitFor(() => expect(locks.held).toEqual([]));
    expect(isWipePending()).toBe(false);
    expect(isAppDataCleared()).toBe(false);
    expect(logged.wipe).not.toHaveBeenCalled();
  });

  it('wipes nothing that nobody asked for', async () => {
    await startApp();
    await finishPendingWipe(withDesigns, stopFollowing);
    expect(logged.wipe).not.toHaveBeenCalled();
    expect(restartApp).not.toHaveBeenCalled();
    expect(await getAllLayoutIds()).toHaveLength(1);
  });

  it('tries again for files that a wipe could not remove', async () => {
    const removeUnusedFiles = vi.fn<() => Promise<void>>();
    removeUnusedFiles.mockRejectedValue(new Error('no database'));
    const designs = { ...NOTHING, removeUnusedFiles };
    const withFiles = { ...adapters, designs } as unknown as SyncAdapters;
    await wipeAndStartAgain(withFiles);
    expect(isWipePending()).toBe(true);
    await expect(finishPendingWipe(withFiles, stopFollowing)).rejects.toThrow(
      'some files are left'
    );
    expect(restartApp).not.toHaveBeenCalled();

    _resetAppDataCleared();
    removeUnusedFiles.mockResolvedValue(undefined);
    await finishPendingWipe(withFiles, stopFollowing);
    expect(restartApp).toHaveBeenCalledOnce();
    expect(isWipePending()).toBe(false);
  });

  describe('while another tab has the turn to clear', () => {
    let unfollow = (): void => undefined;
    let giveBack = (): void => undefined;

    beforeEach(async () => {
      await startApp();
      unfollow = followClearsInOtherTabs();
      vi.stubGlobal('navigator', { locks: fakeLocks() });
      giveBack = await takeTurnToClear();
    });

    afterEach(() => {
      unfollow();
      vi.unstubAllGlobals();
    });

    const otherTabClears = (): void => {
      localStorage.setItem(DATA_CLEAR_KEY, 'other  running');
      giveBack();
    };

    it('leaves the wipe to the next start once that tab clears', async () => {
      const wipe = runWipe(withDesigns);
      otherTabClears();
      await expect(wipe).rejects.toThrow(ClearRefusedError);
      expect(isWipePending()).toBe(true);
      expect(logged.wipe).not.toHaveBeenCalled();
    });

    it('drops a wipe that nobody wants any more once that tab clears', async () => {
      const wipe = runWipe(withDesigns, () => false);
      otherTabClears();
      expect(await wipe).toBe(false);
      expect(isWipePending()).toBe(false);
    });

    it('wipes after all when that tab gives its turn back unused', async () => {
      const wipe = runWipe(withDesigns);
      giveBack();
      expect(await wipe).toBe(true);
      expect(logged.wipe).toHaveBeenCalledOnce();
      expect(isWipePending()).toBe(false);
    });

    it('leaves the pending wipe to that tab, which starts this one again', async () => {
      noteWipe();
      const finishing = finishPendingWipe(withDesigns, stopFollowing);
      otherTabClears();
      await finishing;
      expect(isWipePending()).toBe(true);
      expect(logged.wipe).not.toHaveBeenCalled();
      expect(stopFollowing).not.toHaveBeenCalled();
    });

    it('finishes the pending wipe when that tab gives its turn back unused', async () => {
      noteWipe();
      const finishing = finishPendingWipe(withDesigns, stopFollowing);
      giveBack();
      await finishing;
      expect(logged.wipe).toHaveBeenCalledOnce();
      expect(restartApp).toHaveBeenCalledOnce();
      expect(isWipePending()).toBe(false);
    });

    it('goes on with the start when that tab has withdrawn the wipe', async () => {
      const asked = noteWipe();
      const finishing = finishPendingWipe(withDesigns, stopFollowing);
      withdrawWipe(asked);
      giveBack();
      await finishing;
      expect(logged.wipe).not.toHaveBeenCalled();
      expect(restartApp).not.toHaveBeenCalled();
      expect(await getAllLayoutIds()).toHaveLength(1);
    });
  });

  it('keeps the app closed while the wipe fails, and tries again', async () => {
    await startApp();
    noteWipe();
    logged.wipe.mockRejectedValueOnce(new Error('no database'));
    const closed = finishPendingWipe(withDesigns, stopFollowing);
    await expect(closed).rejects.toThrow(WipeUnfinishedError);
    await expect(closed).rejects.toThrow('no database');
    expect(restartApp).not.toHaveBeenCalled();
    expect(stopFollowing).toHaveBeenCalledOnce();
    await finishPendingWipe(withDesigns, stopFollowing);
    expect(restartApp).toHaveBeenCalledOnce();
    expect(isWipePending()).toBe(false);
  });

  it('gives two tabs that start at once the same library', async () => {
    const starts = await Promise.all([initializeLayoutLibrary(), initializeLayoutLibrary()]);
    const [one, other] = starts.map(expectOk);
    expect(other.library.activeLayoutId).toBe(one.library.activeLayoutId);
    expect(await getAllLayoutIds()).toHaveLength(1);
  });
});
