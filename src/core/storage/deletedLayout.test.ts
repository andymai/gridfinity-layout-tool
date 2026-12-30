// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CONSTRAINTS, createDefaultLayout } from '@/core/constants';
import { layoutId } from '@/core/types';
import type { LayoutLibrary } from '@/core/types';
import { stampAfter } from '@/shared/utils/editStamp';
import { expectErr, expectOk } from '@/test/testUtils';
import { clearAllData, deleteLayout, deleteSnapshot } from './backends/indexedDB';
import { deleteLayoutToRestore, restoreLayout } from './deletedLayout';
import { createLayoutEntry, deleteLayoutWithEntry, saveLayoutWithMetadata } from './LayoutManager';
import {
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutAsync,
  saveLayoutSync,
  saveLibrary,
} from './LayoutService';
import { createSnapshot, loadSnapshots } from './SnapshotService';

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutLibrary['activeLayoutId'],
  settings: {},
  entries: [],
};

async function saved() {
  const desk = { ...createDefaultLayout(), name: 'Desk' };
  const garage = { ...createDefaultLayout(), name: 'Garage' };
  const first = expectOk(await createLayoutEntry(desk, EMPTY, { activate: true }));
  const second = expectOk(await createLayoutEntry(garage, first.library));
  const id = second.layoutId;
  await createSnapshot(id, garage, 'Before the move');
  return { id, garage, library: second.library };
}

async function deleted() {
  const { id, garage, library: before } = await saved();
  const gone = expectOk(await deleteLayoutToRestore(id, before, () => true));
  if (gone === null) throw new Error('kept');
  expect(await loadSnapshots(id)).toEqual([]);
  return { id, garage, ...gone, deletedAt: stampAfter(gone.copy.entry.modifiedAt) };
}

const STORED_TIME = 5;

async function inTabWithOldList(library: LayoutLibrary) {
  const [desk] = library.entries;
  const unstored = { ...desk, id: layoutId('only-in-tab'), name: 'Only in the tab' };
  const stored = library.entries.map((entry) => ({ ...entry, modifiedAt: STORED_TIME }));
  expectOk(await saveLibrary({ ...library, listId: 'new', entries: stored }));
  return {
    tab: { ...library, listId: 'old', entries: [...library.entries, unstored] },
    kept: [{ ...desk, modifiedAt: STORED_TIME }, unstored],
  };
}

