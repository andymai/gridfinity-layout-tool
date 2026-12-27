import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createLayoutEntry,
  savePulledLayout,
  saveLayoutWithMetadata,
  switchActiveLayout,
} from './LayoutManager';
import {
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLayoutSync,
  loadLibraryAsync,
  saveLibrary,
} from './LayoutService';
import {
  createFolder,
  deleteFolder,
  folderById,
  liftContents,
  moveFolder,
  renameFolder,
} from './libraryFolders';
import { resetStorageBackendCache } from './backend';
import { clearAllData, closeDatabase, loadLayout } from './backends/indexedDB';
import { createDefaultLayout } from '@/core/constants';
import { expectErr, expectOk } from '@/test/testUtils';
import type { Layout, LayoutLibrary } from '@/core/types';

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutLibrary['activeLayoutId'],
  settings: {},
  entries: [],
};

function named(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

/** Each tab holds its own library and layout, as two pages do. */
async function twoTabsOn(name: string) {
  const created = expectOk(await createLayoutEntry(named(name), EMPTY, { activate: true }));
  const id = created.layoutId;
  const opened = await loadLayoutAsync(id);
  if (!opened) throw new Error('the created layout is not in storage');
  return {
    id,
    a: { library: created.library, layout: opened },
    b: { library: created.library, layout: opened },
  };
}

describe('two tabs that save one layout', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('refuses a save from a tab whose copy is older than the stored save', async () => {
    const { id, a, b } = await twoTabsOn('Drawer');

    const savedA = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited in A' }, a.library)
    );
    expect(savedA.entry.name).toBe('Edited in A');

    const refused = expectErr(
      await saveLayoutWithMetadata(id, { ...b.layout, name: 'Edited in B' }, b.library)
    );

    expect(refused.code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(id))?.name).toBe('Edited in A');
    const stored = await loadLibraryAsync();
    expect(stored?.entries.find((e) => e.id === id)?.modifiedAt).toBe(savedA.entry.modifiedAt);
  });

  it('keeps a later save of another layout when a tab with an older library saves', async () => {
    const { id: x, a } = await twoTabsOn('X');
    const y = expectOk(await createLayoutEntry(named('Y'), a.library));
    const older = y.library;
    const savedX = expectOk(
      await saveLayoutWithMetadata(x, { ...a.layout, name: 'X by B' }, older)
    );

    const savedY = expectOk(
      await saveLayoutWithMetadata(y.layoutId, { ...y.layout, name: 'Y by A' }, older)
    );

    const stamp = (library: LayoutLibrary | null) =>
      library?.entries.find((e) => e.id === x)?.modifiedAt;
    expect(stamp(await loadLibraryAsync())).toBe(savedX.entry.modifiedAt);
    expect(stamp(savedY.library)).toBe(savedX.entry.modifiedAt);
    const stale = expectErr(
      await saveLayoutWithMetadata(x, { ...a.layout, name: 'Stale X' }, older)
    );
    expect(stale.code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(x))?.name).toBe('X by B');
  });

  it('keeps what another tab saved when a tab with an older library switches', async () => {
    const { id: x, a } = await twoTabsOn('X');
    const y = expectOk(await createLayoutEntry(named('Y'), a.library));
    const older = y.library;
    const savedX = expectOk(
      await saveLayoutWithMetadata(x, { ...a.layout, name: 'X by B' }, older)
    );
    const z = expectOk(await createLayoutEntry(named('Z'), savedX.library));

    const switched = expectOk(await switchActiveLayout(null, y.layoutId, older));

    const stored = await loadLibraryAsync();
    expect(stored).toEqual(switched.library);
    expect(stored?.activeLayoutId).toBe(y.layoutId);
    expect(stored?.entries.find((e) => e.id === x)).toEqual(savedX.entry);
    expect(stored?.entries.some((e) => e.id === z.layoutId)).toBe(true);
  });

  it('keeps what another tab saved when a tab with an older library adds a layout', async () => {
    const { id: x, a } = await twoTabsOn('X');
    const savedX = expectOk(
      await saveLayoutWithMetadata(x, { ...a.layout, name: 'X by B' }, a.library)
    );
    const y = expectOk(await createLayoutEntry(named('Y'), savedX.library));

    const z = expectOk(await createLayoutEntry(named('Z'), a.library, { activate: true }));

    const stored = await loadLibraryAsync();
    expect(stored).toEqual(z.library);
    expect(stored?.activeLayoutId).toBe(z.layoutId);
    expect(stored?.entries.find((e) => e.id === x)).toEqual(savedX.entry);
    expect(stored?.entries.some((e) => e.id === y.layoutId)).toBe(true);
  });

  it('checks against the base the caller names, over the entry in its library', async () => {
    const { id, a, b } = await twoTabsOn('Drawer');
    const base = a.library.entries[0].modifiedAt;
    const savedA = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited in A' }, a.library)
    );

    const refused = expectErr(
      await saveLayoutWithMetadata(id, { ...b.layout, name: 'Old copy' }, savedA.library, {
        baseModifiedAt: base,
      })
    );

    expect(refused.code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(id))?.name).toBe('Edited in A');
  });

  it('saves from a tab that holds the stored save', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    const first = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'First' }, a.library)
    );

    const second = expectOk(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Second' }, first.library)
    );

    expect(second.entry.modifiedAt).toBeGreaterThan(first.entry.modifiedAt);
    expect((await loadLayoutAsync(id))?.name).toBe('Second');
  });
});

