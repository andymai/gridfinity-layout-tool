import {
  deletedOpenEntry,
  followsRoom,
  isOpenLayoutEdited,
  isOwnName,
  isStoredCopy,
  leaveWithinWrite,
  noteOpenLayoutDeleted,
  noteReloadedCopy,
  noteStoredCopy,
  noteStoredCopyDeleted,
  queueLibraryWrite,
  readOpenLayout,
  storedCopyOf,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useSelectionStore,
  useSnapshotStore,
  useToastStore,
  withDeletedOpenEntry,
} from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import { asImported } from '@/core/store/layout/coreActions';
import { pruneSelection } from '@/core/store/selectionPrune';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import {
  createSnapshot,
  getLayoutStorageKey,
  loadLayoutAsync,
  loadLibraryAsync,
  loadSnapshots,
  withHeldShares,
} from '@/core/storage';
import { CONSTRAINTS, isRealLayoutId } from '@/core/constants';
import { err, isOk, OK, storageNotFound, storageUnavailable } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import type { Layout, LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { generateUUID } from '@/shared/utils/uuid';
import { getStaticTranslation } from '@/i18n';

/**
 * What a catch-up did about the stored library:
 * - `current`: storage holds the save that the open layout starts from.
 * - `adopted`: storage holds another save, and the open layout goes on from it.
 * - `reloaded`: the open layout had no unsaved edits, and is now the stored copy.
 * - `conflict`: the open layout has unsaved edits. Nothing changed, and the
 *   conflict waits for the user.
 */
export type CatchUp = 'current' | 'adopted' | 'reloaded' | 'conflict';

const DELETED_TOAST_KEY = 'open-layout-deleted';
const KEPT_TOAST_KEY = 'open-layout-kept';

function entryOf(library: LayoutLibrary, id: string): LayoutEntry | undefined {
  return library.entries.find((entry) => entry.id === id);
}

const withoutFolderAndEmptyValues = (layout: Layout): Layout => ({
  ...layout,
  folderId: undefined,
  activeBaseplateId: layout.activeBaseplateId ?? undefined,
  bins: layout.bins.map((bin) => ({
    ...bin,
    locked: bin.locked || undefined,
    printed: bin.printed || undefined,
    halfTurned: bin.halfTurned || undefined,
    customProperties:
      Object.keys(bin.customProperties ?? {}).length > 0 ? bin.customProperties : undefined,
  })),
});

// Copies compare as the store holds them, so a tab that opens a layout and
// saves it again without an edit counts as no change.
export function sameLayout(a: Layout, b: Layout): boolean {
  const left = withoutFolderAndEmptyValues(asImported(a));
  const right = withoutFolderAndEmptyValues(asImported(b));
  return left.name === right.name && layoutRevision(left) === layoutRevision(right);
}

const withName = (layout: Layout, name: string): Layout =>
  layout.name === name ? layout : { ...layout, name };

function withListedName(document: Layout, { name }: LayoutEntry): Layout {
  const isListed = document.name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH) === name;
  return isListed || !name ? document : withName(document, name);
}

function renameOpenCopies(from: string, to: string, isUnedited: boolean): void {
  const rename = (layout: Layout): Layout => (layout.name === from ? withName(layout, to) : layout);
  const renameStep = (step: HistoryEntry): HistoryEntry => ({
    ...step,
    layout: rename(step.layout),
  });
  useLayoutStore.setState(({ layout, lastEditSource }) => ({
    layout: rename(layout),
    lastEditSource: isUnedited ? 'remote' : lastEditSource,
  }));
  useHistoryStore.setState(({ past, future }) => ({
    past: past.map(renameStep),
    future: future.map(renameStep),
  }));
}

/**
 * Puts the stored library in the store. The open layout stays this tab's
 * choice, and `keep` replaces the stored entry of its layout, or goes back in
 * when another tab deleted it. Sync reports none of it but `mine`, a layout that
 * this tab can have saved itself.
 */
function takeLibrary(
  read: LayoutLibrary,
  { keep, mine }: { keep?: LayoutEntry; mine?: LayoutId } = {}
): void {
  const stored = withHeldShares(read);
  const { library } = useLibraryStore.getState();
  let entries = stored.entries;
  if (keep) {
    entries = stored.entries.some((entry) => entry.id === keep.id)
      ? stored.entries.map((entry) => (entry.id === keep.id ? keep : entry))
      : [...stored.entries, keep];
  }
  setStoredLibrary(
    { ...stored, entries, activeLayoutId: library.activeLayoutId },
    (id) => id === mine
  );
}

/**
 * Replaces the open layout with the copy another tab saved. The undo history
 * goes too: each step holds a copy from before that save, and an undo would
 * write it back over the other tab's changes.
 */
