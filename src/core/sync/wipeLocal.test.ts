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
import { _resetAppDataCleared, clearHereEnded, isAppDataCleared } from '@/core/storage/dataCleared';
import { queueLibraryWrite, saveOpenLayout, useLayoutStore, useLibraryStore } from '@/core/store';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { folderAdapter } from './adapters/folderAdapter';
import { layoutAdapter } from './adapters/layoutAdapter';
import type { AdapterChange, SyncAdapter, SyncAdapters } from './adapters/types';
import { runWipe, wipeLocal } from './wipeLocal';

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

describe('wipeLocal', () => {
  it('lets a kind remove what its list leaves out, and reports a failure', async () => {
    const wipe = vi.fn(() => Promise.resolve());
    const applyRemoteDelete = vi.fn(() => Promise.resolve());
    const list = () => Promise.resolve([{ id: 'd1', payload: {}, modifiedAt: 1 }]);
    const designs = { ...NOTHING, list, applyRemoteDelete, wipe };
    const withDesigns = { ...adapters, designs } as unknown as SyncAdapters;
    await wipeLocal(withDesigns);
    expect(wipe).toHaveBeenCalledOnce();
    expect(applyRemoteDelete).not.toHaveBeenCalled();

    wipe.mockRejectedValueOnce(new Error('no database'));
    await expect(wipeLocal(withDesigns)).rejects.toThrow('no database');
  });

  it('leaves no layout, no history and no label data on the device', async () => {
    const { activeLayoutId: id } = await startApp();
    await createSnapshot(id, useLayoutStore.getState().layout, 'before');
    await saveMlData('label-sizes', { screws: ['1x1'] });

    await wipeLocal(adapters);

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

    await wipeLocal(adapters);

    const left = Object.keys(localStorage).filter((key) => key !== 'gridfinity-data-cleared');
    expect(left).toEqual(['gridfinity-settings-v1']);
    const library = await startApp();
    expect(library.entries.map((entry) => entry.name)).toEqual(['Untitled layout']);
  });

  it('reports no deletion, so the account keeps its layouts', async () => {
    await startApp();
    const changes: AdapterChange[] = [];
    const stop = layoutAdapter.subscribe((change) => changes.push(change));
    await wipeLocal(adapters);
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
    await wipeLocal({ ...adapters, designs } as unknown as SyncAdapters);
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
    await wipeLocal({
      ...adapters,
      designs: adapter('design'),
      cutoutItems: { ...adapter('cutout'), removeUnusedFiles: undefined },
    } as unknown as SyncAdapters);
    expect(done).toEqual(['design', 'cutout', 'files']);
  });

  it('leaves the layouts and the open one with its entry when another kind fails', async () => {
    const { activeLayoutId: id } = await startApp();
    const designs = { ...NOTHING, wipe: () => Promise.reject(new Error('no database')) };
    await expect(wipeLocal({ ...adapters, designs } as unknown as SyncAdapters)).rejects.toThrow(
      'no database'
    );
    expect(await getAllLayoutIds()).toHaveLength(1);
    expect(useLibraryStore.getState().library.entries.map((entry) => entry.id)).toEqual([id]);
  });

  it('does not stop the saves of its own tab, which can still fail to sign out', async () => {
    await startApp();
    await wipeLocal(adapters);
    expect(isAppDataCleared()).toBe(false);
  });
});

describe('runWipe', () => {
  it('starts after a write ahead of it, which can wait for a clear to end', async () => {
    const order: string[] = [];
    const ahead = queueLibraryWrite(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await clearHereEnded();
      order.push('import');
    });
    await Promise.all([ahead, runWipe(() => Promise.resolve(void order.push('wipe')))]);
    expect(order).toEqual(['import', 'wipe']);
  });

  it('stores an edit that was saved while it ran, once it has failed', async () => {
    const { activeLayoutId: id } = await startApp();
    let saved: Promise<unknown> = Promise.resolve();
    const wipe = runWipe(() => {
      const { layout, importLayout } = useLayoutStore.getState();
      importLayout({ ...layout, name: 'Edited' }, id, 'init');
      saved = saveOpenLayout().then(expectOk);
      return Promise.reject(new Error('no database'));
    });
    await expect(wipe).rejects.toThrow('no database');
    await saved;
    expect((await loadLayoutAsync(id))?.name).toBe('Edited');
  });
});

describe('the start of the app', () => {
  it('gives two tabs that start at once the same library', async () => {
    const [one, other] = await Promise.all([initializeLayoutLibrary(), initializeLayoutLibrary()]);
    expect(other.library.activeLayoutId).toBe(one.library.activeLayoutId);
    expect(await getAllLayoutIds()).toHaveLength(1);
  });
});
