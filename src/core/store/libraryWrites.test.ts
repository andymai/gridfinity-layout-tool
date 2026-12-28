import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { queueLibraryWrite, writeLibrary } from './libraryWrites';
import { useLayoutStore } from './layout';
import { useLibraryStore } from './library';
import { err, ok, storageUnavailable } from '@/core/result';
import {
  computePreview,
  createLayoutEntry,
  deleteLayoutWithEntry,
  duplicateLayoutEntry,
  loadLibraryAsync,
  saveLayoutWithMetadata,
} from '@/core/storage';
import { deleteLayoutToRestore, restoreLayout } from '@/core/storage/deletedLayout';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { layoutId } from '@/core/types';
import type { LayoutEntry, LayoutFolder, LayoutLibrary } from '@/core/types';

function withAuthor(library: LayoutLibrary, authorName: string): LayoutLibrary {
  return { ...library, settings: { ...library.settings, authorName } };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('queueLibraryWrite', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('runs a write at once when nothing is queued', () => {
    const before = useLibraryStore.getState().library;
    let seen: LayoutLibrary | null = null;

    void queueLibraryWrite((library) => {
      seen = library;
      useLibraryStore.getState().setLibrary(withAuthor(library, 'Now'));
    });

    expect(seen).toBe(before);
    expect(useLibraryStore.getState().library.settings.authorName).toBe('Now');
  });

  it('gives a write the library the earlier write stored, not the one at its call', async () => {
    const gate = deferred();
    const first = queueLibraryWrite(async (library) => {
      await gate.promise;
      useLibraryStore.getState().setLibrary(withAuthor(library, 'First'));
    });
    let seen: LayoutLibrary | null = null;
    const second = queueLibraryWrite((library) => {
      seen = library;
    });

    await Promise.resolve();
    expect(seen).toBeNull();

    gate.resolve();
    await Promise.all([first, second]);

    expect(seen).not.toBeNull();
    expect(seen).toBe(useLibraryStore.getState().library);
    expect(useLibraryStore.getState().library.settings.authorName).toBe('First');
  });

  it('runs the next write after one that throws, and rejects only the one that threw', async () => {
    const failure = new Error('disk');
    const failed = queueLibraryWrite(() => Promise.reject(failure));
    const next = queueLibraryWrite((library) => library.entries.length);

    await expect(failed).rejects.toBe(failure);
    await expect(next).resolves.toBe(useLibraryStore.getState().library.entries.length);
  });

  it('rejects a write that throws before it awaits', async () => {
    const failure = new Error('sync');

    await expect(
      queueLibraryWrite(() => {
        throw failure;
      })
    ).rejects.toBe(failure);
  });
});

describe('writeLibrary', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('stores the library a successful write returns', async () => {
    const result = await writeLibrary((library) =>
      Promise.resolve(ok({ library: withAuthor(library, 'Saved') }))
    );

    expectOk(result);
    expect(useLibraryStore.getState().library.settings.authorName).toBe('Saved');
  });

  it('keeps the entry of the open layout, whose later save in another tab is not loaded', async () => {
    const entry = (id: string, modifiedAt: number): LayoutEntry => ({
      id: layoutId(id),
      name: id,
      createdAt: 1,
      modifiedAt,
      preview: computePreview(createTestLayout()),
    });
    const { library, setLibrary } = useLibraryStore.getState();
    setLibrary({ ...library, entries: [entry('open', 1), entry('closed', 1)] });
    useLayoutStore.setState({ activeLayoutId: layoutId('open') });

    const later = [entry('open', 2), entry('closed', 2), entry('copy', 2)];
    await writeLibrary((held) => Promise.resolve(ok({ library: { ...held, entries: later } })));

    expect(
      useLibraryStore.getState().library.entries.map(({ id, modifiedAt }) => [id, modifiedAt])
    ).toEqual([
      ['open', 1],
      ['closed', 2],
      ['copy', 2],
    ]);
  });

  it('moves the open layout to the folder that the written library has it in', async () => {
    const folder = (id: string, parentId: string | null): LayoutFolder => ({
      id,
      name: id,
      parentId,
      createdAt: 1,
      modifiedAt: 1,
    });
    const open: LayoutEntry = {
      id: layoutId('open'),
      name: 'open',
      createdAt: 1,
      modifiedAt: 1,
      preview: computePreview(createTestLayout()),
      folderId: 'study',
    };
    const { library, setLibrary } = useLibraryStore.getState();
    const house = folder('house', null);
    setLibrary({ ...library, entries: [open], folders: [house, folder('study', 'house')] });
    useLayoutStore.setState({ activeLayoutId: open.id });

    const lifted = { ...open, modifiedAt: 2, folderId: 'house' };
    await writeLibrary((held) =>
      Promise.resolve(ok({ library: { ...held, entries: [lifted], folders: [house] } }))
    );

    expect(useLibraryStore.getState().library.entries).toEqual([{ ...open, folderId: 'house' }]);
  });

  it('leaves the store as it is when the write fails', async () => {
    const before = useLibraryStore.getState().library;

    await writeLibrary<{ library: LayoutLibrary }, ReturnType<typeof storageUnavailable>>(() =>
      Promise.resolve(err(storageUnavailable('indexedDB', new Error('full'))))
    );

    expect(useLibraryStore.getState().library).toBe(before);
  });
});