function reloadOpenLayout(id: LayoutId, stored: Layout): void {
  useLayoutStore.getState().importLayout(stored, id, 'remote');
  // Storage already holds this copy, so the autosave does not write it again.
  noteReloadedCopy(id, useLayoutStore.getState().layout);
  useHistoryStore.getState().clear();
  const selection = useSelectionStore.getState();
  const pruned = pruneSelection(useLayoutStore.getState().layout, selection);
  if (Object.keys(pruned).length > 0) selection.restoreSelection(pruned);
}

function dismissToasts(...keys: string[]): void {
  const { toasts, removeToast } = useToastStore.getState();
  for (const { key, id } of toasts) if (key !== undefined && keys.includes(key)) removeToast(id);
}

export function dismissDeletedToasts(): void {
  dismissToasts(DELETED_TOAST_KEY, KEPT_TOAST_KEY);
}

function tellOpenLayoutDeleted(isKept: boolean): void {
  const { name } = useLayoutStore.getState().layout;
  dismissDeletedToasts();
  useToastStore.getState().addToast({
    message: isKept
      ? getStaticTranslation('layoutConflict.deletedKept', { name })
      : getStaticTranslation('layoutConflict.deleted', { name }),
    type: 'info',
    duration: 0,
    key: isKept ? KEPT_TOAST_KEY : DELETED_TOAST_KEY,
  });
}

/**
 * Brings the open layout up to `stored`, the library that storage holds, after
 * another tab saved. Call it inside a library queue turn.
 */
