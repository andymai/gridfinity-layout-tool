import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import {
  createLayoutEntry,
  deleteLayoutWithEntry,
  holdShare,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  renameLayoutEntry,
  restoreSnapshot,
  saveLayoutWithMetadata,
  saveLibraryOverStored,
} from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { saveOpenLayout } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { getEnglishText } from '@/i18n';
import { gridUnits, layoutId as toLayoutId } from '@/core/types';
import type { CloudShareInfo, Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';
import { expectErr, expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutFolders } from '@/shared/hooks/useLayoutFolders';
import { queueCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { useAutoSave } from '@/shared/hooks/useAutoSave';
import { saveEdits } from '@/shared/pwa/saveBeforeReload';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackSnapshot: vi.fn(),
    trackQuality: vi.fn(),
    trackSession: vi.fn(),
    recordAction: vi.fn(),
  },
}));

function named(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

async function seed(): Promise<{ open: LayoutId; other: LayoutId; read: LayoutLibrary }> {
  let library: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: toLayoutId(''),
    settings: {},
    entries: [],
    folders: [{ id: 'study', name: 'Study', parentId: null, createdAt: 1, modifiedAt: 1 }],
  };
  const ids: LayoutId[] = [];
  for (const name of ['Drawer', 'Desk']) {
    const created = expectOk(
      await createLayoutEntry(named(name), library, { activate: ids.length === 0 })
    );
    library = created.library;
    ids.push(toLayoutId(created.layoutId));
  }
  useLibraryStore.getState().initLibrary(library);
  const opened = await loadLayoutAsync(ids[0]);
  if (!opened) throw new Error('the seed is not stored');
  useLayoutStore.getState().importLayout(opened, ids[0], 'init');
  return { open: ids[0], other: ids[1], read: library };
}

type Folders = ReturnType<typeof useLayoutFolders>;

const operations: [string, (folders: Folders, ids: { open: LayoutId }) => Promise<unknown>][] = [
  ['creates a folder', (f) => f.createFolder('Garage')],
  ['renames a folder', (f) => f.renameFolder('study', 'Office')],
  ['moves a folder', (f) => f.moveFolder('study', null)],
  ['deletes a folder', (f) => f.deleteFolder('study')],
  ['moves a layout', (f, { open }) => f.moveLayout(open, 'study')],
  ['changes the kind of a folder', (f) => f.setFolderKind('study', 'unit')],
];

