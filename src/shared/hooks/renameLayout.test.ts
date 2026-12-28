import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSTRAINTS, createDefaultLayout } from '@/core/constants';
import {
  createLayoutEntry,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import type * as Storage from '@/core/storage';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { saveOpenLayout } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { isErr, isOk } from '@/core/result';
import { gridUnits, layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';
import { expectErr, expectOk, resetAllStores } from '@/test/testUtils';
import { renameLibraryLayout } from './renameLayout';

const { clearAllData } = indexedDb;

const afterLoad: { run: (() => Promise<void>) | null } = { run: null };

vi.mock('@/core/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof Storage>();
  return {
    ...actual,
    loadLayoutAsync: async (id: string): Promise<Layout | null> => {
      const layout = await actual.loadLayoutAsync(id);
      const run = afterLoad.run;
      afterLoad.run = null;
      await run?.();
      return layout;
    },
  };
});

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
    afterLoad.run = null;
    await clearAllData();
  });

  afterEach(async () => {
    afterLoad.run = null;
    await clearAllData();
  });

  it('keeps the edits that another tab saves while it renames a layout that is not open', async () => {
    const [, other] = await seed('Workbench drawer', 'Desk');
    afterLoad.run = async () => {
      const stored = await loadLibraryAsync();
      const layout = await loadLayoutAsync(other);
      if (!stored || !layout) throw new Error('the seed is not stored');
      expectOk(
        await saveLayoutWithMetadata(
          other,
          { ...layout, drawer: { ...layout.drawer, width: layout.drawer.depth } },
          stored
        )
      );
    };
    expectOk(await renameLibraryLayout(other, 'Desk drawer', { setName: vi.fn() }));
    const saved = await loadLayoutAsync(other);
    expect(saved?.name).toBe('Desk drawer');
    expect(saved?.drawer.width).toBe(saved?.drawer.depth);
    expect(saved?.drawer.width).not.toBe(createDefaultLayout().drawer.width);
    expect(entryName(other)).toBe('Desk drawer');
  });

  it('renames the entry of the open layout and the name in its editor', async () => {
    const [open] = await seed('Workbench drawer', 'Desk');
    const setName = vi.fn();
    const result = await renameLibraryLayout(open, 'Garage drawer', { setName });
    expect(isOk(result)).toBe(true);
    expect(entryName(open)).toBe('Garage drawer');
    expect(setName).toHaveBeenCalledWith('Garage drawer');
  });

  it('gives the entry and the editor the same name when it is too long', async () => {
    const [open] = await seed('Workbench drawer', 'Desk');
    expectOk(await renameLibraryLayout(open, 'Garage '.repeat(20), layoutCommands));
    expect(entryName(open)).toHaveLength(CONSTRAINTS.NAME_MAX_LENGTH);
    expect(useLayoutStore.getState().layout.name).toBe(entryName(open));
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

  it('keeps a header edit of the open layout that came before a rename from its old name', async () => {
    const [open] = await seed('Workbench drawer', 'Desk');
    layoutCommands.setName('Hand edit');
    expect(
      expectOk(await renameLibraryLayout(open, 'AI name', layoutCommands, 'Workbench drawer'))
    ).toBe(false);
    expect(useLayoutStore.getState().layout.name).toBe('Hand edit');
    expect(entryName(open)).toBe('Workbench drawer');
    expect(expectOk(await renameLibraryLayout(open, 'AI name', layoutCommands, 'Hand edit'))).toBe(
      true
    );
    expect(useLayoutStore.getState().layout.name).toBe('AI name');
  });

  it('keeps a rename of another layout that the queue took first', async () => {
    const [, other] = await seed('Workbench drawer', 'Desk');
    const hand = renameLibraryLayout(other, 'Hand edit', { setName: vi.fn() });
    const late = renameLibraryLayout(other, 'AI name', { setName: vi.fn() }, 'Desk');
    expect(expectOk(await hand)).toBe(true);
    expect(expectOk(await late)).toBe(false);
    expect(entryName(other)).toBe('Hand edit');
    expect((await loadLayoutAsync(other))?.name).toBe('Hand edit');
  });

  it('fails for a layout that the library does not hold', async () => {
    await seed('Workbench drawer');
    const result = await renameLibraryLayout(toLayoutId('gone'), 'X', { setName: vi.fn() });
    expect(isErr(result)).toBe(true);
  });

  it('renames the open layout also when its entry cannot be stored', async () => {
    const [open] = await seed('Workbench drawer');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(indexedDb, 'updateLibraryIndex').mockRejectedValueOnce(new Error('Storage full'));
    expect(expectOk(await renameLibraryLayout(open, 'Garage drawer', layoutCommands))).toBe(true);
    vi.restoreAllMocks();
    expect(entryName(open)).toBe('Garage drawer');
    expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
    expectOk(await saveOpenLayout());
    expect((await loadLibraryAsync())?.entries[0].name).toBe('Garage drawer');
  });

  describe('when another tab stored something that this tab has not read', () => {
    let open: LayoutId;
    let other: LayoutId;
    /** What both tabs read last. */
    let read: LayoutLibrary;
    let changes: string[];
    let stop: () => void;

    beforeEach(async () => {
      [open, other] = await seed('Workbench drawer', 'Desk');
      read = useLibraryStore.getState().library;
      changes = [];
      stop = layoutAdapter.subscribe(({ kind, id }) => changes.push(`${kind} ${id}`));
    });

    afterEach(() => stop());

    const names = (library: LayoutLibrary | null) => library?.entries.map(({ name }) => name);
    const openEntry = () => useLibraryStore.getState().getEntry(open);

    it('keeps its new layout, and shows the name of the open one at once', async () => {
      expectOk(await createLayoutEntry(namedLayout('Shelf'), read));

      const renaming = renameLibraryLayout(open, 'Garage drawer', layoutCommands);
      expect(entryName(open)).toBe('Garage drawer');
      expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
      expectOk(await renaming);

      const stored = await loadLibraryAsync();
      expect(names(stored)).toEqual(['Garage drawer', 'Desk', 'Shelf']);
      expect(useLibraryStore.getState().library).toEqual(stored);
      expect(changes).toEqual([`put ${open}`]);
    });

    it('lets the save after a rename of the open layout through', async () => {
      expectOk(await createLayoutEntry(namedLayout('Shelf'), read));
      expectOk(await renameLibraryLayout(open, 'Garage drawer', layoutCommands));
      expectOk(await saveOpenLayout());
      expect((await loadLayoutAsync(open))?.name).toBe('Garage drawer');
      expect(names(await loadLibraryAsync())).toEqual(['Garage drawer', 'Desk', 'Shelf']);
    });

    it.each([
      ['the open layout', () => ({ renamed: open, sent: [] })],
      ['another layout', () => ({ renamed: other, sent: [`put ${other}`] })],
    ])('keeps its later save of the open layout after a rename of %s', async (_, layout) => {
      const { renamed, sent } = layout();
      const theirs = expectOk(
        await saveLayoutWithMetadata(open, namedLayout('Edited there'), read)
      );

      expectOk(await renameLibraryLayout(renamed, 'Garage drawer', layoutCommands));
      layoutCommands.setName('Edited here');

      expect(expectErr(await saveOpenLayout()).code).toBe('STORAGE_NEWER_COPY');
      expect((await loadLayoutAsync(open))?.name).toBe('Edited there');
      expect((await loadLibraryAsync())?.entries[0]).toEqual(theirs.entry);
      expect(openEntry()?.modifiedAt).not.toBe(theirs.entry.modifiedAt);
      expect(changes).toEqual(sent);
    });

    describe('and both clocks run behind the time of the open layout', () => {
      beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue((openEntry()?.modifiedAt ?? 0) - 60_000);
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      const widerThere = (): Layout => {
        const layout = namedLayout('Garage drawer');
        return { ...layout, drawer: { ...layout.drawer, width: gridUnits(9) } };
      };

      it('keeps its save under the same name, which has the time of the rename', async () => {
        const base = openEntry()?.modifiedAt ?? 0;
        const theirs = expectOk(await saveLayoutWithMetadata(open, widerThere(), read));
        expect(theirs.entry.modifiedAt).toBe(base + 1);

        expectOk(await renameLibraryLayout(open, 'Garage drawer', layoutCommands));

        expect(openEntry()?.modifiedAt).toBe(base);
        expect(expectErr(await saveOpenLayout()).code).toBe('STORAGE_NEWER_COPY');
        expect((await loadLayoutAsync(open))?.drawer.width).toBe(9);
      });

      it('keeps its save when the rename cannot be stored', async () => {
        expectOk(await saveLayoutWithMetadata(open, widerThere(), read));
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(indexedDb, 'updateLibraryIndex').mockRejectedValueOnce(new Error('Storage full'));

        expectOk(await renameLibraryLayout(open, 'Garage drawer', layoutCommands));

        expect(expectErr(await saveOpenLayout()).code).toBe('STORAGE_NEWER_COPY');
        expect((await loadLayoutAsync(open))?.drawer.width).toBe(9);
      });
    });
  });
});
