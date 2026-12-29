import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoSave } from './useAutoSave';
import { useCrossTabSync } from './useCrossTabSync';
import {
  catchUpOpenLayout,
  queueCatchUp,
  resolveLayoutConflict,
} from '@/shared/hooks/openLayoutCatchUp';
import {
  noteStoredCopy,
  queueLibraryWrite,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import {
  clearStoredLayouts,
  createLayoutEntry,
  createSnapshot,
  deleteLayoutWithEntry,
  initializeLayoutLibrary,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  restoreSnapshot,
  saveLayoutWithMetadata,
} from '@/core/storage';
import {
  clearAllData,
  getAllLayoutIds,
  openLayoutDatabase,
} from '@/core/storage/backends/indexedDB';
import {
  _resetAppDataCleared,
  followClearsInOtherTabs,
  isAppDataCleared,
} from '@/core/storage/dataCleared';
import { createDefaultLayout } from '@/core/constants';
import type { SaveStatus } from '@/shared/types/saveStatus';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { gridUnits, layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: { recordAction: vi.fn(), trackSnapshot: vi.fn() },
}));

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: toLayoutId(''),
  settings: {},
  entries: [],
};

async function openSeeded(name: string): Promise<LayoutId> {
  const layout = createDefaultLayout();
  layout.name = name;
  const created = expectOk(await createLayoutEntry(layout, EMPTY, { activate: true }));
  const id = toLayoutId(created.layoutId);
  const stored = await loadLayoutAsync(id);
  if (!stored) throw new Error('the created layout is not in storage');
  useLibraryStore.getState().initLibrary(created.library);
  useLayoutStore.getState().importLayout(stored, id, 'init');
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

/** Another tab saves the layout from what storage holds now. */
async function otherTabSaves(id: LayoutId, edit: (layout: Layout) => Layout): Promise<void> {
  const library = await loadLibraryAsync();
  const layout = await loadLayoutAsync(id);
  if (!library || !layout) throw new Error('nothing in storage');
  expectOk(await saveLayoutWithMetadata(id, edit(layout), library));
}

describe('useAutoSave beside another tab on the same layout', () => {
  beforeEach(async () => {
    resetAllStores();
    _resetAppDataCleared();
    await clearAllData();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestIdleCallback', 'cancelIdleCallback'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the other save in a tab with no unsaved edits, and does not write it back', async () => {
    const id = await openSeeded('Drawer');
    const autosave = renderHook(() => useAutoSave());
    renderHook(() => useCrossTabSync());
    await settle(() => autosave.result.current);

    await otherTabSaves(id, (layout) => ({ ...layout, name: 'Theirs' }));
    const theirStamp = (await loadLibraryAsync())?.entries.find((e) => e.id === id)?.modifiedAt;
    await vi.waitFor(async () => {
      await act(async () => {
        await loadLibraryAsync();
      });
      expect(useLayoutStore.getState().layout.name).toBe('Theirs');
    });
    await settle(() => autosave.result.current);

    const stored = await loadLibraryAsync();
    expect(stored?.entries.find((e) => e.id === id)?.modifiedAt).toBe(theirStamp);
    expect(useLayoutConflictStore.getState().layoutId).toBeNull();
    expect(useHistoryStore.getState().past).toEqual([]);
  });

  it('holds unsaved edits back from the other save, and writes them once the user keeps them', async () => {
    const id = await openSeeded('Drawer');
    const autosave = renderHook(() => useAutoSave());
    renderHook(() => useCrossTabSync());
    await settle(() => autosave.result.current);

    act(() => {
      layoutCommands.setName('Mine');
    });
    await otherTabSaves(id, (layout) => ({ ...layout, name: 'Theirs' }));
    await settle(() => autosave.result.current);

    expect(autosave.result.current).toBe('error');
    expect(useLayoutConflictStore.getState().layoutId).toBe(id);
    expect(useLayoutStore.getState().layout.name).toBe('Mine');
    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    // The dialog explains the conflict; a failed-save toast would say something else.
    expect(useToastStore.getState().toasts).toEqual([]);

    await act(async () => {
      expectOk(await resolveLayoutConflict('mine', 'Kept aside'));
    });
    // The choice starts the save at once, without a retry timer.
    await vi.waitFor(async () => {
      await act(async () => {
        await loadLibraryAsync();
      });
      expect((await loadLayoutAsync(id))?.name).toBe('Mine');
    });
    await settle(() => autosave.result.current);
    expect(autosave.result.current).not.toBe('error');
  });
  it.each([
    ['gone', undefined, true],
    ['damaged', { version: '1.0' }, true],
    ['damaged, and no other tab starts', { version: '1.0' }, false],
  ])('saves an edit after the stored list is %s', async (_, damaged, otherTabStarts) => {
    localStorage.clear();
    const id = await openSeeded('L2');
    const autosave = renderHook(() => useAutoSave());
    renderHook(() => useCrossTabSync());
    noteStoredCopy(id, useLayoutStore.getState().layout);
    await settle(() => autosave.result.current);

    const db = await openLayoutDatabase();
    if (damaged) await db.put('library', damaged, 'index');
    else await db.delete('library', 'index');
    if (otherTabStarts) {
      expectOk(await initializeLayoutLibrary());
      await act(async () => {
        await queueCatchUp();
      });
    }
    act(() => {
      layoutCommands.setName('L2 edited');
    });
    await settle(() => autosave.result.current);

    expect((await loadLayoutAsync(id))?.name).toBe('L2 edited');
    const stored = await loadLibraryAsync();
    expect(stored?.entries.map((entry) => entry.name)).toEqual(['L2 edited']);
  });

  it.each([
    ['after this tab hears of the delete', false, 'open-layout-deleted', ['Desk']],
    ['and not saved before the delete', true, 'open-layout-kept', ['Desk', 'Drawer']],
  ])('keeps an edit of a layout that another tab deleted, made %s', async (...testCase) => {
    const [, editsFirst, toastKey, listed] = testCase;
    const edit = (): void => {
      act(() => {
        layoutCommands.setName('Drawer edited');
      });
    };
    const id = await openSeeded('Drawer');
    noteStoredCopy(id, useLayoutStore.getState().layout);
    const seeded = await loadLibraryAsync();
    if (!seeded) throw new Error('nothing in storage');
    const desk = createTestLayout({ name: 'Desk' });
    const { library } = expectOk(await createLayoutEntry(desk, seeded, { activate: false }));
    useLibraryStore.getState().initLibrary(library);
    const autosave = renderHook(() => useAutoSave());
    const tabSync = renderHook(() => useCrossTabSync());
    await settle(() => autosave.result.current);

    if (editsFirst) edit();
    expectOk(await deleteLayoutWithEntry(id, library));
    await vi.waitFor(
      async () => {
        await act(async () => {
          await loadLibraryAsync();
        });
        expect(useToastStore.getState().toasts.map(({ key }) => key)).toEqual([toastKey]);
      },
      { interval: 1 }
    );
    const { entries } = useLibraryStore.getState().library;
    expect(entries.map(({ name }) => name).sort()).toEqual(listed);
    expect((await loadLibraryAsync())?.entries.map(({ name }) => name)).toEqual(['Desk']);
    expect(await loadLayoutAsync(id)).toBeNull();
    if (!editsFirst) edit();
    await settle(() => autosave.result.current);
    autosave.unmount();
    tabSync.unmount();

    const reloaded = expectOk(await initializeLayoutLibrary());
    expect(reloaded.library.entries.map(({ name }) => name).sort()).toEqual([
      'Desk',
      'Drawer edited',
    ]);
    expect((await loadLayoutAsync(id))?.name).toBe('Drawer edited');
  });

  it('writes nothing back after another tab wiped the device', async () => {
    const id = await openSeeded('Drawer');
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    vi.stubGlobal('location', { replace: vi.fn() });
    const stopFollowing = followClearsInOtherTabs();

    await clearStoredLayouts();
    localStorage.setItem('gridfinity-data-cleared', 'other-tab');
    act(() => {
      layoutCommands.setName('Edited after the wipe');
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    void createSnapshot(id, useLayoutStore.getState().layout);
    await vi.waitFor(() => expect(isAppDataCleared()).toBe(true));
    stopFollowing();
    _resetAppDataCleared();

    expect(await getAllLayoutIds()).toEqual([]);
    expect(await loadSnapshots(id)).toEqual([]);
    expect(await loadLibraryAsync()).toBeNull();
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('keeps a closed copy aside when a catch-up moved the library past it before the save', async () => {
    const id = await openSeeded('Drawer');
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    void queueLibraryWrite(() => held);

    // The save reads this copy, then waits behind the held queue turn.
    act(() => {
      layoutCommands.setName('Mine');
    });
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    const next = expectOk(
      await createLayoutEntry(createDefaultLayout(), useLibraryStore.getState().library)
    );
    useLibraryStore.getState().setLibrary(next.library);
    act(() => {
      useLayoutStore.getState().importLayout(next.layout, toLayoutId(next.layoutId), 'init');
    });
    await otherTabSaves(id, (layout) => ({ ...layout, name: 'Theirs' }));
    await catchUpOpenLayout(await loadLibraryAsync());
    release();
    await settle(() => autosave.result.current);

    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    const snapshots = await loadSnapshots(id);
    expect(snapshots.map((snapshot) => snapshot.label)).toEqual([
      'Not kept (changed in two windows)',
    ]);
    expect((await restoreSnapshot(snapshots[0].id))?.name).toBe('Mine');
  });
  it('drops a clean read from before a reload, when its layout closes before the save', async () => {
    const id = await openSeeded('Drawer');
    noteStoredCopy(id, useLayoutStore.getState().layout);
    await otherTabSaves(id, (layout) => ({ ...layout, name: 'Theirs' }));
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    void queueLibraryWrite(() => held);

    // The first save of a mounted autosave reads the clean, older copy.
    const autosave = renderHook(() => useAutoSave());
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(await catchUpOpenLayout(await loadLibraryAsync())).toBe('reloaded');
    const next = expectOk(
      await createLayoutEntry(createDefaultLayout(), useLibraryStore.getState().library)
    );
    useLibraryStore.getState().setLibrary(next.library);
    act(() => {
      useLayoutStore.getState().importLayout(next.layout, toLayoutId(next.layoutId), 'init');
    });
    release();
    await settle(() => autosave.result.current);

    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    expect(await loadSnapshots(id)).toEqual([]);
  });
  it('keeps the open layout on its own base when a closed copy saves a library with a later entry for it', async () => {
    const id = await openSeeded('Drawer');
    const autosave = renderHook(() => useAutoSave());
    await settle(() => autosave.result.current);
    const next = expectOk(
      await createLayoutEntry(createDefaultLayout(), useLibraryStore.getState().library)
    );
    const closedId = toLayoutId(next.layoutId);
    useLibraryStore.getState().setLibrary(next.library);
    act(() => {
      useLayoutStore.getState().importLayout(next.layout, closedId, 'init');
    });
    await settle(() => autosave.result.current);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    void queueLibraryWrite(() => held);

    // An edit of the second layout waits in the queue, the first layout opens
    // again, and another tab saves the first layout.
    act(() => {
      layoutCommands.setName('Second, edited');
    });
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    const first = await loadLayoutAsync(id);
    if (!first) throw new Error('the first layout is not in storage');
    act(() => {
      useLayoutStore.getState().importLayout(first, id, 'init');
      noteStoredCopy(id, useLayoutStore.getState().layout);
    });
    // The new name alone would come into this tab, so the drawer changes too.
    await otherTabSaves(id, ({ drawer, ...layout }) => ({
      ...layout,
      name: 'Theirs',
      drawer: { ...drawer, width: gridUnits(drawer.width + 2) },
    }));
    release();
    await settle(() => autosave.result.current);
    expect((await loadLayoutAsync(closedId))?.name).toBe('Second, edited');
    expect(useLayoutConflictStore.getState().layoutId).toBeNull();

    // This tab edits the first layout, which still holds the older copy.
    act(() => {
      layoutCommands.setName('Mine');
    });
    await settle(() => autosave.result.current);

    const stored = await loadLayoutAsync(id);
    expect(stored?.name).toBe('Theirs');
    expect(stored?.drawer.width).toBe(first.drawer.width + 2);
    expect(useLayoutConflictStore.getState().layoutId).toBe(id);
  });
});
