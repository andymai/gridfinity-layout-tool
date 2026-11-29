import { isRealLayoutId } from '@/core/constants';
import { err, isErr, OK, storageNotSaved } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import { saveLayoutWithMetadata } from '@/core/storage';
import type { Layout, LayoutId } from '@/core/types';
import { useLayoutStore } from './layout';
import { useLibraryStore } from './library';
import { queueLibraryWrite } from './libraryWrites';

/** The open layout as one read saw it. */
export interface OpenLayoutRead {
  readonly id: LayoutId | null;
  readonly layout: Layout;
  /** Higher for a later read, so it orders two copies of one layout. */
  readonly readAt: number;
  /** `Date.now()` at the read: the clock that sync's `modifiedAt` uses. */
  readonly readTime: number;
  /**
   * The library entry's `modifiedAt` at the read: the stored save that this
   * copy starts from. It stays right after the layout closes, when the entry
   * can move on to another tab's save.
   */
  readonly base: number | null;
}

interface PulledCopy {
  readonly modifiedAt: number;
  /** The `readAt` of the last read before the pull landed. */
  readonly afterRead: number;
  /** The open layout that the pull put in the store, while storage still holds it. */
  readonly layout: Layout | null;
}

let reads = 0;
const newestSavedRead = new Map<string, number>();
const newestPull = new Map<string, PulledCopy>();
// The copy of each layout that storage holds, as far as this tab knows: the
// copy it opened, the newest copy it saved, or a copy another writer saved.
const storedCopies = new Map<string, Layout>();
let roomLayoutId: string | null = null;

export function readOpenLayout(): OpenLayoutRead {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const entry = useLibraryStore
    .getState()
    .library.entries.find((candidate) => candidate.id === activeLayoutId);
  reads += 1;
  return {
    id: activeLayoutId,
    layout,
    readAt: reads,
    readTime: Date.now(),
    base: entry?.modifiedAt ?? null,
  };
}

/**
 * Records a successful save of `read`. Every save of the open layout records
 * itself, so a save that waited in the queue can tell that a newer copy of its
 * layout is already in storage.
 */
export function noteOpenLayoutSaved(read: OpenLayoutRead): void {
  if (read.id === null) return;
  if ((newestSavedRead.get(read.id) ?? 0) < read.readAt) {
    newestSavedRead.set(read.id, read.readAt);
    storedCopies.set(read.id, read.layout);
  }
}

/** Records `layout` as the copy of layout `id` that storage holds. */
export function noteStoredCopy(id: string, layout: Layout): void {
  storedCopies.set(id, layout);
}

/** The copy of layout `id` that storage holds, as far as this tab knows. */
export function storedCopyOf(id: string): Layout | undefined {
  return storedCopies.get(id);
}

/** Records the layout that a joined collab room holds, or `null` after the room closes. */
export function noteRoomLayout(id: string | null): void {
  roomLayoutId = id;
}

/**
 * Whether a joined collab room holds layout `id`. The room sends each change
 * to every tab in it, so those tabs hold one copy whatever storage holds.
 */
export function followsRoom(id: string): boolean {
  return roomLayoutId === id;
}

/**
 * Call before a write of `read`. A save that fails can still leave its copy in
 * storage, so from here on storage may not hold the pulled copy, and a return
 * to it (an undo) must be written.
 */
export function noteOpenLayoutWrite(read: OpenLayoutRead): void {
  if (read.id === null) return;
  const pull = newestPull.get(read.id);
  if (pull?.layout && pull.layout !== read.layout) {
    newestPull.set(read.id, { ...pull, layout: null });
  }
}

/**
 * Records a copy that sync pulled into storage, with its `modifiedAt`, and the
 * open layout that the pull put in the store when that layout is open.
 */
export function notePulledCopy(id: string, modifiedAt: number, layout: Layout | null = null): void {
  newestPull.set(id, { modifiedAt, afterRead: reads, layout });
  if (layout) storedCopies.set(id, layout);
  else storedCopies.delete(id);
}

