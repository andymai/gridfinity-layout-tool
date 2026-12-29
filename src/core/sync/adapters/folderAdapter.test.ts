import { describe, it, expect, beforeEach, vi } from 'vitest';
import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import type { LayoutFolder, LayoutId, LayoutLibrary } from '@/core/types';
import type * as Storage from '@/core/storage';

const saveLibraryMock = vi.fn();
const loadLibraryMock = vi.fn();
let storedLibrary: LayoutLibrary | null = null;
vi.mock('@/core/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof Storage>()),
  loadLibraryAsync: () => loadLibraryMock(),
  saveLibraryOverStored: (
    library: LayoutLibrary,
    change: (current: LayoutLibrary) => LayoutLibrary
  ) => saveLibraryMock(change(storedLibrary ?? library)),
}));

import { folderAdapter } from './folderAdapter';
import { FOLDER_SCHEMA_VERSION } from '../payloadKey';
import type { AdapterChange, LayoutFolderPayload } from './types';

function folder(id: string, modifiedAt: number, over: Partial<LayoutFolder> = {}): LayoutFolder {
  return { id, name: id, parentId: null, createdAt: 1, modifiedAt, ...over };
}

function libraryWith(folders: LayoutFolder[] | undefined): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: 'lay-1' as LayoutId,
    settings: {},
    entries: [],
    ...(folders ? { folders } : {}),
  };
}

function setFolders(folders: LayoutFolder[] | undefined): void {
  useLibraryStore.setState({ library: libraryWith(folders) });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  storedLibrary = null;
  saveLibraryMock.mockImplementation((value: LayoutLibrary) =>
    Promise.resolve({ ok: true, value })
  );
  loadLibraryMock.mockResolvedValue(null);
  setFolders([folder('folder_1_a', 1000, { name: 'Study' })]);
});

describe('folderAdapter.list / get', () => {
  it('lists each folder as name, parent and creation time', async () => {
    setFolders([folder('folder_1_a', 1000, { name: 'Study', color: '#ff8800' })]);
    expect(await folderAdapter.list()).toEqual([
      {
        id: 'folder_1_a',
        payload: { name: 'Study', parentId: null, color: '#ff8800', createdAt: 1 },
        modifiedAt: 1000,
      },
    ]);
    expect(await folderAdapter.get('folder_1_a')).not.toBeNull();
    expect(await folderAdapter.get('nope')).toBeNull();
  });

  // A push can meet the outbox entry of another tab before this tab reads what
  // that one stored.
  it('gets the later of its own copy and the stored one', async () => {
    const stored = [
      folder('folder_1_a', 2000, { name: 'Renamed' }),
      folder('folder_2_b', 2000, { name: 'New' }),
    ];
    loadLibraryMock.mockResolvedValue(libraryWith(stored));
    const named = async (id: string) => (await folderAdapter.get(id))?.payload.name;
    expect(await named('folder_1_a')).toBe('Renamed');
    expect(await named('folder_2_b')).toBe('New');

    setFolders([folder('folder_1_a', 3000, { name: 'Not stored yet' })]);
    expect(await named('folder_1_a')).toBe('Not stored yet');
  });

  it('sends a folder’s kind when it has one', async () => {
    setFolders([folder('folder_1_a', 1000, { name: 'Shop', kind: 'place' })]);
    const [item] = await folderAdapter.list();
    expect(item.payload.kind).toBe('place');
  });

  it('lists nothing for a library without folders', async () => {
    setFolders(undefined);
    expect(await folderAdapter.list()).toEqual([]);
  });
});

