// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isStoredCopy,
  noteOpenLayoutWrite,
  noteStoredCopy,
  noteStoredCopyDeleted,
  readOpenLayout,
  useLayoutStore,
  useLibraryStore,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { isUnmadeDelete } from '@/core/storage';
import type * as Storage from '@/core/storage';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

const loadLayoutAsyncMock = vi.fn();
const saveLibraryMock = vi.fn();
const storedAtSaveMock = vi.fn((library: LayoutLibrary) => library);

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(({ forgetUnmadeDelete, isUnmadeDelete, noteUnmadeDelete }: typeof Storage) => ({
    forgetUnmadeDelete,
    isUnmadeDelete,
    noteUnmadeDelete,
  }))(await importOriginal<typeof Storage>()),
  loadLayoutAsync: (id: string) => loadLayoutAsyncMock(id),
  savePulledLayout: () => Promise.reject(new Error('a delete saves no layout')),
  loadLibraryAsync: () => Promise.resolve(null),
  saveLibraryOverStored: (
    library: LayoutLibrary,
    change: (current: LayoutLibrary) => LayoutLibrary
  ) => saveLibraryMock(change(storedAtSaveMock(library))),
  computePreview: () => ({}),
}));

import { OPEN_LAYOUT_DELETED_EVENT, layoutAdapter } from './layoutAdapter';
import type { OpenLayoutDeleted } from './layoutAdapter';

const OPEN = 'aaaaaaaaaaa1';
const OTHER = 'aaaaaaaaaaa2';
const LOST = 'aaaaaaaaaaa0';

function entry(id: string, modifiedAt: number, name: string): LayoutEntry {
  return { id: id as LayoutId, name, createdAt: modifiedAt, modifiedAt } as LayoutEntry;
}

function setLibrary(entries: LayoutEntry[]): void {
  const library: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: entries[0].id,
    settings: {},
    entries,
  };
  useLibraryStore.setState({ library });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetAllStores();
});