describe('useLayoutFolders, when another tab stored something that this tab has not read', () => {
  let open: LayoutId;
  let read: LayoutLibrary;

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    ({ open, read } = await seed());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await indexedDb.clearAllData();
  });

  const names = (library: LayoutLibrary | null | undefined) =>
    library?.entries.map(({ name }) => name);

  it.each(operations)('keeps the layout that the other tab made when it %s', async (_, run) => {
    expectOk(await createLayoutEntry(named('New'), read));
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      expect(await run(result.current, { open })).not.toBeNull();
    });

    expect(names(await loadLibraryAsync())).toContain('New');
    expect(names(useLibraryStore.getState().library)).toContain('New');
  });

  it('keeps the name that another tab gave the open layout', async () => {
    expectOk(await renameLayoutEntry(open, 'Renamed', read));
    await queueCatchUp();
    expect(useLibraryStore.getState().getEntry(open)?.name).toBe('Renamed');

    layoutCommands.addCategory({ name: 'Screws', color: '#123456' });
    expectOk(await saveOpenLayout());

    expect(names(await loadLibraryAsync())).toContain('Renamed');
  });

  it('does not bring back a layout that another tab deleted', async () => {
    const desk = read.entries.find(({ name }) => name === 'Desk');
    if (!desk) throw new Error('the seed has no second layout');
    expectOk(await deleteLayoutWithEntry(desk.id, read));
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      await result.current.createFolder('Garage');
    });

    expect(await loadLayoutAsync(desk.id)).toBeNull();
    expect(names(await loadLibraryAsync())).toEqual(['Drawer']);
    expect(names(useLibraryStore.getState().library)).toEqual(['Drawer']);
  });

  const widerThere = async (): Promise<void> => {
    const layout = await loadLayoutAsync(open);
    if (!layout) throw new Error('the open layout is not stored');
    const wider = { ...layout, drawer: { ...layout.drawer, width: gridUnits(9) } };
    expectOk(await saveLayoutWithMetadata(open, wider, read));
  };

  /** Opens a preview after the autosave read the store, and before the write of the move ends. */
  const previewDuringMove = async (isRefused: boolean): Promise<void> => {
    renderHook(() => useAutoSave());
    const { result } = renderHook(() => useLayoutFolders());
    act(() => layoutCommands.setName('Edited here'));
    const write = indexedDb.updateLibraryIndex;
    let endWrite = (): void => undefined;
    const held = new Promise<void>((resolve) => (endWrite = resolve));
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockImplementationOnce(async (change) => {
      await held;
      if (isRefused) throw new Error('Storage full');
      return write(change);
    });

    await act(async () => {
      const moving = result.current.moveLayout(open, 'study');
      await vi.waitFor(() => {
        expect(useLibraryStore.getState().getEntry(open)?.folderId).toBe('study');
      });
      const saving = saveEdits();
      await new Promise((resolve) => setTimeout(resolve, 30));
      useLayoutStore
        .getState()
        .importLayout(named('Shared'), toLayoutId('__shared_preview__'), 'init');
      endWrite();
      await Promise.all([moving, saving]);
    });
  };

  const namesAside = async (): Promise<(string | undefined)[]> => {
    const snapshots = await loadSnapshots(open);
    return Promise.all(snapshots.map(async ({ id }) => (await restoreSnapshot(id))?.name));
  };

  // A refused move leaves the time of the other save in storage, so only the same time can hide it.
  it.each([
    ['takes', false, 0],
    ['refuses', true, 1000],
  ])(
    'keeps the save of another tab when a preview opens during a move that storage %s',
    async (_, isRefused, theirs) => {
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + theirs);
      await widerThere();
      clock.mockReturnValue(now + 1000);

      await previewDuringMove(isRefused);

      expect((await loadLayoutAsync(open))?.drawer.width).toBe(9);
      expect(await namesAside()).toEqual(['Edited here']);
    }
  );

  it('stores the edit when a preview opens during a move that storage refuses', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);

    await previewDuringMove(true);

    expect((await loadLayoutAsync(open))?.name).toBe('Edited here');
    expect(await namesAside()).toEqual([]);
  });

  it.each([
    ['makes a folder', (f: Folders) => f.createFolder('Garage')],
    ['moves the open layout into a folder', (f: Folders) => f.moveLayout(open, 'study')],
  ])('refuses the next save of the open layout after it %s', async (_, run) => {
    await widerThere();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      await run(result.current);
    });
    layoutCommands.setName('Edited here');

    expect(expectErr(await saveOpenLayout()).code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(open))?.drawer.width).toBe(9);
  });

  it('gives the open layout a later time when it moves it, in the store and in storage', async () => {
    const before = useLibraryStore.getState().getEntry(open)?.modifiedAt ?? 0;
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      await result.current.moveLayout(open, 'study');
    });

    const shown = useLibraryStore.getState().getEntry(open);
    const stored = (await loadLibraryAsync())?.entries.find((entry) => entry.id === open);
    expect(shown?.modifiedAt).toBeGreaterThan(before);
    expect(stored?.modifiedAt).toBe(shown?.modifiedAt);
    expect(stored?.folderId).toBe('study');
  });

  it('loses no share link that comes while it writes a folder', async () => {
    const link: CloudShareInfo = { id: open, deleteToken: 't', permission: 'view', sharedAt: 1 };
    const update = indexedDb.updateLibraryIndex;
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
      const written = await update(next);
      useLibraryStore.getState().setCloudShare(open, link);
      holdShare(open, link, undefined);
      expectOk(await saveLibraryOverStored(useLibraryStore.getState().library));
      return written;
    });
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      await result.current.renameFolder('study', 'Office');
    });
    layoutCommands.setName('Edited here');
    expectOk(await saveOpenLayout());

    const stored = (await loadLibraryAsync())?.entries.find((entry) => entry.id === open);
    expect(stored).toMatchObject({ name: 'Edited here', cloudShare: link });
  });

  /** What the app does when the connection is lost after the commit. */
  const runNextWriteTwice = (between?: () => Promise<unknown>): void => {
    const update = indexedDb.updateLibraryIndex;
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockImplementationOnce(async (next) => {
      await update(next);
      await between?.();
      return update(next);
    });
  };

  it.each(operations)(
    'shows what it stored when the write runs again and it %s',
    async (_, run) => {
      runNextWriteTwice();
      const { result } = renderHook(() => useLayoutFolders());

      await act(async () => {
        expect(await run(result.current, { open })).not.toBeNull();
      });

      const stored = await loadLibraryAsync();
      const shown = useLibraryStore.getState().library;
      expect(useToastStore.getState().toasts).toEqual([]);
      expect(shown.folders).toEqual(stored?.folders);
      expect(shown.entries).toEqual(stored?.entries);
    }
  );

  it.each([
    ['at once', undefined],
    ['after a save of another tab', () => createLayoutEntry(named('New'), read)],
  ])('deletes a folder, with no message, when the write runs again %s', async (_, between) => {
    runNextWriteTwice(between);
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      expect(await result.current.deleteFolder('study')).not.toBeNull();
    });

    expect((await loadLibraryAsync())?.folders).toEqual([]);
    expect(result.current.folders).toEqual([]);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('deletes a folder, with no message, when another tab deleted it first', async () => {
    const stored = await loadLibraryAsync();
    if (!stored) throw new Error('the seed is not stored');
    await indexedDb.updateLibraryIndex(() => ({ ...stored, folders: [] }));
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      expect(await result.current.deleteFolder('study')).not.toBeNull();
    });

    expect(result.current.folders).toEqual([]);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it.each([
    ['moves the open layout out of a folder', (f: Folders) => f.moveLayout(open, null)],
    ['deletes the folder of the open layout', (f: Folders) => f.deleteFolder('study')],
  ])(
    'takes the next save of the open layout when the write runs again and it %s',
    async (_, run) => {
      const { result } = renderHook(() => useLayoutFolders());
      await act(async () => {
        await result.current.moveLayout(open, 'study');
      });
      runNextWriteTwice();

      await act(async () => {
        expect(await run(result.current)).not.toBeNull();
      });
      layoutCommands.setName('Edited here');

      expectOk(await saveOpenLayout());
    }
  );

  it('gives a new folder one ID, and adds it once when the write runs again', async () => {
    runNextWriteTwice();
    const { result } = renderHook(() => useLayoutFolders());

    let created: Awaited<ReturnType<Folders['createFolder']>> = null;
    await act(async () => {
      created = await result.current.createFolder('Garage');
    });

    const garage = (library: LayoutLibrary | null | undefined) =>
      library?.folders?.filter((folder) => folder.name === 'Garage');
    const stored = garage(await loadLibraryAsync());
    expect(stored).toHaveLength(1);
    expect(garage(useLibraryStore.getState().library)).toEqual(stored);
    expect(stored?.[0].id).toBe((created as { id: string } | null)?.id);
  });

  it('shows the folder before the write ends, and takes it back when the write fails', async () => {
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockRejectedValueOnce(new Error('Storage full'));
    const { result } = renderHook(() => useLayoutFolders());

    let creating: Promise<unknown> = Promise.resolve();
    act(() => {
      creating = result.current.createFolder('Garage');
    });
    expect(result.current.folders.map((folder) => folder.name)).toContain('Garage');
    await act(async () => {
      expect(await creating).toBeNull();
    });

    expect(result.current.folders.map((folder) => folder.name)).toEqual(['Study']);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      getEnglishText('layouts.folders.saveFailed'),
    ]);
  });

  it('writes nothing when the stored list refuses the change', async () => {
    const stored = await loadLibraryAsync();
    if (!stored) throw new Error('the seed is not stored');
    await indexedDb.updateLibraryIndex(() => ({ ...stored, folders: [] }));
    const { result } = renderHook(() => useLayoutFolders());

    await act(async () => {
      expect(await result.current.renameFolder('study', 'Office')).toBeNull();
    });

    expect((await loadLibraryAsync())?.folders).toEqual([]);
    expect(result.current.folders.map((folder) => folder.name)).toEqual(['Study']);
    const toasts = useToastStore.getState().toasts.map((toast) => toast.message);
    expect(toasts).toHaveLength(1);
    expect(toasts).not.toContain(getEnglishText('layouts.folders.saveFailed'));
  });
});