describe('folders, when a tab with an older library saves', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  /** Two tabs with the folder Study, and layout Y in it. Tab A has layout X open. */
  async function twoTabsWithFolder() {
    const { id, a } = await twoTabsOn('X');
    const { library: made, folder } = expectOk(createFolder(a.library, 'Study'));
    const y = expectOk(await createLayoutEntry(named('Y'), made));
    const library: LayoutLibrary = {
      ...y.library,
      folders: made.folders,
      entries: y.library.entries.map((entry) =>
        entry.id === y.layoutId ? { ...entry, folderId: folder.id } : entry
      ),
    };
    expectOk(await saveLibrary(library));
    return { x: id, y: y.layoutId, study: folder.id, layout: a.layout, library };
  }

  it('keeps a folder that another tab made', async () => {
    const { x, layout, library } = await twoTabsWithFolder();
    const inB = expectOk(createFolder(library, 'Garage'));
    expectOk(await saveLibrary(inB.library));

    const saved = expectOk(await saveLayoutWithMetadata(x, layout, library));

    expect((await loadLibraryAsync())?.folders).toEqual(inB.library.folders);
    expect(saved.library.folders).toEqual(inB.library.folders);
  });

  it('keeps the name that another tab gave a folder', async () => {
    const { x, study, layout, library } = await twoTabsWithFolder();
    expectOk(await saveLibrary(expectOk(renameFolder(library, study, 'Office'))));

    const saved = expectOk(await saveLayoutWithMetadata(x, layout, library));

    const stored = await loadLibraryAsync();
    expect(stored?.folders?.map((folder) => folder.name)).toEqual(['Office']);
    expect(saved.library.folders).toEqual(stored?.folders);
  });

  it('does not bring back a folder that another tab deleted', async () => {
    const { x, y, study, layout, library } = await twoTabsWithFolder();
    expectOk(await saveLibrary(expectOk(deleteFolder(library, study)).library));

    const saved = expectOk(await saveLayoutWithMetadata(x, layout, library));

    const stored = await loadLibraryAsync();
    expect(stored?.folders).toEqual([]);
    expect(stored?.entries.find((entry) => entry.id === y)?.folderId).toBeNull();
    expect(saved.library.folders).toEqual([]);
  });

  /** Tab B pulled the delete of Study, which sat in House. The lift gives layout Y no new time. */
  async function studyDeletedElsewhere() {
    const tabs = await twoTabsWithFolder();
    const { library: made, folder: house } = expectOk(createFolder(tabs.library, 'House'));
    const library = expectOk(moveFolder(made, tabs.study, house.id));
    expectOk(await saveLibrary(library));
    const study = folderById(library, tabs.study);
    if (!study) throw new Error('Study is not in the library');
    const lifted = liftContents(library, study, null).library;
    expectOk(await saveLibrary({ ...lifted, folders: [house] }));
    return { ...tabs, library, house: house.id };
  }

  const placeOf = (library: LayoutLibrary | null, id: string) =>
    library?.entries.find((entry) => entry.id === id)?.folderId;

  it('leaves a layout in the parent of a folder that sync removed in another tab', async () => {
    const { x, y, house, layout, library } = await studyDeletedElsewhere();

    const saved = expectOk(await saveLayoutWithMetadata(x, layout, library));

    expect(placeOf(await loadLibraryAsync(), y)).toBe(house);
    expect(placeOf(saved.library, y)).toBe(house);
  });

  // A tab that made or switched a layout holds the stored folders beside its older open entry.
  it.each([
    ['still has', (library: LayoutLibrary) => library],
    ['no longer has', (library: LayoutLibrary) => ({ ...library, folders: [] })],
  ])('saves a layout into the parent of a removed folder that this tab %s', async (_, held) => {
    const { y, house, library } = await studyDeletedElsewhere();

    const saved = expectOk(await saveLayoutWithMetadata(y, named('Y, edited'), held(library)));

    const stored = await loadLibraryAsync();
    expect(stored?.entries.find((entry) => entry.id === y)).toEqual(saved.entry);
    expect(saved.entry).toMatchObject({ name: 'Y, edited', folderId: house });
    expect(placeOf(saved.library, y)).toBe(house);
  });

  it('writes the folders it was given when storage holds no library yet', async () => {
    const { library } = expectOk(createFolder(EMPTY, 'Study'));

    const created = expectOk(await createLayoutEntry(named('X'), library, { activate: true }));

    expect((await loadLibraryAsync())?.folders).toEqual(library.folders);
    expect(created.library.folders).toEqual(library.folders);
  });

  it('adds no folder list to a library that never had one', async () => {
    const { id, a } = await twoTabsOn('X');

    expectOk(await saveLayoutWithMetadata(id, a.layout, a.library));

    expect(await loadLibraryAsync()).not.toHaveProperty('folders');
  });
});