describe('layoutAdapter.applyRemoteDelete of the open layout', () => {
  const other = createTestLayout({ name: 'Other drawer' });

  beforeEach(() => {
    setLibrary([entry(OPEN, 1000, 'Open drawer'), entry(OTHER, 900, 'Other drawer')]);
    saveLibraryMock.mockImplementation((value: LayoutLibrary) =>
      Promise.resolve({ ok: true, value })
    );
    loadLayoutAsyncMock.mockImplementation((id: string) =>
      Promise.resolve(id === OTHER ? other : null)
    );
    useLayoutStore
      .getState()
      .importLayout(createTestLayout({ name: 'Open drawer' }), OPEN as LayoutId, 'init');
    noteStoredCopy(OPEN, useLayoutStore.getState().layout);
    window.history.replaceState(null, '', `/l/${OPEN}/open-drawer`);
  });

  it('opens the first layout that is left, from the storage that holds layouts', async () => {
    const clear = vi.spyOn(useHistoryStore.getState(), 'clear');
    await layoutAdapter.applyRemoteDelete(OPEN);

    expect(useLayoutStore.getState().activeLayoutId).toBe(OTHER);
    expect(useLayoutStore.getState().layout.name).toBe('Other drawer');
    expect(useLayoutStore.getState().lastEditSource).toBe('remote');
    expect(useLibraryStore.getState().library.activeLayoutId).toBe(OTHER);
    expect(saveLibraryMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeLayoutId: OTHER })
    );
    expect(clear).toHaveBeenCalled();
    clear.mockRestore();
  });

  it('leaves the open layout when another layout is the deleted one', async () => {
    await layoutAdapter.applyRemoteDelete(OTHER);
    expect(useLayoutStore.getState().activeLayoutId).toBe(OPEN);
    expect(useLibraryStore.getState().library.activeLayoutId).toBe(OPEN);
    expect(loadLayoutAsyncMock).not.toHaveBeenCalled();
  });

  it.each([
    ['removes an entry with the same time as the delete', 1000, [OTHER]],
    ['keeps an entry that is 1 ms later than the delete', 999, [OPEN, OTHER]],
  ])('%s', async (_name, deletedAt, left) => {
    await layoutAdapter.applyRemoteDelete(OPEN, deletedAt);

    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual(left);
    expect(useLayoutStore.getState().activeLayoutId).toBe(left[0]);
  });

  it.each([
    ['removes a save with the same time as the delete that it lands during', 2000, [OTHER], true],
    [
      'keeps a save that is 1 ms later than the delete that it lands during',
      2001,
      [OPEN, OTHER],
      false,
    ],
  ])('%s', async (_name, savedAt, left, isNoted) => {
    storedAtSaveMock.mockImplementationOnce((library) => ({
      ...library,
      entries: [entry(OPEN, savedAt, 'Open drawer, saved'), entry(OTHER, 900, 'Other drawer')],
    }));
    await layoutAdapter.applyRemoteDelete(OPEN, 2000);

    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual(left);
    expect(isUnmadeDelete(OPEN, savedAt)).toBe(isNoted);
  });

  it('opens the next layout in the tick that removes the entry, before the library save', async () => {
    const atSave: (string | null)[] = [];
    saveLibraryMock.mockImplementation((value: LayoutLibrary) => {
      atSave.push(useLayoutStore.getState().activeLayoutId);
      return Promise.resolve({ ok: true, value });
    });
    await layoutAdapter.applyRemoteDelete(OPEN);
    expect(atSave).toEqual([OTHER]);
  });

  // A pull compares the times in memory, so without this it would not try again.
  it('puts the entry back when the library cannot be saved, with the next layout open', async () => {
    saveLibraryMock.mockResolvedValue({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } });
    await expect(layoutAdapter.applyRemoteDelete(OPEN)).rejects.toThrow('saveLibrary');

    const { library } = useLibraryStore.getState();
    expect(library.entries.map((e) => e.id)).toEqual([OPEN, OTHER]);
    expect(library.activeLayoutId).toBe(OTHER);
    expect(useLayoutStore.getState().activeLayoutId).toBe(OTHER);
  });

  it('keeps a layout with an edit that is not saved, and its entry', async () => {
    noteStoredCopy(OPEN, createTestLayout({ name: 'Open drawer' }));
    await layoutAdapter.applyRemoteDelete(OPEN);

    expect(useLayoutStore.getState().activeLayoutId).toBe(OPEN);
    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual([OPEN, OTHER]);
    expect(loadLayoutAsyncMock).not.toHaveBeenCalled();
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('keeps a layout that stays after another tab deleted its stored copy', async () => {
    noteStoredCopyDeleted(OPEN as LayoutId);
    await layoutAdapter.applyRemoteDelete(OPEN);

    expect(useLayoutStore.getState().activeLayoutId).toBe(OPEN);
    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual([OPEN, OTHER]);
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('removes a layout that an undo returned to its stored copy after a failed save', async () => {
    const stored = useLayoutStore.getState().layout;
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Open drawer, edited' }) });
    noteOpenLayoutWrite(readOpenLayout());
    useLayoutStore.setState({ layout: stored });
    await layoutAdapter.applyRemoteDelete(OPEN);

    expect(useLayoutStore.getState().activeLayoutId).toBe(OTHER);
    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual([OTHER]);
  });

  it('keeps a layout that the maker edits during the load of the next one', async () => {
    loadLayoutAsyncMock.mockImplementation(() => {
      useLayoutStore.setState({ layout: createTestLayout({ name: 'Open drawer, edited' }) });
      return Promise.resolve(other);
    });
    await layoutAdapter.applyRemoteDelete(OPEN);

    expect(useLayoutStore.getState().activeLayoutId).toBe(OPEN);
    expect(useLayoutStore.getState().layout.name).toBe('Open drawer, edited');
    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual([OPEN, OTHER]);
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('keeps the open layout and its entry when no other layout loads, so edits are saved', async () => {
    loadLayoutAsyncMock.mockResolvedValue(null);
    await layoutAdapter.applyRemoteDelete(OPEN);
    expect(useLayoutStore.getState().activeLayoutId).toBe(OPEN);
    expect(useLibraryStore.getState().library.activeLayoutId).toBe(OPEN);
    expect(useLibraryStore.getState().library.entries.map((e) => e.id)).toEqual([OPEN, OTHER]);
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('opens the next layout that loads when the first one does not', async () => {
    setLibrary([
      entry(OPEN, 1000, 'Open drawer'),
      entry(LOST, 950, 'Lost drawer'),
      entry(OTHER, 900, 'Other drawer'),
    ]);
    await layoutAdapter.applyRemoteDelete(OPEN);
    expect(useLayoutStore.getState().activeLayoutId).toBe(OTHER);
    expect(useLibraryStore.getState().library.activeLayoutId).toBe(OTHER);
  });

  it('keeps the first save of the opened layout from a write of the same copy', async () => {
    await layoutAdapter.applyRemoteDelete(OPEN);
    expect(isStoredCopy(readOpenLayout())).toBe(true);
  });

  it('moves the address from the deleted layout to the open one, and tells the maker', async () => {
    const told: string[] = [];
    const hear = (event: Event): void => {
      told.push((event as CustomEvent<OpenLayoutDeleted>).detail.nowOpen);
    };
    window.addEventListener(OPEN_LAYOUT_DELETED_EVENT, hear);
    const steps = window.history.length;
    await layoutAdapter.applyRemoteDelete(OPEN);
    window.removeEventListener(OPEN_LAYOUT_DELETED_EVENT, hear);

    expect(window.location.pathname).toBe(`/l/${OTHER}/other-drawer`);
    expect(window.history.length).toBe(steps);
    expect(told).toEqual(['Other drawer']);
  });

  it('leaves an address that names no layout', async () => {
    window.history.replaceState(null, '', '/designer');
    await layoutAdapter.applyRemoteDelete(OPEN);
    expect(window.location.pathname).toBe('/designer');
  });

  it('leaves the address and tells nobody when the open layout stays', async () => {
    const hear = vi.fn();
    window.addEventListener(OPEN_LAYOUT_DELETED_EVENT, hear);
    await layoutAdapter.applyRemoteDelete(OTHER);
    window.removeEventListener(OPEN_LAYOUT_DELETED_EVENT, hear);
    expect(window.location.pathname).toBe(`/l/${OPEN}/open-drawer`);
    expect(hear).not.toHaveBeenCalled();
  });
});
