import { err, isErr, isOk, map, ok, storageNotFound } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import {
  announceSavedDesign,
  registeredCopy,
} from '@/features/bin-designer/storage/announceDesign';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { isInALayout, isNewAndUntouched } from '@/features/bin-designer/utils/newBinUse';
import { newBinParams } from '@/features/bin-designer/utils/resetOpenBin';
import {
  buildDesignerUrl,
  dispatchSyntheticPopstate,
  isDesignerPath,
} from '@/shared/hooks/useDesignerRouting';
import { showErrorToast } from '@/shared/hooks/useResultToast';
import { isSameValue } from '@/shared/utils/isSameValue';
import { settleDesignSaves, takeUnsavedEditOf } from '@/features/bin-designer/hooks/designSaveGate';
import { deleteDesignToRestore, restoreDesign } from '../storage/deletedDesign';
import {
  listDesigns,
  loadDesign,
  saveDesign,
  setActiveDesignId,
  updateDesignName,
  updateDesignParams,
  updateVariantOverrides,
} from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign, removeRegistryEntry } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';

export type RestoreDesign = () => Promise<Result<SavedDesign, StorageError>>;

/**
 * Deletes a design at once and resolves to the call that brings it back, or to null when
 * {@link deleteDesignToRestore} keeps the design.
 */
export async function deleteWithRestore(
  id: DesignId,
  mayDelete: Parameters<typeof deleteDesignToRestore>[1],
  options?: Parameters<typeof deleteDesignToRestore>[2]
): Promise<Result<RestoreDesign | null, StorageError>> {
  const deleted = await deleteDesignToRestore(id, mayDelete, options);
  if (isErr(deleted)) return deleted;
  const copy = deleted.value;
  if (copy === null) return ok(null);
  removeRegistryEntry(id);
  return ok(async () => {
    const back = await restoreDesign(copy);
    if (isErr(back)) return back;
    const { variantOf, overrides = {} } = back.value;
    if (variantOf !== undefined) {
      const rebuilt = await updateVariantOverrides(id, overrides);
      // With no parent to follow, a variant keeps the params that it has.
      const orphaned =
        isErr(rebuilt) &&
        (rebuilt.error.code === 'STORAGE_NOT_FOUND' || rebuilt.error.code === 'STORAGE_CORRUPTED');
      if (isErr(rebuilt) && !orphaned) return rebuilt;
    }
    const current = await loadDesign(id);
    if (!isErr(current)) registerDesign(current.value);
    return isErr(current) ? back : current;
  });
}

const editor = () => {
  const { params, exportFileNameConfig, itemKind, envelope, structure, designName } =
    useDesignerStore.getState();
  return { params, exportFileNameConfig, itemKind, envelope, structure, designName };
};
type Editor = ReturnType<typeof editor>;

const withoutParams = ({ params: _, ...rest }: Editor): Omit<Editor, 'params'> => rest;

interface OpenedByDelete {
  readonly id: DesignId | null;
  readonly session: number;
  readonly isNew: boolean;
  readonly shown: Editor;
}

let openedByDelete: OpenedByDelete | null = null;

const isOpen = (id: DesignId): boolean => useDesignerStore.getState().currentDesignId === id;

function showsWhatDeleteOpened(): boolean {
  if (openedByDelete === null) return false;
  const { currentDesignId, designSession, history } = useDesignerStore.getState();
  return (
    (designSession === openedByDelete.session ||
      (currentDesignId !== null && currentDesignId === openedByDelete.id)) &&
    history.past.length === 0 &&
    history.future.length === 0 &&
    isSameValue(withoutParams(editor()), withoutParams(openedByDelete.shown))
  );
}

async function designToOpen(
  deleting: ReadonlySet<DesignId>
): Promise<Result<{ design: SavedDesign | null; isNew: boolean }, StorageError>> {
  const designs = await listDesigns();
  if (isErr(designs)) return designs;
  const next = designs.value.find(({ id }) => !deleting.has(id));
  if (next) return ok({ design: next, isNew: false });
  if (!isDesignerPath()) return ok({ design: null, isNew: true });
  const saved = await registeredCopy(
    saveDesign({
      name: 'Untitled Bin',
      params: newBinParams(),
      thumbnail: null,
      exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG },
    })
  );
  return map(saved, (design) => ({ design, isNew: true }));
}

async function discardNewBin(id: DesignId): Promise<void> {
  const removed = await deleteWithRestore(id, () => true);
  if (isErr(removed)) showErrorToast(removed.error);
}

function forgetOnceUsed(): void {
  const opened = openedByDelete;
  const stop = useDesignerStore.subscribe(() => {
    if (openedByDelete === opened && showsWhatDeleteOpened()) return;
    if (openedByDelete === opened) openedByDelete = null;
    stop();
  });
}