describe('a save by a page whose database did not open', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearAllData();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The page starts again, and its next `times` opens of the database fail. */
  function restartWithFailedOpens(times: number): void {
    closeDatabase();
    resetStorageBackendCache();
    const open = vi.spyOn(indexedDB, 'open');
    for (let i = 0; i < times; i++) {
      open.mockImplementationOnce(() => {
        throw new Error('Internal error opening backing store');
      });
    }
  }

  it('is what the next read returns when the database opens again', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    restartWithFailedOpens(1);

    expectOk(await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited' }, a.library));

    expect((await loadLayoutAsync(id))?.name).toBe('Edited');
    expect((await loadLayout(getLayoutStorageKey(id)))?.name).toBe('Edited');
  });

  it('needs no room in localStorage when the database opens again', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    restartWithFailedOpens(1);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('No room', 'QuotaExceededError');
    });
    expect(() => localStorage.setItem('key', 'value')).toThrow('No room');

    expectOk(await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited' }, a.library));

    expect((await loadLayoutAsync(id))?.name).toBe('Edited');
  });

  it('does not replace a newer save of another tab when the database opens again', async () => {
    const { id, a, b } = await twoTabsOn('Drawer');
    expectOk(await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited in A' }, a.library));
    restartWithFailedOpens(1);

    const refused = expectErr(
      await saveLayoutWithMetadata(id, { ...b.layout, name: 'Edited in B' }, b.library)
    );

    expect(refused.code).toBe('STORAGE_NEWER_COPY');
    expect((await loadLayoutAsync(id))?.name).toBe('Edited in A');
    expect(loadLayoutSync(id)).toBeNull();
  });

  it('keeps a copy in localStorage and reports the failure when it stays closed', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    restartWithFailedOpens(2);

    const failed = expectErr(
      await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited' }, a.library)
    );

    expect(failed.code).toBe('STORAGE_UNAVAILABLE');
    expect(loadLayoutSync(id)?.name).toBe('Edited');
  });

  it('keeps that copy when a pull cannot write either', async () => {
    const { id, a } = await twoTabsOn('Drawer');
    restartWithFailedOpens(4);
    expectErr(await saveLayoutWithMetadata(id, { ...a.layout, name: 'Edited' }, a.library));

    const failed = expectErr(await savePulledLayout(id, named('Remote'), a.library, Date.now()));

    expect(failed.code).toBe('STORAGE_UNAVAILABLE');
    expect(loadLayoutSync(id)?.name).toBe('Edited');
  });
});