describe('restoreLayout', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('brings back the layout, its place in the library and its history, newer than its delete', async () => {
    const { id, copy, library, deletedAt } = await deleted();
    expect(await loadLayoutAsync(id)).toBeNull();
    const back = expectOk(await restoreLayout(copy, library));
    const entry = back.entries.find((one) => one.id === id);
    expect(entry).toMatchObject({ name: 'Garage', createdAt: copy.entry.createdAt });
    expect(entry?.modifiedAt).toBeGreaterThan(deletedAt);
    expect(back.activeLayoutId).toBe(library.activeLayoutId);
    expect((await loadLayoutAsync(id))?.name).toBe('Garage');
    expect((await loadLibraryAsync())?.entries.map((one) => one.id)).toContain(id);
    expect((await loadSnapshots(id)).map(({ label }) => label)).toEqual(['Before the move']);
  });

  it('stops at the library limit, and leaves a layout that is back already', async () => {
    const { copy, library } = await deleted();
    const full = {
      ...library,
      entries: Array.from({ length: CONSTRAINTS.LAYOUTS_MAX }, () => library.entries[0]),
    };
    expectOk(await saveLibrary(full));
    expect(expectErr(await restoreLayout(copy, full)).code).toBe('LAYOUT_LIBRARY_LIMIT');
    expectOk(await saveLibrary(library));
    const back = expectOk(await restoreLayout(copy, library));
    expect(expectOk(await restoreLayout(copy, back))).toEqual(back);
  });

  it('goes over an old copy that sync pulled before the server got the delete', async () => {
    const { id, garage, copy, library } = await deleted();
    const { modifiedAt } = copy.entry;
    const pulled = { ...library, entries: [...library.entries, copy.entry] };
    expectOk(await saveLayoutAsync(id, garage));
    expectOk(await saveLibrary(pulled));
    const back = expectOk(await restoreLayout(copy, pulled));
    expect(back.entries.filter((one) => one.id === id)).toHaveLength(1);
    expect(back.entries.find((one) => one.id === id)?.modifiedAt).toBeGreaterThan(modifiedAt);
    expect(await loadSnapshots(id)).toHaveLength(1);
  });

  it('stamps past the time of a copy that a device with a fast clock saved', async () => {
    const { copy, library } = await deleted();
    const ahead = Date.now() + 3_600_000;
    const fast = { ...copy, entry: { ...copy.entry, modifiedAt: ahead } };
    const back = expectOk(await restoreLayout(fast, library));
    expect(back.entries.find(({ id }) => id === copy.entry.id)?.modifiedAt).toBeGreaterThan(
      ahead + 1
    );
  });

  it('stamps past the delete when the clock went back since', async () => {
    const { id, copy, library } = await deleted();
    const deletedAt = Date.now() + 10_000;
    const back = expectOk(await restoreLayout(copy, library, deletedAt));
    expect(back.entries.find((one) => one.id === id)?.modifiedAt).toBe(deletedAt + 1);
  });

  it('keeps the work of another tab that put the layout back, while this tab does not list it', async () => {
    const { id, garage, copy, library } = await deleted();
    const theirs = expectOk(await restoreLayout(copy, library));
    expectOk(await saveLayoutWithMetadata(id, { ...garage, name: 'Theirs' }, theirs));
    const back = expectOk(await restoreLayout(copy, library));
    expect(back.entries.find((one) => one.id === id)?.name).toBe('Theirs');
    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    const [snapshot] = await loadSnapshots(id);
    await deleteSnapshot(snapshot.id);
    expectOk(await restoreLayout(copy, library));
    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    expect(await loadSnapshots(id)).toHaveLength(1);
  });

  it('keeps the stored times of the other layouts in a tab with an old list', async () => {
    const { id, copy, library } = await deleted();
    const { tab, kept } = await inTabWithOldList(library);

    const back = expectOk(await restoreLayout(copy, tab));

    for (const { entries } of [back, await loadLibraryAsync()].filter((one) => one !== null)) {
      expect(entries.filter((one) => one.id !== id)).toEqual(kept);
      expect(entries.map((one) => one.id)).toContain(id);
    }
  });
});