/**
 * Records a copy that another tab saved and this tab put in the store as the
 * open layout. The tab had no unsaved edits, so every earlier read holds
 * nothing that this copy lacks, and `savedLaterCopy` drops all of them.
 */
export function noteReloadedCopy(id: string, layout: Layout): void {
  notePulledCopy(id, Number.POSITIVE_INFINITY, layout);
}

/**
 * The `modifiedAt` of the stored save that a write of `read` goes over: the
 * save it read, or a copy that sync pulled after it, which `savedLaterCopy`
 * weighs against the read by sync's rule.
 */
export function baseOf(read: OpenLayoutRead): number | null {
  if (read.id === null) return read.base;
  const pull = newestPull.get(read.id);
  return pull && read.readAt <= pull.afterRead ? pull.modifiedAt : read.base;
}

/**
 * Whether `read` is the unedited copy that sync pulled into storage. A save of
 * it would stamp this device's clock over the pulled `modifiedAt` and send the
 * same layout back to the cloud.
 */
export function isPulledCopy(read: OpenLayoutRead): boolean {
  if (read.id === null) return false;
  const pulled = newestPull.get(read.id)?.layout;
  return pulled !== undefined && pulled !== null && pulled === read.layout;
}

/**
 * Whether storage holds a newer copy of the layout than `read`: a later local
 * read, or a pulled copy that is newer by sync's rule. Sync pulls only a copy
 * whose `modifiedAt` is greater than the local one, so an equal time keeps the
 * local copy. A read after the pull started from the pulled copy, so the pull
 * does not count against it.
 */
export function savedLaterCopy(read: OpenLayoutRead): boolean {
  if (read.id === null) return false;
  if ((newestSavedRead.get(read.id) ?? 0) > read.readAt) return true;
  const pull = newestPull.get(read.id);
  return pull !== undefined && read.readAt <= pull.afterRead && pull.modifiedAt > read.readTime;
}

/** Saves the open layout as it is when the queue reaches this write. */
export function saveOpenLayout(): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite(async (library) => {
    const open = readOpenLayout();
    if (!isRealLayoutId(open.id)) return OK;
    noteOpenLayoutWrite(open);
    const saved = await saveLayoutWithMetadata(open.id, open.layout, library);
    if (isErr(saved)) return saved;
    noteOpenLayoutSaved(open);
    useLibraryStore.getState().setLibrary(saved.value.library);
    return OK;
  });
}

// An edit that lands while each save runs gets one more save; a layout that
// changes through all of them stays open, so no edit is lost.
const LEAVE_SAVES = 3;

/**
 * Saves the open layout, then calls `leave` to put another layout in the
 * editor. `leave` runs in the same task as the check that storage holds the
 * layout as the editor has it, so no edit falls between the two. A failed save
 * leaves the editor as it is. A shared preview, and an unedited copy that sync
 * pulled, have nothing to save.
 */
export function leaveOpenLayout(leave: () => void): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite(async (library) => {
    let current = library;
    for (let save = 0; save < LEAVE_SAVES; save++) {
      const open = readOpenLayout();
      // Storage already holds this copy, or a newer one: a save would stamp
      // this device's clock over a pulled copy and send it back to the cloud.
      if (!isRealLayoutId(open.id) || savedLaterCopy(open) || isPulledCopy(open)) {
        leave();
        return OK;
      }
      noteOpenLayoutWrite(open);
      const saved = await saveLayoutWithMetadata(open.id, open.layout, current);
      if (isErr(saved)) return saved;
      noteOpenLayoutSaved(open);
      current = saved.value.library;
      useLibraryStore.getState().setLibrary(current);
      const now = useLayoutStore.getState();
      if (now.activeLayoutId === open.id && now.layout === open.layout) {
        leave();
        return OK;
      }
    }
    return err(storageNotSaved());
  });
}
