// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventStore } from '@/core/cqrs/store/eventStore';
import {
  createSnapshot,
  initializeLayoutLibrary,
  loadLayoutAsync,
  loadSnapshots,
  saveLayoutSync,
} from '@/core/storage';
import {
  clearAllData,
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
} from '@/core/storage/dataCleared';
import type * as DataCleared from '@/core/storage/dataCleared';
import { DATA_CLEAR_KEY } from '@/core/storage/storageKeys';
import { queueLibraryWrite, saveOpenLayout, useLayoutStore, useLibraryStore } from '@/core/store';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { folderAdapter } from './adapters/folderAdapter';
import { layoutAdapter } from './adapters/layoutAdapter';
import type { AdapterChange, SyncAdapter, SyncAdapters } from './adapters/types';
import { noteWipe, withdrawWipe } from '@/core/storage/pendingWipe';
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
  const { library, activeLayout } = await initializeLayoutLibrary();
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
  const isNoted = () => localStorage.getItem('gflt-pending-wipe') !== null;

  it('is dropped when it fails while every open item still has its stored copy', async () => {
    await startApp();
    const running = { ...adapters, cutoutItems: failing } as unknown as SyncAdapters;
    await expect(runWipe(running)).rejects.not.toBeInstanceOf(WipeUnfinishedError);
    expect(isNoted()).toBe(false);
  });

  it.each(['baseplates', 'designs'])(
    'stays to be finished once an editor can have lost its stored copy: %s',
    async (kind) => {
      await startApp();
      const running: SyncAdapters = { ...adapters, [kind]: failing };
      await expect(runWipe(running)).rejects.toBeInstanceOf(WipeUnfinishedError);
      expect(isNoted()).toBe(true);
    }
  );

  it('empties what can be open in an editor after everything else', async () => {
    const order: string[] = [];
    const noting = Object.fromEntries(
      Object.entries(adapters).map(([kind, adapter]) => [
        kind,
        { ...adapter, wipe: () => Promise.resolve(void order.push(kind)) },
      ])
    ) as unknown as SyncAdapters;
    await runWipe(noting);
    expect(order).toHaveLength(6);
    expect(order.slice(-3)).toEqual(['baseplates', 'designs', 'designVersions']);
  });

  it('takes the session back from a sign-out that still sends changes, before it removes any', async () => {
    const order: string[] = [];
    const request = (
      name: string,
      options: LockOptions,
      run: (lock: object) => Promise<unknown>
    ) => {
      if (options.steal) order.push(name);
      return run({});
    };
    vi.stubGlobal('navigator', { locks: { request } });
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

describe('the start of the app', () => {
  const pending = () => localStorage.getItem('gflt-pending-wipe');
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
    expect(pending()).toBeNull();
    _resetAppDataCleared();
    expect(await getAllLayoutIds()).toEqual([]);
  });

  it('can finish any wipe whose page closes halfway', async () => {
    await startApp();
    const halfway: Array<string | null> = [];
    logged.wipe.mockImplementationOnce(() => Promise.resolve(void halfway.push(pending())));
    await runWipe(withDesigns);
    expect(halfway).toEqual([expect.any(String)]);
    expect(pending()).toBeNull();
  });

  it('can finish a wipe whose page closes while it waits for its turn', async () => {
    await startApp();
    let goOn = (): void => undefined;
    const blocked = new Promise<void>((resolve) => (goOn = resolve));
    const ahead = queueLibraryWrite(() => blocked);
    const wipe = runWipe(withDesigns);
    const meanwhile = pending();
    goOn();
    await Promise.all([ahead, wipe]);
    expect(meanwhile).not.toBeNull();
    expect(pending()).toBeNull();
  });

  it('can finish a wipe that a clear in another tab got ahead of', async () => {
    await startApp();
    const request = (_name: string, _options: unknown, run: (lock: null) => Promise<void>) =>
      run(null);
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(runWipe(withDesigns)).rejects.toThrow(ClearRefusedError);
    vi.unstubAllGlobals();
    expect(pending()).not.toBeNull();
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
    expect(pending()).toBe(theirs);
  });

  it('has nothing to finish when one wipe did what several tabs asked for', async () => {
    await startApp();
    noteWipe();
    noteWipe();
    await runWipe(withDesigns);
    expect(pending()).toBeNull();
  });

  it('drops a wipe that is no longer wanted at its turn', async () => {
    await startApp();
    expect(await runWipe(withDesigns, () => false)).toBe(false);
    expect(pending()).toBeNull();
    expect(logged.wipe).not.toHaveBeenCalled();
  });

  it('asks once more whether it is wanted when it has got its turn among the tabs', async () => {
    await startApp();
    let wanted = true;
    const turnGivenBack = vi.fn();
    const request = (_name: string, _options: unknown, run: (lock: object) => Promise<void>) => {
      wanted = false;
      return run({}).finally(turnGivenBack);
    };
    vi.stubGlobal('navigator', { locks: { request } });
    expect(await runWipe(withDesigns, () => wanted)).toBe(false);
    vi.unstubAllGlobals();
    expect(turnGivenBack).toHaveBeenCalledOnce();
    expect(pending()).toBeNull();
    expect(isAppDataCleared()).toBe(false);
    expect(logged.wipe).not.toHaveBeenCalled();
  });

  it('drops a wipe that is no longer wanted when another tab got ahead of it', async () => {
    await startApp();
    const request = (_name: string, _options: unknown, run: (lock: null) => Promise<void>) =>
      run(null);
    vi.stubGlobal('navigator', { locks: { request } });
    expect(await runWipe(withDesigns, () => false)).toBe(false);
    vi.unstubAllGlobals();
    expect(pending()).toBeNull();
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
    expect(pending()).not.toBeNull();
    await expect(finishPendingWipe(withFiles, stopFollowing)).rejects.toThrow(
      'some files are left'
    );
    expect(restartApp).not.toHaveBeenCalled();

    _resetAppDataCleared();
    removeUnusedFiles.mockResolvedValue(undefined);
    await finishPendingWipe(withFiles, stopFollowing);
    expect(restartApp).toHaveBeenCalledOnce();
    expect(pending()).toBeNull();
  });

  describe('while another tab has the turn to clear', () => {
    /** Grants the turn from the second time on that this page asks for it. */
    const refuseOnce = (meanwhile: () => void): void => {
      let refused = false;
      const request = (_name: string, _options: unknown, run: (lock: unknown) => Promise<void>) => {
        if (refused) return run({});
        refused = true;
        return run(null).finally(meanwhile);
      };
      vi.stubGlobal('navigator', { locks: { request } });
    };
    let unfollow = (): void => undefined;
    let asked = '';

    beforeEach(async () => {
      await startApp();
      unfollow = followClearsInOtherTabs();
      asked = noteWipe();
    });

    afterEach(() => {
      unfollow();
      vi.unstubAllGlobals();
    });

    it('leaves the wipe to that tab, which starts this one again', async () => {
      refuseOnce(() => localStorage.setItem(DATA_CLEAR_KEY, 'other  running'));
      await finishPendingWipe(withDesigns, stopFollowing);
      expect(pending()).not.toBeNull();
      expect(logged.wipe).not.toHaveBeenCalled();
      expect(stopFollowing).not.toHaveBeenCalled();
    });

    it('wipes after all when that tab gives its turn back', async () => {
      refuseOnce(() => undefined);
      await finishPendingWipe(withDesigns, stopFollowing);
      expect(logged.wipe).toHaveBeenCalledOnce();
      expect(restartApp).toHaveBeenCalledOnce();
      expect(pending()).toBeNull();
    });

    it('goes on with the start when that tab has withdrawn the wipe', async () => {
      refuseOnce(() => withdrawWipe(asked));
      await finishPendingWipe(withDesigns, stopFollowing);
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
    expect(pending()).toBeNull();
  });

  it('gives two tabs that start at once the same library', async () => {
    const [one, other] = await Promise.all([initializeLayoutLibrary(), initializeLayoutLibrary()]);
    expect(other.library.activeLayoutId).toBe(one.library.activeLayoutId);
    expect(await getAllLayoutIds()).toHaveLength(1);
  });
});
