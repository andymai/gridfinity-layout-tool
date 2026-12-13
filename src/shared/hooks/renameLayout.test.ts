import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { isErr, isOk } from '@/core/result';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { renameLibraryLayout } from './renameLayout';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackSnapshot: vi.fn(),
    trackQuality: vi.fn(),
    trackSession: vi.fn(),
    recordAction: vi.fn(),
  },
}));

function namedLayout(name: string): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

async function seed(...names: string[]): Promise<LayoutId[]> {
  let library: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: toLayoutId(''),
    settings: {},
    entries: [],
  };
  const ids: LayoutId[] = [];
  for (const name of names) {
    const created = expectOk(
      await createLayoutEntry(namedLayout(name), library, { activate: ids.length === 0 })
    );
    library = created.library;
    ids.push(toLayoutId(created.layoutId));
  }
  useLibraryStore.getState().initLibrary(library);
  useLayoutStore.getState().importLayout(namedLayout(names[0]), ids[0], 'init');
  return ids;
}

const entryName = (id: LayoutId): string | undefined =>
  useLibraryStore.getState().getEntry(id)?.name;

describe('renameLibraryLayout', () => {
  beforeEach(async () => {
    resetAllStores();
    await clearAllData();
  });

  afterEach(async () => {
    await clearAllData();
  });

  it('renames the entry of the open layout and the name in its editor', async () => {
    const [open] = await seed('Workbench drawer', 'Desk');
    const setName = vi.fn();
    const result = await renameLibraryLayout(open, 'Garage drawer', { setName });
    expect(isOk(result)).toBe(true);
    expect(entryName(open)).toBe('Garage drawer');
    expect(setName).toHaveBeenCalledWith('Garage drawer');
  });

  it('renames another layout without touching the editor', async () => {
    const [, other] = await seed('Workbench drawer', 'Desk');
    const setName = vi.fn();
    const result = await renameLibraryLayout(other, 'Desk drawer', { setName });
    expect(isOk(result)).toBe(true);
    expect(entryName(other)).toBe('Desk drawer');
    expect(setName).not.toHaveBeenCalled();
  });

  it('saves the new name in the stored document of a layout that is not open', async () => {
    const [, other] = await seed('Workbench drawer', 'Desk');
    expectOk(await renameLibraryLayout(other, 'Desk drawer', { setName: vi.fn() }));
    expect((await loadLayoutAsync(other))?.name).toBe('Desk drawer');
    const synced = await layoutAdapter.get(other);
    expect(synced?.payload.name).toBe('Desk drawer');
  });

  it('fails for a layout that the library does not hold', async () => {
    await seed('Workbench drawer');
    const result = await renameLibraryLayout(toLayoutId('gone'), 'X', { setName: vi.fn() });
    expect(isErr(result)).toBe(true);
  });
});
