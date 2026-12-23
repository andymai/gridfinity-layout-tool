import { clearHereEnded, isAppDataCleared } from '@/core/storage/dataCleared';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import { emit as emitDesignerEvent } from '@/features/bin-designer/sync/designerEvents';
import { emit as announceVersion } from '@/features/bin-designer/sync/designVersionEvents';
import type { DesignVersion, SavedDesign } from '@/features/bin-designer/types';
import { isoStampAfter } from '@/shared/utils/editStamp';
import { DESIGNS_STORE, DESIGN_VERSIONS_STORE, getDb } from './designerDb';

/** All that a delete of a design removes from this device, as storage holds it. */
export interface DesignCopy {
  readonly design: SavedDesign;
  readonly versions: readonly DesignVersion[];
}

export async function copyDesignToRestore(id: DesignId): Promise<Result<DesignCopy, StorageError>> {
  try {
    const db = await getDb();
    const tx = db.transaction([DESIGNS_STORE, DESIGN_VERSIONS_STORE]);
    const [design, versions] = await Promise.all([
      tx.objectStore(DESIGNS_STORE).get(id) as Promise<SavedDesign | undefined>,
      tx.objectStore(DESIGN_VERSIONS_STORE).index('designId').getAll(id) as Promise<
        DesignVersion[]
      >,
      tx.done,
    ]);
    return design ? ok({ design, versions }) : err(storageNotFound(`Design '${id}' not found`));
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Puts a deleted design and its versions back under their own ids, stamped
 * after `deletedAt`: the account refuses a copy that is no newer than the
 * delete. `saveDesign` would count it as a new design and lose its creation
 * date. A design that is back already, from another tab or device, stays as it is.
 */
export async function restoreDesign(
  { design, versions }: DesignCopy,
  deletedAt: number
): Promise<Result<SavedDesign, StorageError>> {
  try {
    const db = await getDb();
    const updatedAt = isoStampAfter(new Date(deletedAt).toISOString());
    const back: SavedDesign = { ...design, updatedAt };
    await clearHereEnded();
    if (isAppDataCleared()) return ok(back);
    const tx = db.transaction([DESIGNS_STORE, DESIGN_VERSIONS_STORE], 'readwrite');
    const designs = tx.objectStore(DESIGNS_STORE);
    const held = (await designs.get(design.id)) as SavedDesign | undefined;
    if (held) {
      await tx.done;
      return ok(held);
    }
    const history = tx.objectStore(DESIGN_VERSIONS_STORE);
    await Promise.all([
      designs.put(back),
      ...versions.map((version) => history.put({ ...version, updatedAt })),
      tx.done,
    ]);
    emitDesignerEvent({ type: 'put', id: design.id, updatedAt });
    for (const { id } of versions) {
      announceVersion({ type: 'put', id, modifiedAt: Date.parse(updatedAt) });
    }
    return ok(back);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}