export async function catchUpOpenLayout(stored: LayoutLibrary | null): Promise<CatchUp> {
  if (!stored) return 'current';
  const { activeLayoutId } = useLayoutStore.getState();
  const { library } = useLibraryStore.getState();
  const listed = isRealLayoutId(activeLayoutId) ? entryOf(library, activeLayoutId) : undefined;
  const own = listed ?? deletedOpenEntry();
  const theirs = own && entryOf(stored, own.id);
  const conflict = useLayoutConflictStore.getState();
  if (own && !theirs) {
    const isWaiting = conflict.layoutId === own.id;
    const isEdited = isWaiting || isOpenLayoutEdited();
    noteOpenLayoutDeleted(isEdited ? null : own);
    if (isEdited) noteStoredCopyDeleted(own.id);
    takeLibrary(stored, { keep: isEdited ? own : undefined });
    if (listed && stored.listId === library.listId) tellOpenLayoutDeleted(isEdited);
    if (isWaiting) conflict.clear();
    return isEdited ? 'adopted' : 'current';
  }
  noteOpenLayoutDeleted(null);
  dismissToasts(DELETED_TOAST_KEY);
  if (!own || !theirs || own.modifiedAt === theirs.modifiedAt) {
    takeLibrary(stored);
    return 'current';
  }

  const id = own.id;
  // A write of this tab that ended in an error can still have reached storage.
  // Once the stored copy counts as the open one, no later save would send it.
  const mine = isStoredCopy(readOpenLayout()) ? undefined : id;
  const document = await loadLayoutAsync(id);
  const { activeLayoutId: openId, layout: open } = useLayoutStore.getState();
  if (openId !== id) {
    takeLibrary(stored, { mine });
    return 'current';
  }

  const base = storedCopyOf(id) ?? (document && sameLayout(open, document) ? open : undefined);
  const isOwnRename = base !== undefined && base.name !== theirs.name && isOwnName(id, theirs.name);
  const asListed = document && withListedName(document, theirs);
  const saved = isOwnRename ? document : asListed;
  const isListRename = saved !== document;
  if (saved && sameLayout(open, saved)) {
    if (asListed === document) noteStoredCopy(id, open);
    takeLibrary(stored, { mine });
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  // An unreadable stored copy gives this tab's copy nothing to lose to.
  if (!saved || followsRoom(id) || (base && sameLayout(base, saved))) {
    takeLibrary(stored);
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  const renamedBase = base && withName(base, saved.name);
  const isNamedHere = open.name !== base?.name;
  if (isOwnRename && !isNamedHere && renamedBase && sameLayout(renamedBase, saved)) {
    noteStoredCopy(id, renamedBase);
    takeLibrary(stored);
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  // Without the list, it can be a return to the name that the document still has.
  const takesName = isListRename
    ? !isNamedHere || conflict.layoutId !== id
    : !isNamedHere && open !== base;
  if (takesName && base && renamedBase && sameLayout(renamedBase, saved)) {
    const isUnedited = open === base;
    renameOpenCopies(base.name, saved.name, isUnedited);
    noteStoredCopy(id, isUnedited ? useLayoutStore.getState().layout : renamedBase);
    takeLibrary(stored, { mine: isUnedited ? mine : undefined });
    if (conflict.layoutId === id) conflict.clear();
    return 'adopted';
  }
  if (open === base || (renamedBase && sameLayout(open, renamedBase))) {
    reloadOpenLayout(id, saved);
    takeLibrary(stored, { mine });
    return 'reloaded';
  }
  takeLibrary(stored, { keep: own });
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

const hasNothingToSave = (library: LayoutLibrary): boolean => {
  const { activeLayoutId } = useLayoutStore.getState();
  return (
    useLayoutConflictStore.getState().layoutId === activeLayoutId ||
    !entryOf(withDeletedOpenEntry(library), activeLayoutId ?? '')
  );
};

export async function leaveAfterCatchUp(
  library: LayoutLibrary,
  leave: () => void
): Promise<Result<Unit, StorageError>> {
  if (hasNothingToSave(library)) {
    leave();
    return OK;
  }
  const left = await leaveWithinWrite(library, leave);
  if (isOk(left) || left.error.code !== 'STORAGE_NEWER_COPY') return left;
  await catchUpOpenLayout(await loadLibraryAsync());
  const caughtUp = useLibraryStore.getState().library;
  if (hasNothingToSave(caughtUp)) {
    leave();
    return OK;
  }
  return leaveWithinWrite(caughtUp, leave);
}

async function keepAside(
  id: string,
  layout: Layout,
  label: string
): Promise<Result<Unit, StorageError>> {
  try {
    await createSnapshot(id, layout, label);
  } catch (error: unknown) {
    return err(storageUnavailable('indexedDB', error));
  }
  // History loads its list when the open layout changes, and here it does not.
  const snapshots = await loadSnapshots(id).catch(() => null);
  if (snapshots && useLayoutStore.getState().activeLayoutId === id) {
    useSnapshotStore.setState({ snapshots });
  }
  return OK;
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

    const [stored, document] = await Promise.all([loadLibraryAsync(), loadLayoutAsync(id)]);
    if (!stored) return err(storageNotFound(getLayoutStorageKey(id)));
    const theirs = entryOf(stored, id);
    const saved = theirs && document && withListedName(document, theirs);
    if (!saved) {
      // Another tab deleted the layout: only this tab's copy is left to keep.
      const own = entryOf(useLibraryStore.getState().library, id);
      noteStoredCopyDeleted(id);
      takeLibrary(stored, { keep: own });
      conflict.clear();
      return OK;
    }

    const kept = await keepAside(id, resolution === 'theirs' ? open : saved, label);
    if (!isOk(kept)) return kept;
    if (resolution === 'theirs') reloadOpenLayout(id, saved);
    // Here too, the stored copy can be a save of this tab that ended in an error.
    takeLibrary(stored, { mine: resolution === 'theirs' ? id : undefined });
    conflict.clear();
    return OK;
  });
}

// A layout that closes during a save or a conflict can bring one copy here twice.
const copiesInHistory = new WeakMap<Layout, Promise<Result<Unit, StorageError>>>();
// By copy and not by layout: two copies of one layout can wait at once.
const failureToastKeys = new WeakMap<Layout, string>();

function dismissFailureToast(layout: Layout): void {
  const key = failureToastKeys.get(layout);
  if (key === undefined) return;
  const { toasts, removeToast } = useToastStore.getState();
  for (const toast of toasts) if (toast.key === key) removeToast(toast.id);
}

/** Keeps a copy of layout `id` that no save can write any more in a snapshot. */
export async function keepInHistory(
  id: LayoutId,
  layout: Layout
): Promise<Result<Unit, StorageError>> {
  if (storedCopyOf(id) !== layout) {
    const earlier = copiesInHistory.get(layout);
    if (!earlier || !isOk(await earlier)) {
      const keeping = keepAside(id, layout, getStaticTranslation('layoutConflict.snapshotLabel'));
      copiesInHistory.set(layout, keeping);
      const kept = await keeping;
      if (!isOk(kept)) return kept;
    }
  }
  dismissFailureToast(layout);
  return OK;
}

export async function keepPulledOverEdit(
  id: LayoutId,
  shown: Layout,
  base: Layout | undefined,
  pulled: Layout
): Promise<void> {
  if (!base || shown === base || sameLayout(shown, base) || sameLayout(shown, pulled)) return;
  await keepClosedCopyAside(id, shown);
}

export async function keepClosedCopyAside(id: LayoutId, layout: Layout): Promise<void> {
  if (isOk(await keepInHistory(id, layout))) return;
  const key = failureToastKeys.get(layout) ?? `layout-kept-aside-failed:${generateUUID()}`;
  failureToastKeys.set(layout, key);
  useToastStore.getState().addToast({
    message: getStaticTranslation('layoutConflict.keptAsideFailed', { name: layout.name }),
    type: 'error',
    duration: 0,
    key,
    action: {
      label: getStaticTranslation('error.tryAgain'),
      onClick: () => keepClosedCopyAside(id, layout),
    },
  });
}