describe('what sync hears about a write that finds a later save of another tab', () => {
  let mineId: string;
  let theirsId: string;
  let changes: string[];
  let stop: () => void;

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    const { library } = useLibraryStore.getState();
    const empty = { ...library, entries: [] };
    const mine = expectOk(await createLayoutEntry(createTestLayout(), empty, { activate: true }));
    const theirs = expectOk(await createLayoutEntry(createTestLayout(), mine.library));
    [mineId, theirsId] = [mine.layoutId, theirs.layoutId];
    useLibraryStore.getState().initLibrary(theirs.library);
    useLayoutStore.setState({ activeLayoutId: layoutId(mineId) });
    changes = [];
    stop = layoutAdapter.subscribe(({ kind, id }) => changes.push(`${kind} ${id}`));

    // This tab has not read this save yet.
    expectOk(
      await saveLayoutWithMetadata(theirsId, createTestLayout({ name: 'Theirs' }), theirs.library)
    );
  });

  afterEach(() => stop());

  it('is the layout that this tab adds', async () => {
    const added = expectOk(
      await writeLibrary((library) => duplicateLayoutEntry(theirsId, library))
    );

    const { entries } = useLibraryStore.getState().library;
    expect(entries.find(({ id }) => id === theirsId)?.name).toBe('Theirs');
    expect(changes).toEqual([`put ${added.layoutId}`]);
  });

  it('is the layout that this tab deletes', async () => {
    expectOk(await writeLibrary((library) => deleteLayoutWithEntry(theirsId, library)));

    expect(changes).toEqual([`delete ${theirsId}`]);
  });

  it('is the layout that this tab deletes, and not the later save that its list lacks', async () => {
    expectOk(await writeLibrary((library) => deleteLayoutWithEntry(mineId, library)));

    expect(changes).toEqual([`delete ${mineId}`]);
  });

  it('is a delete and its undo', async () => {
    const own = expectOk(
      await writeLibrary((library) => createLayoutEntry(createTestLayout(), library))
    );
    const held = await loadLibraryAsync();
    if (!held) throw new Error('no library in storage');
    expectOk(await saveLayoutWithMetadata(theirsId, createTestLayout(), held));
    changes.length = 0;

    const { copy } = expectOk(
      await writeLibrary(async (library) => {
        const gone = expectOk(await deleteLayoutToRestore(own.layoutId, library, () => true));
        if (!gone) throw new Error('nothing was deleted');
        return ok(gone);
      })
    );
    expectOk(
      await writeLibrary(async (library) =>
        ok({ library: expectOk(await restoreLayout(copy, library)) })
      )
    );

    expect(changes).toEqual([`delete ${own.layoutId}`, `put ${own.layoutId}`]);
  });

  it('has the layout that this tab adds also when the read before the write fails', async () => {
    const read = vi.spyOn(indexedDb, 'loadLibraryIndex');
    read.mockRejectedValueOnce(new Error('read failed'));

    const added = expectOk(
      await writeLibrary((library) => createLayoutEntry(createTestLayout(), library))
    );
    read.mockRestore();

    expect(changes).toContain(`put ${added.layoutId}`);
  });
});