describe('folderAdapter.applyRemote', () => {
  it('adds a folder the library has never seen, keeping the remote timestamps', async () => {
    await folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'Desk', parentId: 'folder_1_a', createdAt: 5 },
      modifiedAt: 2000,
    });
    const desk = useLibraryStore.getState().library.folders?.find((f) => f.id === 'folder_2_b');
    expect(desk).toEqual({
      id: 'folder_2_b',
      name: 'Desk',
      parentId: 'folder_1_a',
      createdAt: 5,
      modifiedAt: 2000,
    });
    expect(saveLibraryMock).toHaveBeenCalledTimes(1);
  });

  // A pull compares the times in memory, so without this it would not try again.
  it('takes the folder back when the library cannot be saved, and sends nothing', async () => {
    saveLibraryMock.mockResolvedValue({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } });
    const changes: AdapterChange[] = [];
    const stop = folderAdapter.subscribe((change) => changes.push(change));
    const item = { id: 'folder_1_a', payload: { name: 'Office', parentId: null, createdAt: 1 } };
    await expect(folderAdapter.applyRemote({ ...item, modifiedAt: 3000 })).rejects.toThrow();
    await expect(folderAdapter.applyRemoteDelete('folder_1_a')).rejects.toThrow();
    stop();

    expect(useLibraryStore.getState().library.folders).toEqual([
      folder('folder_1_a', 1000, { name: 'Study' }),
    ]);
    expect(changes).toEqual([]);
  });

  it('updates an existing folder in place and keeps its local creation time', async () => {
    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'Office', parentId: null, createdAt: 99 },
      modifiedAt: 3000,
    });
    const folders = useLibraryStore.getState().library.folders ?? [];
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({ name: 'Office', createdAt: 1, modifiedAt: 3000 });
  });

  it('keeps a later folder of this tab, and tells the caller', async () => {
    setFolders([folder('folder_1_a', 4000, { name: 'Renamed' })]);
    const onKeptLocal = vi.fn();
    const pulled = { name: 'Office', parentId: null, createdAt: 1 };
    await folderAdapter.applyRemote(
      { id: 'folder_1_a', payload: pulled, modifiedAt: 3000 },
      onKeptLocal
    );
    expect(onKeptLocal).toHaveBeenCalledOnce();
    expect(useLibraryStore.getState().library.folders?.[0].name).toBe('Renamed');
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('keeps a later folder that another tab stored, and tells the caller', async () => {
    const stored = libraryWith([folder('folder_1_a', 4000, { name: 'Renamed' })]);
    storedLibrary = stored;
    const onKeptLocal = vi.fn();
    const pulled = { name: 'Office', parentId: null, createdAt: 1 };
    await folderAdapter.applyRemote(
      { id: 'folder_1_a', payload: pulled, modifiedAt: 3000 },
      onKeptLocal
    );
    expect(onKeptLocal).toHaveBeenCalledOnce();
    expect(saveLibraryMock).toHaveBeenCalledWith(stored);
    expect(useLibraryStore.getState().library.folders?.[0].name).toBe('Renamed');
  });

  it('takes a copy with the same time, and does not tell the caller', async () => {
    const onKeptLocal = vi.fn();
    const pulled = { name: 'Office', parentId: null, createdAt: 1 };
    await folderAdapter.applyRemote(
      { id: 'folder_1_a', payload: pulled, modifiedAt: 1000 },
      onKeptLocal
    );
    expect(onKeptLocal).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().library.folders?.[0].name).toBe('Office');
  });

  it('takes the kind a current copy carries, and drops one it does not know', async () => {
    await folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'Shop', parentId: null, kind: 'place', createdAt: 5 },
      modifiedAt: 2000,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
    await folderAdapter.applyRemote({
      id: 'folder_3_c',
      payload: {
        name: 'Odd',
        parentId: null,
        kind: 'warehouse',
        createdAt: 5,
      } as unknown as LayoutFolderPayload,
      modifiedAt: 2000,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
    const folders = useLibraryStore.getState().library.folders ?? [];
    expect(folders.find((f) => f.id === 'folder_2_b')?.kind).toBe('place');
    expect(folders.find((f) => f.id === 'folder_3_c')).not.toHaveProperty('kind');
  });

  it('keeps this device’s kind when an older copy arrives without one', async () => {
    setFolders([folder('folder_1_a', 1000, { name: 'Study', kind: 'unit' })]);
    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'Office', parentId: null, createdAt: 1 },
      modifiedAt: 3000,
      schemaVersion: 1,
    });
    expect(useLibraryStore.getState().library.folders?.[0]).toMatchObject({
      name: 'Office',
      kind: 'unit',
    });
  });

  it('clears the kind when a current copy arrives without one', async () => {
    setFolders([folder('folder_1_a', 1000, { name: 'Study', kind: 'unit' })]);
    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'Study', parentId: null, createdAt: 1 },
      modifiedAt: 3000,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
    expect(useLibraryStore.getState().library.folders?.[0]).not.toHaveProperty('kind');
  });

  it('roots a folder whose wire parent would close a loop', async () => {
    setFolders([
      folder('folder_1_a', 1000),
      folder('folder_2_b', 1000, { parentId: 'folder_1_a' }),
    ]);
    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'Study', parentId: 'folder_2_b', createdAt: 1 },
      modifiedAt: 2000,
    });
    expect(
      useLibraryStore.getState().library.folders?.find((f) => f.id === 'folder_1_a')?.parentId
    ).toBeNull();
    await folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'Desk', parentId: 'folder_2_b', createdAt: 1 },
      modifiedAt: 2000,
    });
    expect(
      useLibraryStore.getState().library.folders?.find((f) => f.id === 'folder_2_b')?.parentId
    ).toBeNull();
  });

  it('breaks a loop between two folders that arrive with each other as parent', async () => {
    setFolders([]);
    await folderAdapter.applyRemote({
      id: 'folder_1_a',
      payload: { name: 'A', parentId: 'folder_2_b', createdAt: 1 },
      modifiedAt: 2000,
    });
    await folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'B', parentId: 'folder_1_a', createdAt: 1 },
      modifiedAt: 2000,
    });
    const folders = useLibraryStore.getState().library.folders ?? [];
    expect(folders.find((f) => f.id === 'folder_1_a')?.parentId).toBe('folder_2_b');
    expect(folders.find((f) => f.id === 'folder_2_b')?.parentId).toBeNull();
  });

  it('drops a payload without a usable name', async () => {
    await folderAdapter.applyRemote({
      id: 'folder_9_z',
      payload: { name: '  ' } as never,
      modifiedAt: 1,
    });
    expect(useLibraryStore.getState().library.folders).toHaveLength(1);
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });

  it('does not echo the applied folder back through the listener', async () => {
    const seen: AdapterChange[] = [];
    const unsubscribe = folderAdapter.subscribe((c) => seen.push(c));
    await folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'Desk', parentId: null, createdAt: 5 },
      modifiedAt: 2000,
    });
    await Promise.resolve();
    unsubscribe();
    expect(seen).toEqual([]);
  });
});