function followEdits(id: DesignId): { last: () => Editor; stop: () => void } {
  let last = editor();
  const stop = useDesignerStore.subscribe(() => {
    if (isOpen(id)) last = editor();
  });
  return { last: () => last, stop };
}

async function leaveDeleted(id: DesignId, deleting: ReadonlySet<DesignId>): Promise<void> {
  const next = await designToOpen(deleting);
  const design = isOk(next) ? next.value.design : null;
  if (!isOpen(id)) {
    if (design && isOk(next) && next.value.isNew) await discardNewBin(design.id);
    return;
  }
  const { loadDesign: open, newDesign } = useDesignerStore.getState();
  if (design) open(design);
  else newDesign('bin');
  setActiveDesignId(design?.id ?? null);
  if (isErr(next)) showErrorToast(next.error);
  if (!design && isDesignerPath()) {
    window.history.replaceState({ designId: null }, '', buildDesignerUrl());
    dispatchSyntheticPopstate();
  }
  openedByDelete = {
    id: design?.id ?? null,
    session: useDesignerStore.getState().designSession,
    isNew: isErr(next) || next.value.isNew,
    shown: editor(),
  };
  forgetOnceUsed();
}

async function storeLastEdit(
  back: SavedDesign,
  { params, exportFileNameConfig, itemKind, envelope, structure, designName: name }: Editor,
  isStored: boolean
): Promise<Result<SavedDesign, StorageError>> {
  const { id } = back;
  if (isStored && name === back.name) return ok(back);
  const renamed = await updateDesignName(id, name);
  if (isErr(renamed)) return renamed;
  if (!isStored) {
    const saved =
      itemKind === 'bin'
        ? await updateDesignParams(id, params, undefined, exportFileNameConfig)
        : await saveDesign({
            ...back,
            name,
            kind: itemKind,
            envelope: envelope ?? undefined,
            structure: structure ?? undefined,
          });
    if (isErr(saved)) return saved;
  }
  const current = await loadDesign(id);
  if (isErr(current)) return current;
  registerDesign(current.value);
  announceSavedDesign(current.value);
  return current;
}

async function unusedNewBin(): Promise<SavedDesign | null> {
  const { currentDesignId } = useDesignerStore.getState();
  if (currentDesignId === null || !openedByDelete?.isNew) return null;
  const loaded = await loadDesign(designId(currentDesignId));
  if (isErr(loaded) || !isNewAndUntouched(loaded.value)) return null;
  return (await isInALayout(loaded.value.id)) ? null : loaded.value;
}

async function openAgain(design: SavedDesign): Promise<void> {
  if (!showsWhatDeleteOpened()) return;
  const unused = await unusedNewBin();
  if (!showsWhatDeleteOpened()) return;
  openedByDelete = null;
  useDesignerStore.getState().loadDesign(design);
  setActiveDesignId(design.id);
  if (isDesignerPath()) {
    window.history.pushState({ designId: design.id }, '', buildDesignerUrl(design.id));
    dispatchSyntheticPopstate();
  }
  if (unused) await discardNewBin(unused.id);
}

export async function deleteDesignWithUndo(
  id: DesignId,
  deleting: ReadonlySet<DesignId> = new Set([id])
): Promise<Result<RestoreDesign, StorageError>> {
  if (!isOpen(id)) {
    const deleted = await deleteWithRestore(id, () => true, { evenWithVariants: true });
    if (isErr(deleted)) return deleted;
    return deleted.value === null ? err(storageNotFound(id)) : ok(deleted.value);
  }
  const edits = followEdits(id);
  try {
    return await deleteOpenDesign(id, deleting, edits.last);
  } finally {
    edits.stop();
  }
}

async function deleteOpenDesign(
  id: DesignId,
  deleting: ReadonlySet<DesignId>,
  lastEdit: () => Editor
): Promise<Result<RestoreDesign, StorageError>> {
  // A failure does not stop the delete, which can be how the person makes room.
  const isSettled = await settleDesignSaves();
  const stored = lastEdit();
  const deleted = await deleteWithRestore(id, () => true, { evenWithVariants: true });
  if (isErr(deleted)) return deleted;
  const restore = deleted.value;
  if (restore === null) return err(storageNotFound(id));
  const isHeld = takeUnsavedEditOf(id) !== null;
  await leaveDeleted(id, deleting);
  const last = lastEdit();
  const isStored = isSettled && !isHeld && isSameValue(last, stored);
  return ok(async () => {
    const back = await restore();
    if (isErr(back)) return back;
    const current = await storeLastEdit(back.value, last, isStored);
    if (isErr(current)) return current;
    await openAgain(current.value);
    return current;
  });
}
