import { clearHereEnded, isAppDataCleared } from '@/core/storage/dataCleared';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import { emit as emitDesignerEvent } from '@/features/bin-designer/sync/designerEvents';
import { emit as announceVersion } from '@/features/bin-designer/sync/designVersionEvents';
import type { DesignVersion, SavedDesign } from '@/features/bin-designer/types';
import { announceVersionDelete } from '@/features/bin-designer/storage/DesignVersionService';
import { forgetUnsaved } from '@/shared/pwa/saveBeforeReload';
import { isoStampAfter, stampForRestore } from '@/shared/utils/editStamp';
import { DESIGNS_STORE, DESIGN_VERSIONS_STORE, getDb } from './designerDb';
import { settleSavesOf } from './DesignerStorage';
import { holdMeshFiles } from './designMeshFiles';

/** All that a delete of a design removes from this device, as storage holds it. */
export interface DesignCopy {
  readonly design: SavedDesign;
  readonly versions: readonly DesignVersion[];
  readonly deletedAt: number;
}

/**
 * Deletes a design with its versions, and keeps the copy that {@link restoreDesign}
 * puts back. `stays` gets the stored design in the transaction that deletes, so a
 * save from another tab cannot land between the check and the delete. Resolves
 * to null when `stays` refuses, or when a linked variant follows the design,
 * unless the design goes `evenWithVariants`.
 */
export async function deleteDesignToRestore(
  id: DesignId,
  stays: (design: SavedDesign) => boolean,
  { evenWithVariants = false } = {}
): Promise<Result<DesignCopy | null, StorageError>> {
  try {
    // A queued save that lands after the delete would bring the design back.
    await settleSavesOf(id);
    const db = await getDb();
    const tx = db.transaction([DESIGNS_STORE, DESIGN_VERSIONS_STORE], 'readwrite');
    const designs = tx.objectStore(DESIGNS_STORE);
    const history = tx.objectStore(DESIGN_VERSIONS_STORE);
    const [all, versions] = await Promise.all([
      designs.getAll() as Promise<SavedDesign[]>,
      history.index('designId').getAll(id) as Promise<DesignVersion[]>,
    ]);
    const design = all.find((one) => one.id === id);
    const followed = !evenWithVariants && all.some((one) => one.variantOf === id && one.id !== id);
    if (design === undefined || followed || !stays(design)) {
      await tx.done;
      return design ? ok(null) : err(storageNotFound(`Design '${id}' not found`));
    }
    await Promise.all([
      designs.delete(id),
      ...versions.map((version) => history.delete(version.id)),
      tx.done,
    ]);
    forgetUnsaved(`design:${id}`, `design-name:${id}`);
    versions.forEach(announceVersionDelete);
    emitDesignerEvent({ type: 'delete', id, deletedAt: isoStampAfter(design.updatedAt) });
    const deletedAt = Date.now();
    await holdMeshFiles(design, versions);
    return ok({ design, versions, deletedAt });
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

const versionStamp = ({ updatedAt, createdAt }: DesignVersion): string => updatedAt ?? createdAt;
const versionTime = (version: DesignVersion): number => Date.parse(versionStamp(version));

const restoreStamp = (previous: string, now: number): string =>
  new Date(stampForRestore(Date.parse(previous), now)).toISOString();

/**
 * Puts a deleted design and its versions back under their own ids. `saveDesign`
 * would count it as a new design and lose its creation date. A design that is back already, from another tab or device, stays as it is
 * when it is later.
 */
export async function restoreDesign({
  design,
  versions,
  deletedAt,
}: DesignCopy): Promise<Result<SavedDesign, StorageError>> {
  try {
    const db = await getDb();
    const now = Math.max(Date.now(), deletedAt);
    const updatedAt = restoreStamp(design.updatedAt, now);
    const restored = versions.map((version) => ({
      ...version,
      updatedAt: restoreStamp(versionStamp(version), now),
    }));
    const back: SavedDesign = { ...design, updatedAt };
    await clearHereEnded();
    if (isAppDataCleared()) return ok(back);
    const tx = db.transaction([DESIGNS_STORE, DESIGN_VERSIONS_STORE], 'readwrite');
    const designs = tx.objectStore(DESIGNS_STORE);
    const history = tx.objectStore(DESIGN_VERSIONS_STORE);
    const [held, kept] = await Promise.all([
      designs.get(design.id) as Promise<SavedDesign | undefined>,
      history.index('designId').getAll(design.id) as Promise<DesignVersion[]>,
    ]);
    // A design or version that is not later is a pull from before the server got the delete.
    const later = held !== undefined && Date.parse(held.updatedAt) > Date.parse(design.updatedAt);
    const keptAt = new Map(kept.map((version) => [version.id, versionTime(version)]));
    const due = restored.filter((_, index) => {
      const taken = versions[index];
      const at = keptAt.get(taken.id);
      return at === undefined || at <= versionTime(taken);
    });
    await Promise.all([
      ...(later ? [] : [designs.put(back)]),
      ...due.map((version) => history.put(version)),
      tx.done,
    ]);
    if (!later) emitDesignerEvent({ type: 'put', id: design.id, updatedAt });
    for (const version of due) {
      announceVersion({
        type: 'put',
        id: version.id,
        modifiedAt: Date.parse(version.updatedAt),
      });
    }
    if (later) return ok(held);
    return ok(back);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}
