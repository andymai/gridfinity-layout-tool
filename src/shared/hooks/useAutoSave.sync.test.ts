import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoSave } from './useAutoSave';
import { useCrossTabSync } from './useCrossTabSync';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import {
  createLayoutEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { createDefaultLayout } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { LAYOUT_SCHEMA_VERSION } from '@/core/sync/payloadKey';
import type { SaveStatus } from '@/shared/types/saveStatus';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: { recordAction: vi.fn(), trackSnapshot: vi.fn() },
}));

function namedLayout(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

async function openSeeded(name: string): Promise<LayoutId> {
  const empty: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: toLayoutId(''),
    settings: {},
    entries: [],
  };
  const created = expectOk(await createLayoutEntry(namedLayout(name), empty, { activate: true }));
  const id = toLayoutId(created.layoutId);
  useLibraryStore.getState().initLibrary(created.library);
  useLayoutStore.getState().importLayout(namedLayout(name), id, 'init');
  return id;
}

async function settle(status: () => SaveStatus): Promise<void> {
  for (let round = 0; round < 20 || status() === 'saving'; round++) {
    if (round > 100) throw new Error('autosave did not finish');
    await act(async () => {
      vi.advanceTimersByTime(1000);
      await loadLibraryAsync();
    });
  }
}

describe('useAutoSave on a layout that opens', () => {
  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestIdleCallback', 'cancelIdleCallback'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps its modifiedAt and sends nothing until somebody edits it', async () => {
    await openSeeded('A');
    const created = expectOk(
      await createLayoutEntry(namedLayout('B'), useLibraryStore.getState().library)
    );
    useLibraryStore.getState().setLibrary(created.library);
    const id = toLayoutId(created.layoutId);
    const autosave = renderHook(() => {
      useCrossTabSync();
      return useAutoSave();
    });
    await settle(() => autosave.result.current);
    const changes: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((change) => changes.push(change));

    const stored = await loadLayoutAsync(id);
    if (!stored) throw new Error('expected a stored layout');
    act(() => {
      useLayoutStore.getState().importLayout(stored, id, 'init');
    });
    await settle(() => autosave.result.current);
    const savedAt = async (): Promise<number | undefined> =>
      (await loadLibraryAsync())?.entries.find((entry) => entry.id === id)?.modifiedAt;
    expect(await savedAt()).toBe(created.entry.modifiedAt);
    expect(changes).toEqual([]);

    act(() => {
      layoutCommands.setName('B edited');
    });
    await settle(() => autosave.result.current);
    unsubscribe();
    expect((await loadLayoutAsync(id))?.name).toBe('B edited');
    expect(changes).toEqual([{ kind: 'put', id, modifiedAt: await savedAt() }]);
  });
});

describe('useAutoSave after sync pulls the open layout', () => {
  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestIdleCallback', 'cancelIdleCallback'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['without baseplate params', (layout: Layout): Layout => layout],
    [
      'with baseplate params, which the store copies on import',
      (layout: Layout): Layout => ({ ...layout, baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
    ],
  ])(
    'keeps the pulled modifiedAt and sends nothing back (%s)',
    async (_label, shape: (layout: Layout) => Layout) => {
      const id = await openSeeded('A');
      const autosave = renderHook(() => useAutoSave());
      await settle(() => autosave.result.current);
      const changes: AdapterChange[] = [];
      const unsubscribe = layoutAdapter.subscribe((change) => changes.push(change));

      // A stamp ahead of this device's clock, as from a device whose clock runs fast.
      const pulledAt = Date.now() + 5 * 60 * 60 * 1000;
      await act(async () => {
        await layoutAdapter.applyRemote({
          id,
          payload: shape(namedLayout('A remote')),
          modifiedAt: pulledAt,
          schemaVersion: LAYOUT_SCHEMA_VERSION,
        });
      });
      await settle(() => autosave.result.current);
      unsubscribe();

      expect(useLayoutStore.getState().layout.name).toBe('A remote');
      const entry = (await loadLibraryAsync())?.entries.find((e) => e.id === id);
      expect(entry?.modifiedAt).toBe(pulledAt);
      expect(changes).toEqual([]);
    }
  );

  it('stamps an edit after a pulled copy that is ahead of this clock', async () => {
    const id = await openSeeded('A');
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    const pulledAt = Date.now() + 5 * 60 * 60 * 1000;
    await act(async () => {
      await layoutAdapter.applyRemote({
        id,
        payload: namedLayout('A remote'),
        modifiedAt: pulledAt,
        schemaVersion: LAYOUT_SCHEMA_VERSION,
      });
    });
    await settle(() => autosave.result.current);
    const changes: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((change) => changes.push(change));

    act(() => {
      layoutCommands.setName('A edited');
    });
    await settle(() => autosave.result.current);
    unsubscribe();

    expect(changes).toEqual([{ kind: 'put', id, modifiedAt: pulledAt + 1 }]);
  });

  it('saves and sends an edit made after the pull', async () => {
    const id = await openSeeded('A');
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    const pulledAt = Date.now() - 60_000;
    await act(async () => {
      await layoutAdapter.applyRemote({
        id,
        payload: namedLayout('A remote'),
        modifiedAt: pulledAt,
        schemaVersion: LAYOUT_SCHEMA_VERSION,
      });
    });
    await settle(() => autosave.result.current);
    const changes: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((change) => changes.push(change));

    act(() => {
      layoutCommands.setName('A edited');
    });
    await settle(() => autosave.result.current);
    unsubscribe();

    const entry = (await loadLibraryAsync())?.entries.find((e) => e.id === id);
    expect(entry?.name).toBe('A edited');
    expect(entry?.modifiedAt).toBeGreaterThan(pulledAt);
    expect(changes).toEqual([{ kind: 'put', id, modifiedAt: entry?.modifiedAt }]);
  });
});

describe('useAutoSave after another tab saved a layout that is not open here', () => {
  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestIdleCallback', 'cancelIdleCallback'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends its own layout only, and takes the other entries as stored', async () => {
    const id = await openSeeded('A');
    const other = expectOk(
      await createLayoutEntry(namedLayout('B'), useLibraryStore.getState().library)
    );
    useLibraryStore.getState().setLibrary(other.library);
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    const changes: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((change) => changes.push(change));

    // This tab has not read what the other tab wrote when its own save starts.
    const theirs = expectOk(
      await saveLayoutWithMetadata(other.layoutId, namedLayout('B, theirs'), other.library)
    );
    const added = expectOk(await createLayoutEntry(namedLayout('C, theirs'), theirs.library));
    act(() => {
      layoutCommands.setName('A edited');
    });
    await settle(() => autosave.result.current);
    unsubscribe();

    const { entries } = useLibraryStore.getState().library;
    expect(entries.map(({ name }) => name)).toEqual(['A edited', 'B, theirs', 'C, theirs']);
    expect(entries[1].modifiedAt).toBe(theirs.entry.modifiedAt);
    expect(entries[2].id).toBe(added.layoutId);
    expect(changes).toEqual([{ kind: 'put', id, modifiedAt: entries[0].modifiedAt }]);
  });
});
