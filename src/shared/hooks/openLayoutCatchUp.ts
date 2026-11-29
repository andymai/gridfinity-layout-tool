import {
  noteStoredCopy,
  notePulledCopy,
  queueLibraryWrite,
  storedCopyOf,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useSelectionStore,
  useSharedPreviewStore,
} from '@/core/store';
import { asImported } from '@/core/store/layout/coreActions';
import { pruneSelection } from '@/core/store/selectionPrune';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import {
  createSnapshot,
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
} from '@/core/storage';
import { isRealLayoutId } from '@/core/constants';
import { err, isOk, OK, storageNotFound, storageUnavailable } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import type { Layout, LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { resolveCollabMode } from './useCollabMode';

/**
 * What a catch-up did about the stored library:
 * - `current`: storage holds the save that the open layout starts from.
 * - `adopted`: storage holds another save, and the open layout goes on from it.
 * - `reloaded`: the open layout had no unsaved edits, and is now the stored copy.
 * - `conflict`: the open layout has unsaved edits. Nothing changed, and the
 *   conflict waits for the user.
 */
export type CatchUp = 'current' | 'adopted' | 'reloaded' | 'conflict';

function entryOf(library: LayoutLibrary, id: string): LayoutEntry | undefined {
  return library.entries.find((entry) => entry.id === id);
}

// Copies compare as the store holds them, so a tab that opens a layout and
// saves it again without an edit counts as no change.
function sameLayout(a: Layout, b: Layout): boolean {
  const left = asImported(a);
  const right = asImported(b);
  return left.name === right.name && layoutRevision(left) === layoutRevision(right);
}

// The room keeps every tab of a collab session on one copy, and each of them
// saves what the room holds.
function inCollabSession(entry: LayoutEntry): boolean {
  const { sharedPreview } = useSharedPreviewStore.getState();
  return resolveCollabMode(sharedPreview, entry.cloudShare).isCollaborative;
}

/**
 * Puts the stored library in the store. The open layout stays this tab's
 * choice, and `keep` replaces the stored entry of its layout.
 */
function takeLibrary(stored: LayoutLibrary, keep?: LayoutEntry): void {
  const { library, setLibrary } = useLibraryStore.getState();
  const entries = keep
    ? stored.entries.map((entry) => (entry.id === keep.id ? keep : entry))
    : stored.entries;
  setLibrary({ ...stored, entries, activeLayoutId: library.activeLayoutId });
}

/**
 * Replaces the open layout with the copy another tab saved. The undo history
 * goes too: each step holds a copy from before that save, and an undo would
 * write it back over the other tab's changes.
 */
function reloadOpenLayout(id: LayoutId, stored: Layout, modifiedAt: number): void {
  useLayoutStore.getState().importLayout(stored, id, 'remote');
  // Storage already holds this copy, so the autosave does not write it again.
  notePulledCopy(id, modifiedAt, useLayoutStore.getState().layout);
  useHistoryStore.getState().clear();
  const selection = useSelectionStore.getState();
  const pruned = pruneSelection(useLayoutStore.getState().layout, selection);
  if (Object.keys(pruned).length > 0) selection.restoreSelection(pruned);
}

/**
 * Brings the open layout up to `stored`, the library that storage holds, after
 * another tab saved. Call it inside a library queue turn.
 */
export async function catchUpOpenLayout(stored: LayoutLibrary | null): Promise<CatchUp> {
  if (!stored) return 'current';
  const { activeLayoutId } = useLayoutStore.getState();
  const own = isRealLayoutId(activeLayoutId)
    ? entryOf(useLibraryStore.getState().library, activeLayoutId)
    : undefined;
  const theirs = own && entryOf(stored, own.id);
  if (!own || !theirs || own.modifiedAt === theirs.modifiedAt) {
    takeLibrary(stored);
    return 'current';
  }

  const id = own.id;
  const saved = await loadLayoutAsync(id);
  const { activeLayoutId: openId, layout: open } = useLayoutStore.getState();
  if (openId !== id) {
    takeLibrary(stored);
    return 'current';
  }

  const base = storedCopyOf(id);
  const conflict = useLayoutConflictStore.getState();
  if (saved && sameLayout(open, saved)) {
    noteStoredCopy(id, open);
    takeLibrary(stored);
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  // An unreadable stored copy gives this tab's copy nothing to lose to.
  if (!saved || inCollabSession(theirs) || (base && sameLayout(base, saved))) {
    takeLibrary(stored);
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  if (open === base) {
    reloadOpenLayout(id, saved, theirs.modifiedAt);
    takeLibrary(stored);
    return 'reloaded';
  }
  takeLibrary(stored, own);
  conflict.raise(id);
  return 'conflict';
}

/** Loads the stored library in a library queue turn and catches up to it. */
export function queueCatchUp(): Promise<CatchUp> {
  return queueLibraryWrite(async () => catchUpOpenLayout(await loadLibraryAsync()));
}

/**
 * Runs `save` again after a catch-up, when it found a later save of the open
 * layout in storage. Call it inside a library queue turn.
 */
export async function saveAfterCatchUp<T>(
  save: () => Promise<Result<T, StorageError>>
): Promise<Result<T, StorageError>> {
  const first = await save();
  if (isOk(first) || first.error.code !== 'STORAGE_NEWER_COPY') return first;
  const caught = await catchUpOpenLayout(await loadLibraryAsync());
  return caught === 'conflict' ? first : save();
}

async function keepAside(
  id: string,
  layout: Layout,
  label: string
): Promise<Result<Unit, StorageError>> {
  try {
    await createSnapshot(id, layout, label);
    return OK;
  } catch (error: unknown) {
    return err(storageUnavailable('indexedDB', error));
  }
}

type Resolution = 'theirs' | 'mine';

/**
 * Ends the conflict on the open layout. `theirs` opens the copy another tab
 * saved, and `mine` lets the next save write this tab's copy over it. Either
 * way, the copy that is not kept goes to a snapshot labelled `label` first.
 */
export function resolveLayoutConflict(
  resolution: Resolution,
  label: string
): Promise<Result<Unit, StorageError>> {
  return queueLibraryWrite(async () => {
    const conflict = useLayoutConflictStore.getState();
    const { activeLayoutId: id, layout: open } = useLayoutStore.getState();
    if (conflict.layoutId === null || conflict.layoutId !== id) {
      conflict.clear();
      return OK;
    }

    const [stored, saved] = await Promise.all([loadLibraryAsync(), loadLayoutAsync(id)]);
    const theirs = stored && entryOf(stored, id);
    if (!stored || !theirs || !saved) return err(storageNotFound(getLayoutStorageKey(id)));

    const kept = await keepAside(id, resolution === 'theirs' ? open : saved, label);
    if (!isOk(kept)) return kept;
    if (resolution === 'theirs') reloadOpenLayout(id, saved, theirs.modifiedAt);
    takeLibrary(stored);
    conflict.clear();
    return OK;
  });
}

/**
 * Keeps a copy of a layout that is no longer open, when another tab saved the
 * layout before this copy could be.
 */
export function keepClosedCopyAside(
  id: string,
  layout: Layout,
  label: string
): Promise<Result<Unit, StorageError>> {
  if (storedCopyOf(id) === layout) return Promise.resolve(OK);
  return keepAside(id, layout, label);
}
