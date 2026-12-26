import { isErr, isOk, ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { announceSavedDesign } from '@/features/bin-designer/storage/announceDesign';
import {
  loadDesign,
  replaceDesignParams,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { holdUnsavedEdit, takeUnsavedEdit, trackDesignWrite } from './designSaveGate';

const MAX_READS = 3;

/**
 * Stores the size that another page just gave the bin design that the closed
 * designer holds. `useAutoSave` runs only on the designer page, and a designer
 * that opens takes what the store holds as stored. `before` is what the store
 * held before that change. `canResize` judges a newer version from another tab
 * or a sync. Resolves false when the size was not stored.
 */
export function saveClosedDesigner(
  before: BinParams,
  canResize: (stored: BinParams) => boolean
): Promise<boolean> {
  const { currentDesignId, itemKind } = useDesignerStore.getState();
  if (currentDesignId === null || itemKind !== 'bin') return Promise.resolve(false);
  const saving = saveSize(toDesignId(currentDesignId), before, canResize);
  trackDesignWrite(saving);
  return saving;
}

async function saveSize(
  id: DesignId,
  before: BinParams,
  canResize: (stored: BinParams) => boolean
): Promise<boolean> {
  const { params, exportFileNameConfig: config } = useDesignerStore.getState();
  const written = await writeSize(id, before, canResize);
  if (isErr(written)) {
    // A deleted design has nowhere to go; any other edit waits for the next designer.
    if (written.error.code !== 'STORAGE_NOT_FOUND') {
      holdUnsavedEdit({ designId: id, params, config });
    }
    return false;
  }
  if (written.value === null) return false;
  announceSavedDesign(written.value);
  return true;
}

/** The size can be part of the name. A name typed while the write landed stays. */
function showStoredName({ id, name }: SavedDesign, shown: string): void {
  const editor = useDesignerStore.getState();
  if (editor.currentDesignId === id && editor.designName === shown) editor.setDesignName(name);
}

/** Ok(null): the editor went to another design, or the stored version cannot take the size. */
async function writeSize(
  id: DesignId,
  before: BinParams,
  canResize: (stored: BinParams) => boolean
): Promise<Result<SavedDesign | null, StorageError>> {
  const held = takeUnsavedEdit();
  if (held?.designId === id && held.params === before) {
    const { params, designName } = useDesignerStore.getState();
    const written = await updateDesignParams(id, params, undefined, held.config);
    if (isOk(written)) showStoredName(written.value, designName);
    return written;
  }

  let expected = migrateParams(before);
  for (let read = 0; read <= MAX_READS; read += 1) {
    const editor = useDesignerStore.getState();
    if (editor.currentDesignId !== id) return ok(null);
    const written = await replaceDesignParams(id, expected, editor.params);
    if (isErr(written)) return written;
    if (written.value !== null) {
      showStoredName(written.value.saved, editor.designName);
      for (const variant of written.value.variants) announceSavedDesign(variant);
      return ok(written.value.saved);
    }
    // Another tab or a sync stored a newer version, so the size goes onto that one.
    const newer = await loadDesign(id);
    if (!isOk(newer)) return newer;
    const now = useDesignerStore.getState();
    if (now.currentDesignId !== id || newer.value.params === undefined) return ok(null);
    const { width, depth, height } = now.params;
    now.restoreVersion({ name: newer.value.name, params: newer.value.params });
    if (!canResize(newer.value.params)) return ok(null);
    now.setParams({ width, depth, height });
    expected = newer.value.params;
  }
  return ok(null);
}
