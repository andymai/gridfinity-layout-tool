/**
 * Folder operations on the layout library, with persistence and user-facing
 * failure toasts. Every rule (name limits, cycles, what a delete lifts to the
 * parent) lives in `@/core/storage` as pure functions; this hook reads the
 * live library, applies one, stores the result and saves it.
 */

import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { setStoredLibrary, useLibraryStore } from '@/core/store/library';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { noteEntryTimeKept } from '@/core/store/openLayoutSaves';
import { inFolderOf } from '@/core/storage/libraryFolders';
import { useToastStore } from '@/core/store/toast';
import type { FolderKind, LayoutFolder, LayoutId, LayoutLibrary } from '@/core/types';
import { getUserMessage, isErr, ok } from '@/core/result';
import type { LayoutError, Result } from '@/core/result';
import {
  createFolder as createFolderIn,
  deleteFolder as deleteFolderIn,
  folderById,
  forgetUnmadeDelete,
  generateFolderId,
  moveFolder as moveFolderIn,
  renameFolder as renameFolderIn,
  changeStoredLibrary,
  setEntryFolder,
  setFolderKind as setFolderKindIn,
} from '@/core/storage';
import { useTranslation } from '@/i18n';

const EMPTY_FOLDERS: readonly LayoutFolder[] = [];

type Created = { library: LayoutLibrary; folder: LayoutFolder };

function createKinded(
  library: LayoutLibrary,
  name: string,
  parentId: string | null,
  kind: FolderKind | undefined,
  now: number,
  id: string
): Result<Created, LayoutError> {
  const made = folderById(library, id);
  if (made) return ok({ library, folder: made });
  const created = createFolderIn(library, name, parentId, now, id);
  if (kind === undefined || isErr(created)) return created;
  const { folder } = created.value;
  const kinded = setFolderKindIn(created.value.library, folder.id, kind, folder.createdAt);
  return isErr(kinded) ? kinded : ok({ library: kinded.value, folder: { ...folder, kind } });
}

function timesIn(library: LayoutLibrary): ReadonlyMap<string, number> {
  const items = [...library.entries, ...(library.folders ?? [])];
  return new Map(items.map(({ id, modifiedAt }) => [id, modifiedAt]));
}

interface Applied<T> {
  value: T;
  before: LayoutLibrary;
  openKept: boolean;
}

export function useLayoutFolders() {
  const t = useTranslation();
  const { folders, setLibrary } = useLibraryStore(
    useShallow((s) => ({ folders: s.library.folders ?? EMPTY_FOLDERS, setLibrary: s.setLibrary }))
  );
  const addToast = useToastStore((s) => s.addToast);

  const commit = useCallback(
    <T>(
      change: (library: LayoutLibrary) => Result<T, LayoutError>,
      pick: (value: T) => LayoutLibrary
    ): Promise<T | null> =>
      queueLibraryWrite(async (previous) => {
        const result = change(previous);
        if (isErr(result)) {
          addToast(getUserMessage(result.error), 'error');
          return null;
        }
        const next = pick(result.value);
        setLibrary(next);
        const { activeLayoutId } = useLayoutStore.getState();
        const timeOfOpen = (library: LayoutLibrary): number | undefined =>
          library.entries.find((entry) => entry.id === activeLayoutId)?.modifiedAt;
        const shown = timeOfOpen(next);
        const noteKept = (): void => {
          const kept = timeOfOpen(useLibraryStore.getState().library);
          if (activeLayoutId === null || shown === undefined || kept === undefined) return;
          if (kept !== shown) noteEntryTimeKept(activeLayoutId, shown, kept);
        };
        const run: { applied?: Applied<T> } = {};
        const saved = await changeStoredLibrary(previous, (current) => {
          const first = run.applied && pick(run.applied.value);
          // The connection can be lost after the commit, and the write then runs again.
          if (first && JSON.stringify(current) === JSON.stringify(first)) return ok(first);
          run.applied = undefined;
          const changed = change(current);
          if (isErr(changed)) return changed;
          const openKept = timeOfOpen(current) === timeOfOpen(previous);
          run.applied = { value: changed.value, before: current, openKept };
          return ok(pick(changed.value));
        });
        const { applied } = run;
        if (isErr(saved) || !applied) {
          if (useLibraryStore.getState().library === next) setLibrary(previous);
          noteKept();
          const refused = isErr(saved) && saved.error.kind === 'LayoutError';
          addToast(
            refused ? getUserMessage(saved.error) : t('layouts.folders.saveFailed'),
            'error'
          );
          return null;
        }
        const [before, written] = [timesIn(applied.before), timesIn(saved.value)];
        const ownOpen = previous.entries.find((entry) => entry.id === activeLayoutId);
        setStoredLibrary(
          applied.openKept || !ownOpen
            ? saved.value
            : {
                ...saved.value,
                entries: saved.value.entries.map((entry) =>
                  entry.id === ownOpen.id ? inFolderOf(ownOpen, entry) : entry
                ),
              },
          (id) => before.get(id) !== written.get(id)
        );
        noteKept();
        return applied.value;
      }),
    [addToast, setLibrary, t]
  );

  const createFolder = useCallback(
    async (
      name: string,
      parentId: string | null = null,
      kind?: FolderKind
    ): Promise<LayoutFolder | null> => {
      const [now, id] = [Date.now(), generateFolderId()];
      const created = await commit(
        (library) => createKinded(library, name, parentId, kind, now, id),
        (v) => v.library
      );
      return created?.folder ?? null;
    },
    [commit]
  );

  const renameFolder = useCallback(
    (id: string, name: string) => {
      const now = Date.now();
      return commit(
        (library) => renameFolderIn(library, id, name, now),
        (v) => v
      );
    },
    [commit]
  );

  const moveFolder = useCallback(
    (id: string, parentId: string | null) => {
      const now = Date.now();
      return commit(
        (library) => moveFolderIn(library, id, parentId, now),
        (v) => v
      );
    },
    [commit]
  );

  const deleteFolder = useCallback(
    (id: string) => {
      const now = Date.now();
      return commit(
        (library) => {
          if (!folderById(library, id)) return ok({ library, movedLayoutIds: [] });
          forgetUnmadeDelete(id);
          return deleteFolderIn(library, id, now);
        },
        (v) => v.library
      );
    },
    [commit]
  );

  const moveLayout = useCallback(
    (layoutId: LayoutId, folderId: string | null) => {
      const now = Date.now();
      return commit(
        (library) => setEntryFolder(library, layoutId, folderId, now),
        (v) => v
      );
    },
    [commit]
  );

  const setFolderKind = useCallback(
    (id: string, kind: FolderKind) => {
      const now = Date.now();
      return commit(
        (library) => setFolderKindIn(library, id, kind, now),
        (v) => v
      );
    },
    [commit]
  );

  return {
    folders,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    moveLayout,
    setFolderKind,
  };
}
