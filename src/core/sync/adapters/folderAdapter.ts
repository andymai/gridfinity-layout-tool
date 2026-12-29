import { queueLibraryWrite, useLibraryStore } from '@/core/store';
import { isStoredSave } from '@/core/store/library';
import { deleteChange } from '@/core/sync/adapters/deleteChange';
import { FOLDER_KINDS } from '@/core/types';
import type { FolderKind, LayoutFolder, LayoutLibrary } from '@/core/types';
import {
  forgetUnmadeDelete,
  isUnmadeDelete,
  liftContents,
  loadLibraryAsync,
  noteUnmadeDelete,
  wouldLoop,
} from '@/core/storage';
import { CONSTRAINTS } from '@/core/constants';
import type {
  AdapterChange,
  AdapterChangeListener,
  FolderAdapter,
  LayoutFolderPayload,
  SyncableItem,
} from './types';
import { keepLibrary } from './keepLibrary';
import { FOLDER_SCHEMA_VERSION } from '../payloadKey';

/**
 * `FolderAdapter` over the library store's folder tree. Same shape as the
 * layout adapter: the store is the local source of truth, `saveLibraryOverStored`
 * persists it, and remote applies are suppressed from the change listener so
 * they cannot echo back to the cloud.
 */
const suppressed = new Set<string>();

function suppress(id: string): void {
  suppressed.add(id);
  queueMicrotask(() => suppressed.delete(id));
}

function toItem(folder: LayoutFolder): SyncableItem<LayoutFolderPayload> {
  return {
    id: folder.id,
    payload: {
      name: folder.name,
      parentId: folder.parentId ?? null,
      ...(folder.color !== undefined ? { color: folder.color } : {}),
      ...(folder.kind !== undefined ? { kind: folder.kind } : {}),
      createdAt: folder.createdAt,
    },
    modifiedAt: folder.modifiedAt,
  };
}

function isFolderKind(value: unknown): value is FolderKind {
  return FOLDER_KINDS.some((kind) => kind === value);
}

/** A remote payload is trusted only as far as its shape goes; a bad one is dropped. */
function unwrap(payload: unknown): LayoutFolderPayload | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const raw = payload as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name === '') return null;
  return {
    name: name.slice(0, CONSTRAINTS.FOLDER_NAME_MAX_LENGTH),
    parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    ...(typeof raw.color === 'string' ? { color: raw.color } : {}),
    ...(isFolderKind(raw.kind) ? { kind: raw.kind } : {}),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
  };
}

function commit(
  id: string,
  change: (library: LayoutLibrary) => LayoutLibrary | null
): Promise<void> {
  return queueLibraryWrite(async (library) => {
    const nextLibrary = change(library);
    if (!nextLibrary) return;
    suppress(id);
    useLibraryStore.getState().setLibrary(nextLibrary);
    await keepLibrary(
      nextLibrary,
      {
        from: library,
        change: (current) => change(current) ?? current,
        suppress: () => suppress(id),
      },
      `folder ${id}`
    );
  });
}

export const folderAdapter: FolderAdapter = {
  list(): Promise<SyncableItem<LayoutFolderPayload>[]> {
    return Promise.resolve((useLibraryStore.getState().library.folders ?? []).map(toItem));
  },

  // The outbox is shared, so a push can be for a save of another tab that this
  // tab has not read yet.
  async get(id: string): Promise<SyncableItem<LayoutFolderPayload> | null> {
    const stored = findFolder(await loadLibraryAsync(), id);
    const own = findFolder(useLibraryStore.getState().library, id);
    const latest = stored && stored.modifiedAt > (own?.modifiedAt ?? 0) ? stored : own;
    return latest ? toItem(latest) : null;
  },

  async applyRemote(
    item: SyncableItem<LayoutFolderPayload>,
    onKeptLocal?: () => void
  ): Promise<void> {
    const payload = unwrap(item.payload);
    if (!payload) return;
    const kept = { local: false };
    await commit(item.id, (library) => {
      const folders = library.folders ?? [];
      const existing = folders.find((f) => f.id === item.id);
      kept.local = existing !== undefined && existing.modifiedAt > item.modifiedAt;
      if (kept.local) return null;
      // The server checks the parent's shape, not its place: a parent that is
      // this folder or sits below it would close a loop and hide the subtree,
      // so it lands at the root instead.
      const parentId = wouldLoop(library, item.id, payload.parentId) ? null : payload.parentId;
      // Before schema 2 the server stored folders without a kind, so an older
      // copy's missing kind says nothing about this device's.
      const kind =
        payload.kind ??
        ((item.schemaVersion ?? 1) < FOLDER_SCHEMA_VERSION ? existing?.kind : undefined);
      const folder: LayoutFolder = {
        id: item.id,
        name: payload.name,
        parentId,
        ...(payload.color !== undefined ? { color: payload.color } : {}),
        ...(kind !== undefined ? { kind } : {}),
        createdAt: existing?.createdAt ?? (payload.createdAt || item.modifiedAt),
        modifiedAt: item.modifiedAt,
      };
      const nextFolders = existing
        ? folders.map((f) => (f.id === item.id ? folder : f))
        : [...folders, folder];
      return { ...library, folders: nextFolders };
    });
    if (kept.local) {
      onKeptLocal?.();
      return;
    }
    forgetUnmadeDelete(item.id, item.modifiedAt);
  },

  // The deleting device lifted the folder's layouts and subfolders to its
  // parent and pushed them; the same lift here, with timestamps untouched so
  // nothing echoes back, shows that result before those envelopes arrive.
  async applyRemoteDelete(id: string): Promise<void> {
    await commit(id, (library) => {
      const folder = library.folders?.find((f) => f.id === id);
      if (!folder) return null;
      noteUnmadeDelete(id, folder.modifiedAt);
      const lifted = liftContents(library, folder, null).library;
      return { ...lifted, folders: lifted.folders?.filter((f) => f.id !== id) };
    });
  },

  subscribe(listener: AdapterChangeListener): () => void {
    let prev = snapshot(useLibraryStore.getState().library);
    return useLibraryStore.subscribe((state, previous) => {
      const next = snapshot(state.library);
      const isNewList = previous.library.listId !== state.library.listId;
      for (const change of diff(prev, next)) {
        if (suppressed.has(change.id) || isStoredSave(change)) continue;
        if (
          change.kind === 'delete' &&
          (isNewList || isUnmadeDelete(change.id, prev.get(change.id)))
        )
          continue;
        listener(change);
      }
      prev = next;
    });
  },
};

function findFolder(library: LayoutLibrary | null, id: string): LayoutFolder | undefined {
  return library?.folders?.find((folder) => folder.id === id);
}

function snapshot(library: LayoutLibrary): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of library.folders ?? []) out.set(f.id, f.modifiedAt);
  return out;
}

function diff(prev: Map<string, number>, next: Map<string, number>): AdapterChange[] {
  const changes: AdapterChange[] = [];
  for (const [id, modifiedAt] of next) {
    if (prev.get(id) !== modifiedAt) changes.push({ kind: 'put', id, modifiedAt });
  }
  for (const [id, modifiedAt] of prev) {
    if (!next.has(id)) changes.push(deleteChange(id, modifiedAt));
  }
  return changes;
}
