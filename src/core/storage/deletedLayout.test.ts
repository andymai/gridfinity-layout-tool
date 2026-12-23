import { beforeEach, describe, expect, it } from 'vitest';
import { CONSTRAINTS, createDefaultLayout } from '@/core/constants';
import type { LayoutLibrary } from '@/core/types';
import { expectErr, expectOk } from '@/test/testUtils';
import { clearAllData } from './backends/indexedDB';
import { copyLayoutToRestore, restoreLayout } from './deletedLayout';
import { createLayoutEntry, deleteLayoutWithEntry } from './LayoutManager';
import { loadLayoutAsync, loadLibraryAsync } from './LayoutService';
import { createSnapshot, loadSnapshots } from './SnapshotService';

const EMPTY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutLibrary['activeLayoutId'],
  settings: {},
  entries: [],
};

async function deleted() {
  const desk = { ...createDefaultLayout(), name: 'Desk' };
  const garage = { ...createDefaultLayout(), name: 'Garage' };
  const first = expectOk(await createLayoutEntry(desk, EMPTY, { activate: true }));
  const second = expectOk(await createLayoutEntry(garage, first.library));
  const id = second.layoutId;
  await createSnapshot(id, garage, 'Before the move');
  const copy = expectOk(await copyLayoutToRestore(id, second.library));
  const { library } = expectOk(await deleteLayoutWithEntry(id, second.library));
  await expect.poll(async () => (await loadSnapshots(id)).length).toBe(0);
  return { id, copy, library, deletedAt: Date.now() + 5000 };
}

describe('restoreLayout', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('brings back the layout, its place in the library and its history, newer than the delete', async () => {
    const { id, copy, library, deletedAt } = await deleted();
    expect(await loadLayoutAsync(id)).toBeNull();
    const back = expectOk(await restoreLayout(copy, deletedAt, library));
    const entry = back.entries.find((one) => one.id === id);
    expect(entry).toMatchObject({ name: 'Garage', createdAt: copy.entry.createdAt });
    expect(entry?.modifiedAt).toBeGreaterThan(deletedAt);
    expect(back.activeLayoutId).toBe(library.activeLayoutId);
    expect((await loadLayoutAsync(id))?.name).toBe('Garage');
    expect((await loadLibraryAsync())?.entries.map((one) => one.id)).toContain(id);
    expect((await loadSnapshots(id)).map(({ label }) => label)).toEqual(['Before the move']);
  });

  it('leaves a layout that is back already, and stops at the library limit', async () => {
    const { copy, library, deletedAt } = await deleted();
    const back = expectOk(await restoreLayout(copy, deletedAt, library));
    expect(expectOk(await restoreLayout(copy, deletedAt, back))).toBe(back);
    const full = {
      ...library,
      entries: Array.from({ length: CONSTRAINTS.LAYOUTS_MAX }, () => library.entries[0]),
    };
    expect(expectErr(await restoreLayout(copy, deletedAt, full)).code).toBe('LAYOUT_LIBRARY_LIMIT');
  });

  it('gives an error for a layout that is not in the library', async () => {
    const { id, library } = await deleted();
    expect(expectErr(await copyLayoutToRestore(id, library)).code).toBe('STORAGE_NOT_FOUND');
  });
});