describe('folderAdapter while a library write is in flight', () => {
  it('adds a pulled folder to the library that write stores', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = queueLibraryWrite(async (library) => {
      await gate;
      useLibraryStore.getState().setLibrary({
        ...library,
        folders: [...(library.folders ?? []), folder('folder_3_local', 1500)],
      });
    });

    const applied = folderAdapter.applyRemote({
      id: 'folder_2_b',
      payload: { name: 'Desk', parentId: null, createdAt: 5 },
      modifiedAt: 2000,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await Promise.all([held, applied]);

    expect(useLibraryStore.getState().library.folders?.map((f) => f.id)).toEqual([
      'folder_1_a',
      'folder_3_local',
      'folder_2_b',
    ]);
  });
});

describe('folderAdapter.applyRemoteDelete', () => {
  it('removes the folder and lifts its subfolders to its parent, timestamps untouched', async () => {
    setFolders([
      folder('folder_0_root', 1000),
      folder('folder_1_a', 1000, { parentId: 'folder_0_root' }),
      folder('folder_2_b', 1000, { parentId: 'folder_1_a' }),
    ]);
    await folderAdapter.applyRemoteDelete('folder_1_a');
    const folders = useLibraryStore.getState().library.folders ?? [];
    expect(folders.map((f) => f.id)).toEqual(['folder_0_root', 'folder_2_b']);
    expect(folders[1]).toMatchObject({ parentId: 'folder_0_root', modifiedAt: 1000 });
  });

  it('is a no-op for an unknown id', async () => {
    await folderAdapter.applyRemoteDelete('nope');
    expect(saveLibraryMock).not.toHaveBeenCalled();
  });
});

describe('folderAdapter.subscribe', () => {
  it('emits a put for a new or renamed folder and a delete for a removed one', () => {
    const seen: AdapterChange[] = [];
    const unsubscribe = folderAdapter.subscribe((c) => seen.push(c));
    setFolders([folder('folder_1_a', 1000), folder('folder_2_b', 1500)]);
    setFolders([folder('folder_1_a', 1200)]);
    expect(seen.map((c) => `${c.kind}:${c.id}:${c.kind === 'put' ? c.modifiedAt : ''}`)).toEqual([
      'put:folder_2_b:1500',
      'put:folder_1_a:1200',
      'delete:folder_2_b:',
    ]);
    unsubscribe();
    setFolders([]);
    expect(seen).toHaveLength(3);
  });

  it('gives a delete a time after an edit that is ahead of the clock', () => {
    const ahead = Date.now() + 3_600_000;
    setFolders([folder('folder_1_a', ahead)]);
    const seen: AdapterChange[] = [];
    const unsubscribe = folderAdapter.subscribe((c) => seen.push(c));

    setFolders([]);

    expect(seen).toEqual([{ kind: 'delete', id: 'folder_1_a', modifiedAt: ahead + 1 }]);
    unsubscribe();
  });

  it('gives a delete of another tab the time just after the edit that it saw', () => {
    const seen: AdapterChange[] = [];
    const unsubscribe = folderAdapter.subscribe((c) => seen.push(c));

    setStoredLibrary({ ...useLibraryStore.getState().library, folders: [] });

    expect(seen).toEqual([
      { kind: 'delete', id: 'folder_1_a', modifiedAt: 1001, isOfOtherTab: true },
    ]);
    unsubscribe();
  });

  it('leaves out the saves that come from storage, and goes on from them', () => {
    const seen: AdapterChange[] = [];
    const unsubscribe = folderAdapter.subscribe((c) => seen.push(c));
    const { library } = useLibraryStore.getState();
    const stored = [folder('folder_2_b', 1500), folder('folder_3_c', 1500)];

    setStoredLibrary({ ...library, folders: stored });
    setFolders(stored);
    expect(seen.map(({ kind, id }) => `${kind}:${id}`)).toEqual(['delete:folder_1_a']);

    setFolders([folder('folder_2_b', 1500), folder('folder_3_c', 1700)]);
    expect(seen.slice(1)).toEqual([{ kind: 'put', id: 'folder_3_c', modifiedAt: 1700 }]);
    unsubscribe();
  });
});
