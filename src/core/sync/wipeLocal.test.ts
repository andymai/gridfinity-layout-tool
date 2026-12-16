// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '@/core/cqrs/events';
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
import { _resetAppDataCleared, isAppDataCleared } from '@/core/storage/dataCleared';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { folderAdapter } from './adapters/folderAdapter';
import { layoutAdapter } from './adapters/layoutAdapter';
import type { AdapterChange, SyncAdapter, SyncAdapters } from './adapters/types';
import { wipeLocal } from './wipeLocal';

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
  it('leaves no layout, no history and no label data on the device', async () => {
    const { activeLayoutId: id } = await startApp();
    await createSnapshot(id, useLayoutStore.getState().layout, 'before');
    await saveMlData('label-sizes', { screws: ['1x1'] });

    await wipeLocal(adapters);

    expect(await getAllLayoutIds()).toEqual([]);
    expect(await loadLayoutAsync(id)).toBeNull();
    expect(await loadSnapshots(id)).toEqual([]);
    expect(await loadMlData('label-sizes')).toBeNull();
    expect(useLibraryStore.getState().library.entries).toEqual([]);
  });

  it('removes the copies that an older version kept in localStorage', async () => {
    await startApp();
    saveLayoutSync('old-copy', createTestLayout({ name: 'Old copy' }));
    localStorage.setItem('gridfinity-layout-v1', JSON.stringify(createTestLayout()));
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

  it('empties the edit log even when it fails halfway', async () => {
    const id = (await startApp()).activeLayoutId;
    await eventStore.append([
      {
        type: 'layer.reordered',
        payload: { layerId: 'layer_1', fromIndex: 0, toIndex: 1 },
        meta: {
          id: 'evt_1',
          correlationId: 'cor_1',
          commandId: 'cmd_1',
          timestamp: 1,
          version: 1,
          aggregateId: id,
        },
      } as unknown as DomainEvent,
    ]);
    const designs: SyncAdapter = {
      ...NOTHING,
      list: () => Promise.reject(new Error('no database')),
    };
    await expect(wipeLocal({ ...adapters, designs } as unknown as SyncAdapters)).rejects.toThrow(
      'no database'
    );
    expect(await eventStore.count()).toBe(0);
  });

  it('does not stop the saves of its own tab, which can still fail to sign out', async () => {
    await startApp();
    await wipeLocal(adapters);
    expect(isAppDataCleared()).toBe(false);
  });
});

describe('the start of the app', () => {
  it('gives two tabs that start at once the same library', async () => {
    const [one, other] = await Promise.all([initializeLayoutLibrary(), initializeLayoutLibrary()]);
    expect(other.library.activeLayoutId).toBe(one.library.activeLayoutId);
    expect(await getAllLayoutIds()).toHaveLength(1);
  });
});