describe('deleteLayoutToRestore', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('keeps the stored times of the other layouts in a tab with an old list', async () => {
    const { id, library } = await saved();
    const { tab, kept } = await inTabWithOldList(library);

    const gone = expectOk(await deleteLayoutToRestore(id, tab, () => true));

    expect(gone?.library.entries).toEqual(kept);
    expect((await loadLibraryAsync())?.entries).toEqual(kept);
  });

  it('checks the stored entry, and deletes nothing when it moved on', async () => {
    const { id, garage, library } = await saved();
    const { modifiedAt } = library.entries.find((one) => one.id === id) ?? {};
    const later = { ...garage, name: 'Theirs' };
    const theirs = expectOk(await saveLayoutWithMetadata(id, later, library)).entry.modifiedAt;
    const seen: number[] = [];
    const kept = await deleteLayoutToRestore(id, library, (entry) => {
      seen.push(entry.modifiedAt);
      return entry.modifiedAt === modifiedAt && theirs === modifiedAt;
    });
    expect(expectOk(kept)).toBeNull();
    expect(seen).toEqual([theirs]);
    expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    expect(await loadSnapshots(id)).toHaveLength(1);
  });

  it('keeps a layout that another tab added, which this tab does not list', async () => {
    const { id, garage, library } = await saved();
    const added = expectOk(await createLayoutEntry({ ...garage, name: 'New' }, library)).layoutId;
    const gone = expectOk(await deleteLayoutToRestore(id, library, () => true));
    const listed = gone?.library.entries.map((one) => one.id);
    expect(listed).toContain(added);
    expect(listed).not.toContain(id);
    expect((await loadLibraryAsync())?.entries.map((one) => one.id)).toEqual(listed);
  });

  it('deletes and restores a layout that only localStorage holds, after a failed write', async () => {
    const { id, garage, library } = await saved();
    await deleteLayout(getLayoutStorageKey(id));
    expectOk(saveLayoutSync(id, garage));
    const gone = expectOk(await deleteLayoutToRestore(id, library, () => true));
    if (gone === null) throw new Error('kept');
    expect(await loadLayoutAsync(id)).toBeNull();
    expectOk(await restoreLayout(gone.copy, gone.library));
    expect((await loadLayoutAsync(id))?.name).toBe('Garage');
  });

  it('lists no layout again that another tab deleted, in a delete or in a restore', async () => {
    const { id, garage, library } = await saved();
    const added = expectOk(await createLayoutEntry({ ...garage, name: 'New' }, library));
    const { library: stale, layoutId: other } = added;
    expectOk(await deleteLayoutWithEntry(other, stale));
    const gone = expectOk(await deleteLayoutToRestore(id, stale, () => true));
    if (gone === null) throw new Error('kept');
    expect(gone.library.entries.map(({ name }) => name)).toEqual(['Desk']);
    const back = expectOk(await restoreLayout(gone.copy, stale));
    expect(back.entries.map(({ name }) => name)).toEqual(['Desk', 'Garage']);
  });

  describe('of the open layout', () => {
    async function openGarage() {
      const { id, garage, library } = await saved();
      const base = library.entries.find((one) => one.id === id)?.modifiedAt ?? 0;
      const edited = { ...garage, name: 'Garage, edited' };
      return { id, garage, base, edited, library: { ...library, activeLayoutId: layoutId(id) } };
    }

    it('makes the first other layout the open one, here and in storage', async () => {
      const { id, library } = await openGarage();
      const gone = expectOk(await deleteLayoutToRestore(id, library, () => true));
      const [desk] = library.entries;
      expect(gone?.library.activeLayoutId).toBe(desk.id);
      expect((await loadLibraryAsync())?.activeLayoutId).toBe(desk.id);
    });

    it('brings back the edits that storage did not have', async () => {
      const { id, base, edited, library } = await openGarage();
      const unsaved = { layout: edited, base };
      const gone = expectOk(await deleteLayoutToRestore(id, library, () => true, unsaved));
      if (gone === null) throw new Error('kept');
      const back = expectOk(await restoreLayout(gone.copy, gone.library));
      expect(back.entries.find((one) => one.id === id)?.name).toBe('Garage, edited');
      expect((await loadLayoutAsync(id))?.name).toBe('Garage, edited');
      expect(await loadSnapshots(id)).toHaveLength(1);
    });

    it('brings back the later copy of another tab instead of those edits', async () => {
      const { id, garage, base, edited, library } = await openGarage();
      expectOk(await saveLayoutWithMetadata(id, { ...garage, name: 'Theirs' }, library));
      const unsaved = { layout: edited, base };
      const gone = expectOk(await deleteLayoutToRestore(id, library, () => true, unsaved));
      if (gone === null) throw new Error('kept');
      const back = expectOk(await restoreLayout(gone.copy, gone.library));
      expect(back.entries.find((one) => one.id === id)?.name).toBe('Theirs');
      expect((await loadLayoutAsync(id))?.name).toBe('Theirs');
    });

    it('deletes nothing when it is the last one in storage', async () => {
      const { id, library } = await openGarage();
      const [desk, garage] = library.entries;
      const alone = { ...library, listId: 'new', entries: [garage] };
      expectOk(await saveLibrary(alone));
      const tab = { ...library, listId: 'old', entries: [desk, garage] };
      expect(expectOk(await deleteLayoutToRestore(id, tab, () => true))).toBeNull();
      expect((await loadLayoutAsync(id))?.name).toBe('Garage');
    });
  });

  it('gives null for a layout that storage does not hold', async () => {
    const { id, library } = await deleted();
    expect(expectOk(await deleteLayoutToRestore(id, library, () => true))).toBeNull();
  });
});
