import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import {
  changeStoredLibrary,
  createLayoutEntry,
  deleteLayoutWithEntry,
  renameLayoutEntry,
  saveLibraryOverStored,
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
import {
  clearAllData,
  closeDatabase,
  loadLayout,
  openLayoutDatabase,
} from '@/core/storage/backends/indexedDB';
import { deleteLayoutToRestore, restoreLayout } from '@/core/storage/deletedLayout';
import { createDefaultLayout } from '@/core/constants';
import { expectErr, expectOk } from '@/test/testUtils';
import { layoutId as toLayoutId } from '@/core/types';
import type { Result } from '@/core/result';
import type { CloudShareInfo, Layout, LayoutLibrary } from '@/core/types';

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

describe('a rename or a delete in a tab with an older library', () => {
  let x: string;
  let y: string;
  /** What tab A read last: layouts X and Y. */
  let older: LayoutLibrary;

  beforeEach(async () => {
    await clearAllData();
    const tabs = await twoTabsOn('X');
    const second = expectOk(await createLayoutEntry(named('Y'), tabs.a.library));
    x = tabs.id;
    y = second.layoutId;
    older = second.library;
  });

  const namesIn = (library: LayoutLibrary | null) => library?.entries.map((entry) => entry.name);
  const entryOf = (library: LayoutLibrary | null, id: string) =>
    library?.entries.find((entry) => entry.id === id);
  const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

  it('renames a layout, and keeps the one that another tab made', async () => {
    expectOk(await createLayoutEntry(named('Z'), older));

    const renamed = expectOk(await renameLayoutEntry(x, 'X by A', older));

    const stored = await loadLibraryAsync();
    expect(namesIn(stored)).toEqual(['X by A', 'Y', 'Z']);
    expect(renamed).toEqual({ library: stored, renamed: true });
  });

  it('deletes a layout, and keeps the one that another tab made', async () => {
    expectOk(await createLayoutEntry(named('Z'), older));

    const deleted = expectOk(await deleteLayoutWithEntry(x, older));

    const stored = await loadLibraryAsync();
    expect(namesIn(stored)).toEqual(['Y', 'Z']);
    expect(stored).toEqual(deleted.library);
    expect(stored?.activeLayoutId).toBe(y);
    expect(deleted.newActiveId).toBe(y);
  });

  // A turn is one step of the event loop, so the write meets the new layout of
  // the other tab before, between and after its own steps.
  describe.each([0, 1, 2, 3, 4, 5, 6])('%i turns after another tab starts a layout', (turns) => {
    async function whileAnotherTabAdds(write: () => Promise<unknown>): Promise<void> {
      const adding = createLayoutEntry(named('Z'), older);
      for (let taken = 0; taken < turns; taken++) await turn();
      await write();
      expectOk(await adding);
    }

    it('a rename keeps that layout', async () => {
      await whileAnotherTabAdds(() => renameLayoutEntry(x, 'X by A', older));
      expect(namesIn(await loadLibraryAsync())).toEqual(['X by A', 'Y', 'Z']);
    });

    it('a delete keeps that layout', async () => {
      await whileAnotherTabAdds(() => deleteLayoutWithEntry(y, older));
      expect(namesIn(await loadLibraryAsync())).toContain('Z');
    });
  });

  it('keeps the names that two tabs give to two layouts', async () => {
    await Promise.all([
      renameLayoutEntry(x, 'X by A', older),
      renameLayoutEntry(y, 'Y by B', older),
    ]);

    expect(namesIn(await loadLibraryAsync())).toEqual(['X by A', 'Y by B']);
  });

  it('does not bring a deleted layout back when another tab saved it later', async () => {
    expectOk(await saveLayoutWithMetadata(x, named('X by B'), older));

    const deleted = expectOk(await deleteLayoutWithEntry(x, older));

    expect(namesIn(await loadLibraryAsync())).toEqual(['Y']);
    expect(namesIn(deleted.library)).toEqual(['Y']);
    expect(await loadLayoutAsync(x)).toBeNull();
  });

  it('leaves the entry of a later save alone, so an older copy still cannot replace it', async () => {
    const byB = expectOk(await saveLayoutWithMetadata(x, named('X by B'), older));

    const renamed = expectOk(await renameLayoutEntry(x, 'X by A', older));

    expect(entryOf(await loadLibraryAsync(), x)).toEqual(byB.entry);
    const refused = expectErr(await saveLayoutWithMetadata(x, named('X by A'), older));
    expect(refused.code).toBe('STORAGE_NEWER_COPY');
    expect(renamed.renamed).toBe(false);
    expect(entryOf(renamed.library, x)).toEqual(byB.entry);
  });

  it('keeps a folder that another tab made', async () => {
    const inB = expectOk(createFolder(older, 'Garage'));
    expectOk(await saveLibrary(inB.library));

    expectOk(await renameLayoutEntry(x, 'X by A', older));
    expectOk(await deleteLayoutWithEntry(y, older));

    const stored = await loadLibraryAsync();
    expect(stored?.folders).toEqual(inB.library.folders);
    expect(namesIn(stored)).toEqual(['X by A']);
  });
});

describe('a layout that another tab deleted, when a tab with an older library writes', () => {
  let x: string;
  let y: string;
  let z: string;
  let older: LayoutLibrary;

  beforeEach(async () => {
    await clearAllData();
    const tabs = await twoTabsOn('X');
    const second = expectOk(await createLayoutEntry(named('Y'), tabs.a.library));
    const third = expectOk(await createLayoutEntry(named('Z'), second.library));
    x = tabs.id;
    y = second.layoutId;
    z = third.layoutId;
    older = third.library;
  });

  const storedNames = async () => (await loadLibraryAsync())?.entries.map(({ name }) => name);
  const opening = (id: string): LayoutLibrary => ({ ...older, activeLayoutId: toLayoutId(id) });

  it.each<[string, () => Promise<Result<unknown, unknown>>, string[]]>([
    ['a save', () => saveLayoutWithMetadata(x, named('X'), older), ['X', 'Z']],
    ['a rename', () => renameLayoutEntry(x, 'X by A', older), ['X by A', 'Z']],
    ['a rename of that layout', () => renameLayoutEntry(y, 'Y by A', older), ['X', 'Z']],
    ['a switch', () => switchActiveLayout(null, z, older), ['X', 'Z']],
    ['a new layout', () => createLayoutEntry(named('W'), older), ['X', 'Z', 'W']],
    ['a delete', () => deleteLayoutWithEntry(z, older), ['X']],
  ])('stays gone after %s', async (_, write, left) => {
    expectOk(await deleteLayoutWithEntry(y, older));

    expectOk(await write());

    expect(await storedNames()).toEqual(left);
  });

  it('does not change which entry a save returns', async () => {
    expectOk(await deleteLayoutWithEntry(x, older));

    const saved = expectOk(await saveLayoutWithMetadata(z, named('Z by A'), opening(z)));

    expect(saved.entry).toMatchObject({ id: z, name: 'Z by A' });
  });

  it('is not the one that opens when this tab deletes its open layout', async () => {
    expectOk(await deleteLayoutWithEntry(y, older));

    const deleted = expectOk(await deleteLayoutWithEntry(x, older));

    expect(deleted.newActiveId).toBe(z);
    expect(await storedNames()).toEqual(['Z']);
    expect((await loadLibraryAsync())?.activeLayoutId).toBe(z);
  });

  it('counts as gone when this tab deletes the last one', async () => {
    const withoutY = expectOk(await deleteLayoutWithEntry(y, older)).library;
    expectOk(await deleteLayoutWithEntry(z, withoutY));

    expectErr(await deleteLayoutWithEntry(x, older));

    expect(await storedNames()).toEqual(['X']);
    expect(await loadLayoutAsync(x)).not.toBeNull();
  });

  it('does not stand in for the last one when it is open here', async () => {
    const withoutY = expectOk(await deleteLayoutWithEntry(y, older)).library;
    expectOk(await deleteLayoutWithEntry(x, withoutY));

    expectErr(await deleteLayoutWithEntry(z, older));

    expect(await storedNames()).toEqual(['Z']);
    expect(await loadLayoutAsync(z)).not.toBeNull();
  });

  it('keeps its entry while it is open here, so its edits can be saved', async () => {
    expectOk(await deleteLayoutWithEntry(y, older));

    const written = expectOk(await saveLibraryOverStored(opening(y)));
    expectOk(await saveLayoutWithMetadata(y, named('Y by A'), written));

    expect(await storedNames()).toEqual(['X', 'Y by A', 'Z']);
    expect((await loadLayoutAsync(y))?.name).toBe('Y by A');
  });

  it('keeps its entry when a switch that saves edits first opens it', async () => {
    // A delete that sync pulls takes only the entry out, so the document still opens.
    const withoutZ = older.entries.filter(({ id }) => id !== z);
    expectOk(await saveLibraryOverStored(older, (now) => ({ ...now, entries: withoutZ })));

    const edited = { id: x, layout: named('X by A') };
    const { library } = expectOk(await switchActiveLayout(edited, z, older));
    expectOk(await saveLayoutWithMetadata(z, named('Z by A'), library));

    expect(await storedNames()).toEqual(['X by A', 'Y', 'Z by A']);
  });

  it('keeps every entry when storage holds another list', async () => {
    const lost = { ...older, listId: 'new', entries: older.entries.slice(0, 1) };
    expectOk(await saveLibrary(lost));

    expectOk(await saveLibraryOverStored({ ...older, listId: 'old' }));

    expect(await storedNames()).toEqual(['X', 'Y', 'Z']);
  });
});

describe('a write of a tab that does not list a layout, after the browser lost the list', () => {
  let x: string;
  let older: LayoutLibrary;

  beforeEach(async () => {
    await clearAllData();
    const tabs = await twoTabsOn('X');
    const second = expectOk(await createLayoutEntry(named('Y'), tabs.a.library));
    x = tabs.id;
    older = second.library;
    expectOk(await createLayoutEntry(named('Z'), older));
  });

  it.each<[string, () => Promise<Result<unknown, unknown>>, string[]]>([
    ['a save', () => saveLayoutWithMetadata(x, named('X by A'), older), ['X by A', 'Y', 'Z']],
    ['a rename', () => renameLayoutEntry(x, 'X by A', older), ['X by A', 'Y', 'Z']],
    ['a new layout', () => createLayoutEntry(named('W'), older), ['X', 'Y', 'Z', 'W']],
    ['a delete', () => deleteLayoutWithEntry(x, older), ['Y', 'Z']],
  ])('lists that layout after %s', async (_, write, left) => {
    await (await openLayoutDatabase()).put('library', { version: '1.0' }, 'index');

    expectOk(await write());

    const stored = await loadLibraryAsync();
    expect(stored?.entries.map(({ name }) => name)).toEqual(left);
  });

  it('lists that layout after the undo of a delete', async () => {
    const deleted = expectOk(await deleteLayoutToRestore(x, older, () => true));
    if (!deleted) throw new Error('the layout was not deleted');
    await (await openLayoutDatabase()).delete('library', 'index');

    expectOk(await restoreLayout(deleted.copy, { ...older, entries: older.entries.slice(1) }));

    const stored = await loadLibraryAsync();
    expect(stored?.entries.map(({ name }) => name).sort()).toEqual(['X', 'Y', 'Z']);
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

  it('keeps the name of its list when it saves over a list without one', async () => {
    const { id, a } = await twoTabsOn('X');

    expectOk(await saveLayoutWithMetadata(id, a.layout, { ...a.library, listId: 'named' }));

    expect(await loadLibraryAsync()).toMatchObject({ listId: 'named' });
  });

  it('gives back the error of a change that the stored list refuses, and writes nothing', async () => {
    const { study, library } = await twoTabsWithFolder();
    const inB = expectOk(deleteFolder(library, study));
    expectOk(await saveLibrary(inB.library));
    const before = await loadLibraryAsync();

    const refused = expectErr(
      await changeStoredLibrary(library, (current) => renameFolder(current, study, 'Office'))
    );

    expect(refused.kind).toBe('LayoutError');
    expect(await loadLibraryAsync()).toEqual(before);
  });
});

describe('a share link, when a tab with an older library saves', () => {
  const link: CloudShareInfo = { id: 'share', deleteToken: 't', permission: 'view', sharedAt: 1 };

  beforeEach(async () => {
    await clearAllData();
  });

  const storeShare = (library: LayoutLibrary, id: string, cloudShare?: CloudShareInfo) =>
    saveLibraryOverStored(library, (current) => ({
      ...current,
      entries: current.entries.map((entry) => (entry.id === id ? { ...entry, cloudShare } : entry)),
    }));

  const shareOf = (library: LayoutLibrary | null, id: string) =>
    library?.entries.find((entry) => entry.id === id)?.cloudShare;

  it.each([
    ['does not bring back a link that another tab removed', link, undefined],
    ['keeps a link that another tab made', undefined, link],
  ])('%s', async (_, before, after) => {
    const { id: x, a } = await twoTabsOn('X');
    const y = expectOk(await createLayoutEntry(named('Y'), a.library));
    const older = expectOk(await storeShare(y.library, x, before));
    expectOk(await storeShare(older, x, after));

    expectOk(await saveLayoutWithMetadata(y.layoutId, named('Y by B'), older));
    expect(shareOf(await loadLibraryAsync(), x)).toEqual(after);

    const saved = expectOk(await saveLayoutWithMetadata(x, named('X by B'), older));
    expect(shareOf(await loadLibraryAsync(), x)).toEqual(after);
    expect(saved.entry.cloudShare).toEqual(after);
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
