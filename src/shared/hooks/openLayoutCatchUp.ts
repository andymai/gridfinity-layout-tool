import {
  followsRoom,
  isStoredCopy,
  leaveWithinWrite,
  noteReloadedCopy,
  noteStoredCopy,
  queueLibraryWrite,
  readOpenLayout,
  storedCopyOf,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useSelectionStore,
  useSnapshotStore,
  useToastStore,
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
  const conflict = useLayoutConflictStore.getState();
  // Another tab deleted the layout while edits here waited on the dialog. The
  // entry stays, so the next save writes the layout and the edits back.
  if (own && !theirs && conflict.layoutId === own.id) {
    takeLibrary(stored, { keep: own });
    conflict.clear();
    return 'adopted';
  }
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
  // This tab named the entry itself, and an undo can have taken that name back since.
  const isOwnName = own.name === theirs.name && base !== undefined && base.name !== theirs.name;
  const saved = document && (isOwnName ? document : withListedName(document, theirs));
  const isListRename = saved !== document;
  if (saved && sameLayout(open, saved)) {
    if (!isListRename) noteStoredCopy(id, open);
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
    !entryOf(library, activeLayoutId ?? '')
  );
};

/**
 * `leaveWithinWrite` for a switch that nothing but a failed save may stop. The
 * edits of an open conflict stay out of the save, because `useCrossTabSync` keeps
 * them in a snapshot. A layout that another tab deleted is not saved either, and
 * nothing keeps an edit of it.
 */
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
