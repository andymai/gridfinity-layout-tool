/**
 * IndexedDB storage for the Bin Designer feature.
 *
 * Uses a separate database ('gridfinity-designer-v1') to avoid
 * conflicts with the layout storage. Stores saved designs with
 * parameters, thumbnails, and timestamps.
 */

import type { IDBPDatabase } from 'idb';
import type { DesignId } from '@/core/types';
import { designId } from '@/core/types';
import type { Result, StorageError } from '@/core/result';
import {
  ok,
  err,
  isErr,
  isOk,
  isRetryable,
  storageNotFound,
  storageUnavailable,
  storageCorrupted,
} from '@/core/result';
import type {
  SavedDesign,
  BinParams,
  ExportFileNameConfig,
  DesignOverrides,
} from '@/features/bin-designer/types';
import { THUMBNAIL_VERSION } from '@/features/bin-designer/types';
import { clearHereEnded, isAppDataCleared } from '@/core/storage/dataCleared';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { emit as emitDesignerEvent } from '@/features/bin-designer/sync/designerEvents';
import { isBinDesign } from '@/features/bin-designer/utils/designKind';
import { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
import { normalizeTags } from '@/features/bin-designer/utils/tags';
import { applyOverrides } from '@/shared/utils/applyOverrides';
import { nameAfterResize } from '@/shared/utils/sizeName';
import { isoStampAfter } from '@/shared/utils/editStamp';
import { isDatabaseMissing } from '@/shared/utils/missingDatabase';
import { sameJson } from '@/shared/utils/stableJson';
import { forgetUnsaved } from '@/shared/pwa/saveBeforeReload';
import { trackDesignCreated } from '@/shared/analytics/posthog';
import { storeHolderMeshes } from '@/shared/generation/meshRefs';
import { announceSavedDesign, registeredCopy } from './announceDesign';
import { getActiveDesignId, setActiveDesignId } from './activeDesign';
import { getDb, runOnDb, DESIGNS_STORE, DESIGN_VERSIONS_STORE } from './designerDb';
import {
  deleteVersionsForDesign,
  listDesignVersions,
  readDesignVersion,
} from './DesignVersionService';

// Re-exported so callers that treat this module as the designer's storage
// surface keep one import site as the schema moves to `designerDb`.
export { closeDesignerDb } from './designerDb';
// Re-exported so the upkeep loads with this module's chunk rather than
// splitting the designer database, compression and the mesh store out of it.
export { maintainMeshFiles } from './designMeshFiles';
export { refreshMeshFileUse } from '@/shared/generation/meshStore';
export { getActiveDesignId, setActiveDesignId } from './activeDesign';

/**
 * Generate a unique design ID.
 */
function generateDesignId(): DesignId {
  return designId(`design_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
}

type SaveDesignInput = Omit<SavedDesign, 'id' | 'createdAt' | 'updatedAt'> & {
  id?: DesignId;
  /**
   * How the thumbnail relates to the params being saved. Omitted, an image the
   * row already holds keeps its stored version and any other image is current,
   * so a rename cannot vouch for an image that predates the params.
   */
  thumbnailState?: 'fresh' | 'outdated';
  /**
   * Set only by a sync pull: the remote `modifiedAt` to keep as `updatedAt`.
   * An omitted variant link then means that the other device detached it.
   */
  remoteModifiedAt?: number;
};

/**
 * `updatedAt` for a save: the `modifiedAt` of a copy that sync pulled, or
 * `edited`, the stamp of a local edit. Sync compares the two stamps, so a
 * pulled copy must keep its own.
 */
function storedTime(remoteModifiedAt: number | undefined, edited: string): string {
  if (remoteModifiedAt === undefined) return edited;
  const time = new Date(remoteModifiedAt);
  return Number.isNaN(time.getTime()) ? edited : time.toISOString();
}

// Unversioned reads as outdated, which is what queues a regeneration.
function thumbnailVersionFor(
  design: SaveDesignInput,
  existing: SavedDesign | undefined
): number | undefined {
  if (!design.thumbnail || design.thumbnailState === 'outdated') return undefined;
  if (design.thumbnailState !== 'fresh' && design.thumbnail === existing?.thumbnail) {
    return existing.thumbnailVersion;
  }
  return THUMBNAIL_VERSION;
}

const pendingSaves = new Map<DesignId, Promise<unknown>>();

export async function settleSavesOf(id: DesignId): Promise<void> {
  await pendingSaves.get(id);
}

/**
 * Save a design to IndexedDB.
 *
 * Every inline mesh asset is stored in the mesh store first and saved as a ref,
 * so copies, variants and versions of the design share one file. An asset whose
 * file cannot be written is saved inline, so nothing is lost.
 *
 * Saves to one design land in the order they were made: storing a mesh can hold
 * an older save past a newer one, which it would then overwrite.
 *
 * With a `guard`, a save made since `design` was read stays, and `tell` says so.
 */
export function saveDesign(
  design: SaveDesignInput,
  guard?: OvertakenGuard
): Promise<Result<SavedDesign, StorageError>> {
  const id = design.id;
  if (id === undefined) return writeDesign(design);
  return inSaveOrder(id, () => writeDesign(design, guard));
}

/**
 * Write a copy that sync pulled, in the design's save order. `merge` gets the
 * design as the saves before the pull left it, or null when none can be read,
 * and no save of this tab lands between that read and the write. When `merge`
 * returns null, nothing is written and the result holds null.
 */
export function savePulledDesign(
  id: DesignId,
  merge: (stored: SavedDesign | null) => SaveDesignInput | null
): Promise<Result<SavedDesign | null, StorageError>> {
  return inSaveOrder<SavedDesign | null>(id, async () => {
    const stored = await loadDesign(id);
    const pulled = merge(isOk(stored) ? stored.value : null);
    return pulled === null ? ok(null) : writeDesign(pulled);
  });
}

function inSaveOrder<T>(
  id: DesignId,
  write: () => Promise<Result<T, StorageError>>
): Promise<Result<T, StorageError>> {
  // A rejection here would leave the entry queued and surface as unhandled, so
  // a throw (bad override data in a change) comes back as a storage error.
  const run = async (): Promise<Result<T, StorageError>> => {
    try {
      return await write();
    } catch (e) {
      return err(storageUnavailable('indexedDB', e));
    }
  };
  const saved = (pendingSaves.get(id) ?? Promise.resolve()).then(run, run);
  pendingSaves.set(id, saved);
  void saved.then(() => {
    if (pendingSaves.get(id) === saved) pendingSaves.delete(id);
  });
  return saved;
}

/**
 * Read a design and write a change to it in its save order, so the change lands
 * on a save queued before it rather than on the design as it was before that
 * save. Reading outside the queue writes the older fields back. A `change` that
 * returns null leaves the design as it is, and one that changes nothing that
 * syncs is no edit: see {@link writeUnsyncedFields}. Another tab has a queue of
 * its own, so `change` runs again when that tab saved since the read.
 */
function updateInSaveOrder(
  id: DesignId,
  change: (current: SavedDesign) => SaveDesignInput | null
): Promise<Result<SavedDesign, StorageError>> {
  const update = async (): Promise<Result<SavedDesign, StorageError>> => {
    const loadResult = await loadDesign(id);
    if (isErr(loadResult)) return loadResult;
    const current = loadResult.value;
    const next = change(current);
    if (next === null) return loadResult;
    if (sameJson(syncedFields(next), syncedFields(current))) {
      const written = await writeUnsyncedFields(current, next);
      return isOk(written) && written.value.updatedAt !== current.updatedAt ? update() : written;
    }
    return (await writeUnlessOvertaken(next, current.updatedAt)) ?? update();
  };
  return inSaveOrder(id, update);
}

/**
 * {@link saveDesign}, unless `mayReplace` refuses the stored design: that one then
 * stays and is the result. A design that cannot be read now stays too.
 */
export async function saveDesignOver(
  design: SaveDesignInput & { readonly id: DesignId },
  mayReplace: (stored: SavedDesign) => boolean
): Promise<Result<SavedDesign, StorageError>> {
  const saved = await updateInSaveOrder(design.id, (stored) =>
    mayReplace(stored) ? design : null
  );
  return isOk(saved) || saved.error.code === 'STORAGE_UNAVAILABLE' ? saved : saveDesign(design);
}

/** Null when another tab saved the design after `readAt`: nothing was written. */
async function writeUnlessOvertaken(
  design: SaveDesignInput,
  readAt: string
): Promise<Result<SavedDesign, StorageError> | null> {
  const other = { saved: false };
  const written = await writeDesign(design, {
    readAt,
    tell: () => {
      other.saved = true;
    },
  });
  return other.saved ? null : written;
}

function syncedFields(design: SaveDesignInput & Partial<SavedDesign>): Partial<SavedDesign> {
  const {
    thumbnail: _thumbnail,
    thumbnailVersion: _thumbnailVersion,
    thumbnailState: _thumbnailState,
    exportFileNameConfig: _exportFileNameConfig,
    ...synced
  } = design;
  return synced;
}

/**
 * Write the picture and the export name, which do not sync. The app makes some
 * of these writes by itself. With a new `updatedAt`, sync would keep this copy
 * over a newer one from another device. With an announcement, it would upload
 * the same content at the same time, which the server can refuse as a conflict.
 * So this does neither. Another tab can save after `current` was read, so only
 * the fields that differ from it are written, and no picture of params that the
 * other tab replaced.
 */
async function writeUnsyncedFields(
  current: SavedDesign,
  design: SaveDesignInput
): Promise<Result<SavedDesign, StorageError>> {
  const { id } = current;
  const { thumbnail, exportFileNameConfig } = design;
  await clearHereEnded();
  if (!isAppDataCleared()) {
    await runOnDb(async (db) => {
      const tx = db.transaction(DESIGNS_STORE, 'readwrite');
      const stored = (await tx.store.get(id)) as SavedDesign | undefined;
      // The time first: params that an older version of the app stored differ
      // from the ones that a load migrated.
      const isOutdated =
        stored?.updatedAt !== current.updatedAt && !sameJson(stored?.params, current.params);
      const next = stored && {
        ...stored,
        ...(exportFileNameConfig !== current.exportFileNameConfig ? { exportFileNameConfig } : {}),
        ...(isOutdated
          ? {}
          : {
              ...(thumbnail !== current.thumbnail ? { thumbnail } : {}),
              thumbnailVersion: thumbnailVersionFor(design, stored),
            }),
      };
      await Promise.all([next && tx.store.put(next), tx.done]);
    });
  }
  return loadDesign(id);
}

function withParams<T extends Pick<SavedDesign, 'name' | 'params'>>(current: T, params: BinParams) {
  const name = current.params
    ? nameAfterResize(current.name, current.params, params)
    : current.name;
  return { ...current, name, params };
}

/** Stops a write when another tab, whose saves are in no queue here, saved the design after `readAt`. */
interface OvertakenGuard {
  readonly readAt: string;
  readonly tell: () => void;
}

/** One transaction, so no save of another tab lands between the check and the write. */
async function putUnlessOvertaken(
  db: IDBPDatabase,
  design: SavedDesign,
  { readAt, tell }: OvertakenGuard
): Promise<boolean> {
  const tx = db.transaction(DESIGNS_STORE, 'readwrite');
  const stored = (await tx.store.get(design.id)) as SavedDesign | undefined;
  const isOvertaken = stored?.updatedAt !== readAt;
  if (!isOvertaken) await tx.store.put(design);
  await tx.done;
  if (isOvertaken) tell();
  return !isOvertaken;
}

async function writeDesign(
  design: SaveDesignInput,
  guard?: OvertakenGuard
): Promise<Result<SavedDesign, StorageError>> {
  try {
    const db = await getDb();
    const now = new Date().toISOString();

    // Only check for existing record when updating (id provided): preserves
    // createdAt and lets an omitted `tags` fall back to the stored tags rather
    // than silently clearing them.
    let createdAt = now;
    let existing: SavedDesign | undefined;
    if (design.id) {
      existing = (await db.get(DESIGNS_STORE, design.id)) as SavedDesign | undefined;
      if (existing) {
        createdAt = existing.createdAt;
      }
    }

    const tags = normalizeTags(design.tags ?? existing?.tags);

    // Unlike tags, `null` is meaningful here ("explicitly unpublished" / "no
    // lineage"); only an omitted field falls back to the stored value.
    const publishedId =
      design.publishedId === undefined ? existing?.publishedId : design.publishedId;
    const lineage = design.lineage === undefined ? existing?.lineage : design.lineage;

    // Branch lineage is written once, at creation, and every later save omits
    // it. Falling back to the stored value is what keeps autosave from
    // detaching a branch from its parent on the first edit.
    const parentDesignId = design.parentDesignId ?? existing?.parentDesignId;
    const parentVersionId = design.parentVersionId ?? existing?.parentVersionId;
    const parentVersionName = design.parentVersionName ?? existing?.parentVersionName;
    // Same reason as the branch link: written at creation and on override edits,
    // omitted by every autosave in between.
    const linked = design.remoteModifiedAt === undefined ? existing : undefined;
    const variantOf = design.variantOf ?? linked?.variantOf;
    const overrides = design.overrides ?? linked?.overrides;

    const kind = design.kind ?? 'bin';
    // Reject incomplete writes up front so a malformed call can't persist a
    // record that later fails loadDesign() or renders blank.
    if (kind === 'bin' && !design.params) {
      return err(storageCorrupted(design.id ?? 'new', ['bin design missing params']));
    }
    if (kind !== 'bin' && (!design.envelope || !design.structure)) {
      return err(
        storageCorrupted(design.id ?? 'new', [`${kind} design missing envelope/structure`])
      );
    }
    const meshes = await storeHolderMeshes({ params: design.params, structure: design.structure });

    const savedDesign: SavedDesign = {
      id: design.id ?? generateDesignId(),
      name: design.name,
      thumbnail: design.thumbnail ?? null,
      thumbnailVersion: thumbnailVersionFor(design, existing),
      exportFileNameConfig: design.exportFileNameConfig ?? null,
      createdAt,
      updatedAt: storedTime(
        design.remoteModifiedAt,
        isoStampAfter(existing?.updatedAt, Date.parse(now))
      ),
      ...(tags.length > 0 ? { tags } : {}),
      ...(publishedId !== undefined ? { publishedId } : {}),
      ...(lineage !== undefined ? { lineage } : {}),
      ...(parentDesignId !== undefined ? { parentDesignId } : {}),
      ...(parentVersionId !== undefined ? { parentVersionId } : {}),
      ...(parentVersionName !== undefined ? { parentVersionName } : {}),
      ...(variantOf !== undefined ? { variantOf } : {}),
      ...(overrides !== undefined ? { overrides } : {}),
      // Bins persist flat `params` (canonical, back-compat); non-bin kinds
      // persist `kind` + `envelope` + `structure` and OMIT `params` so a stale
      // bin payload can never shadow the real structure.
      ...(kind === 'bin'
        ? { params: meshes.params }
        : { kind, envelope: design.envelope, structure: meshes.structure }),
    };

    await clearHereEnded();
    if (isAppDataCleared()) return ok(savedDesign);
    if (guard) {
      if (!(await putUnlessOvertaken(db, savedDesign, guard))) return ok(existing ?? savedDesign);
    } else {
      await db.put(DESIGNS_STORE, savedDesign);
    }
    // Count the design only when no record existed — `design.id` can be supplied
    // for a design that was never stored (import, restore), so presence of an id
    // is not the same question. Autosave re-enters here on every keystroke and
    // must not register as a new design.
    //
    // Imported and example-derived designs are counted: the user has a design
    // they did not have before. Worth knowing when the designer milestone
    // thresholds get re-cut against real data.
    if (!existing) {
      trackDesignCreated();
    }
    emitDesignerEvent({ type: 'put', id: savedDesign.id, updatedAt: savedDesign.updatedAt });
    return ok(savedDesign);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Load a design by ID.
 */
export async function loadDesign(id: DesignId): Promise<Result<SavedDesign, StorageError>> {
  try {
    const db = await getDb();
    const design = (await db.get(DESIGNS_STORE, id)) as SavedDesign | undefined;

    if (!design) {
      return err(storageNotFound(`Design '${id}' not found`));
    }

    // Non-bin kinds carry `envelope` + `structure` (no flat `params`).
    // Structure migration runs later in the designer store on load, so this
    // layer returns the row unchanged.
    if (design.kind && design.kind !== 'bin') {
      return ok(design);
    }

    // Validate that params is a valid object before migration
    if (!design.params || typeof design.params !== 'object' || Array.isArray(design.params)) {
      const paramsType = String(design.params) === 'null' ? 'null' : typeof design.params;
      return err(storageCorrupted(id, [`Invalid params type: ${paramsType}`]));
    }

    // Apply migration for backward compatibility with old designs
    const migratedParams = migrateStoredParams(design.params);

    return ok({
      ...design,
      params: migratedParams,
    });
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * List all saved designs, sorted by most recently updated.
 */
export async function listDesigns(): Promise<Result<SavedDesign[], StorageError>> {
  try {
    const db = await getDb();
    const designs = (await db.getAll(DESIGNS_STORE)) as SavedDesign[];

    // Apply migration for backward compatibility with old designs
    // Filter out corrupted entries (invalid params) to avoid breaking the entire list
    const migratedDesigns = designs
      .filter((design) => {
        // Non-bin kinds have no flat `params` — keep them as-is.
        if (design.kind && design.kind !== 'bin') return true;
        // Skip bin entries with invalid params (null, undefined, or primitives)
        return design.params && typeof design.params === 'object' && !Array.isArray(design.params);
      })
      .map((design) =>
        design.kind && design.kind !== 'bin'
          ? design
          : { ...design, params: migrateStoredParams(design.params as Partial<BinParams>) }
      );

    // Sort by updatedAt descending
    migratedDesigns.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return ok(migratedDesigns);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Duplicate a design with a new ID.
 * Creates a copy with "Copy of {name}" as the name.
 *
 * @param id - The ID of the design to duplicate
 * @param name - The name of the copy, in place of the default
 * @returns The duplicated design with a new ID
 */
export async function duplicateDesign(
  id: DesignId,
  name?: string
): Promise<Result<SavedDesign, StorageError>> {
  const loadResult = await loadDesign(id);
  if (isErr(loadResult)) {
    return loadResult;
  }

  const original = loadResult.value;
  const newName = name ?? `Copy of ${original.name}`;

  return registeredCopy(
    saveDesign({
      name: newName,
      kind: original.kind,
      params: original.params ? { ...original.params } : undefined,
      envelope: original.envelope,
      structure: original.structure,
      thumbnail: original.thumbnail,
      exportFileNameConfig: original.exportFileNameConfig
        ? { ...original.exportFileNameConfig }
        : null,
      tags: original.tags,
      // publishedId intentionally not carried: it identifies a specific
      // published community record, and the copy is a new, unpublished design.
      // Lineage describes where the content came from, which is still true of
      // the copy, so it carries forward like tags.
      lineage: original.lineage,
    })
  );
}

/**
 * Create an independent design seeded from one of a design's stored versions.
 *
 * A branch is a plain `SavedDesign`: it diverges the moment it exists and
 * nothing propagates across the link afterwards. `parentDesignId` records where
 * it came from so the library can show the family, which is the whole point of
 * branching rather than duplicating.
 *
 * `publishedId` is deliberately not carried, for the same reason
 * {@link duplicateDesign} drops it: it names a specific published record, and a
 * branch is a new unpublished design.
 */
export async function branchFromVersion(
  designId: DesignId,
  versionId: string,
  name: string
): Promise<Result<SavedDesign, StorageError>> {
  const parentResult = await loadDesign(designId);
  if (isErr(parentResult)) return parentResult;
  const parent = parentResult.value;

  // Membership is checked before the read: `readDesignVersion` will happily
  // return any version by id, so without this a mismatched pair would seed the
  // branch from unrelated content and still stamp it as this design's child.
  const versionsResult = await listDesignVersions(designId);
  if (isErr(versionsResult)) return versionsResult;
  const summary = versionsResult.value.find((v) => v.id === versionId);
  if (!summary) {
    return err(storageNotFound(`Version '${versionId}' does not belong to design '${designId}'`));
  }
  const versionName = summary.name;

  const versionResult = await readDesignVersion(versionId);
  if (isErr(versionResult)) return versionResult;
  const content = versionResult.value;

  const kind = (content.kind as SavedDesign['kind']) ?? 'bin';
  return registeredCopy(
    saveDesign({
      name,
      ...(kind === 'bin'
        ? { params: (content.params ?? parent.params) as BinParams }
        : {
            kind,
            envelope: content.envelope as SavedDesign['envelope'],
            structure: content.structure as SavedDesign['structure'],
          }),
      // The parent's thumbnail renders the state the branch was taken away from,
      // so the regenerator draws the branch's own geometry instead.
      thumbnail: null,
      exportFileNameConfig: parent.exportFileNameConfig ? { ...parent.exportFileNameConfig } : null,
      tags: parent.tags,
      lineage: parent.lineage,
      parentDesignId: designId,
      parentVersionId: versionId,
      ...(versionName ? { parentVersionName: versionName } : {}),
    })
  );
}

/**
 * Record a successful community publish on the local design so update mode
 * and cross-device sync see it.
 */
export function setDesignPublishedId(
  id: DesignId,
  publishedId: string
): Promise<Result<SavedDesign, StorageError>> {
  return updateInSaveOrder(id, (current) => ({ ...current, publishedId }));
}

/**
 * Drop a stale community publish id (the published record no longer exists
 * or is no longer owned). Persists `null` so the cleared state syncs.
 */
export function clearDesignPublishedId(id: DesignId): Promise<Result<SavedDesign, StorageError>> {
  return updateInSaveOrder(id, (current) =>
    current.publishedId === undefined || current.publishedId === null
      ? null
      : { ...current, publishedId: null }
  );
}

/**
 * Delete a design by ID. With `keepQuiet`, for a design that the account no longer
 * has, sync does not hear that its versions go too: each has its own entry there.
 */
export async function deleteDesign(
  id: DesignId,
  { keepQuiet = false } = {}
): Promise<Result<void, StorageError>> {
  try {
    const db = await getDb();
    const design = (await db.get(DESIGNS_STORE, id)) as SavedDesign | undefined;

    if (!design) {
      return err(storageNotFound(`Design '${id}' not found`));
    }

    await db.delete(DESIGNS_STORE, id);
    forgetUnsaved(`design:${id}`, `design-name:${id}`);
    // Versions are keyed to a design; left behind they are unreachable rows that
    // still occupy the store. Failure here must not fail the delete — the design
    // is already gone, and reporting an error would invite a retry that then
    // reports "not found".
    await deleteVersionsForDesign(id, { keepQuiet });
    emitDesignerEvent({ type: 'delete', id, deletedAt: isoStampAfter(design.updatedAt) });
    return ok(undefined);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/** Removes every design and version, also the rows that {@link listDesigns} cannot read. */
export function clearDesigns(): Promise<void> {
  if (isDatabaseMissing()) return Promise.resolve();
  return runOnDb(async (db) => {
    const stores = [DESIGNS_STORE, DESIGN_VERSIONS_STORE];
    const tx = db.transaction(stores, 'readwrite');
    await Promise.all([...stores.map((store) => tx.objectStore(store).clear()), tx.done]);
  });
}

/**
 * Update only the name of an existing design.
 *
 * @param id - The design ID
 * @param name - The new design name
 * @param from - When given, the name that the design must still have: another name leaves it as it is
 * @returns A `Result` with the updated `SavedDesign` on success, or a `StorageError` on failure
 */
export function updateDesignName(
  id: DesignId,
  name: string,
  from?: string
): Promise<Result<SavedDesign, StorageError>> {
  return updateInSaveOrder(id, (current) =>
    from === undefined || current.name === from ? { ...current, name } : null
  );
}

/**
 * Replace the tag set on an existing design. Tags are normalized (trimmed,
 * deduped, capped) before persisting.
 *
 * @param id - The design ID
 * @param tags - The new tag list (raw; normalized on save)
 * @returns A `Result` with the updated `SavedDesign` on success, or a `StorageError` on failure
 */
export function updateDesignTags(
  id: DesignId,
  tags: readonly string[]
): Promise<Result<SavedDesign, StorageError>> {
  // The write normalizes tags; pass them through raw like updateDesignName.
  return updateInSaveOrder(id, (current) => ({ ...current, tags }));
}

/**
 * Update an existing design's bin parameters, thumbnail, and/or export config.
 *
 * If `thumbnail` is `undefined` the design's thumbnail is left unchanged; if `null` the thumbnail is cleared.
 * If `exportFileNameConfig` is `undefined` it is left unchanged.
 *
 * @param thumbnail - The new thumbnail data, `null` to remove it, or `undefined` to keep the current thumbnail
 * @param exportFileNameConfig - The new export config, or `undefined` to keep the current config
 * @returns A `Result` with the updated `SavedDesign` on success, or a `StorageError` on failure
 */
export async function updateDesignParams(
  id: DesignId,
  params: BinParams,
  thumbnail?: string | null,
  exportFileNameConfig?: ExportFileNameConfig,
  expected?: Pick<SavedDesign, 'params' | 'overrides'>
): Promise<Result<SavedDesign & Renamed & Pick<WrittenParams, 'isOvertaken'>, StorageError>> {
  const written = await writeDesignParams(id, params, thumbnail, exportFileNameConfig, expected);
  if (isErr(written)) return written;
  if (written.value.isOvertaken) return ok({ ...written.value.saved, isOvertaken: true });
  // The caller announces the parent it saved; a variant's linked bins and palette entry wait on this.
  for (const variant of written.value.variants) announceSavedDesign(variant);
  const { saved, renamedFrom } = written.value;
  return ok(renamedFrom === undefined ? saved : { ...saved, renamedFrom });
}

/**
 * {@link updateDesignParams} without the variants' announcements, for a caller that can still
 * take the write back: it announces the variants once it keeps the write.
 *
 * With `expected`, it writes only while the stored design still holds those params and overrides.
 */
export async function writeDesignParams(
  id: DesignId,
  params: BinParams,
  thumbnail?: string | null,
  exportFileNameConfig?: ExportFileNameConfig,
  expected?: Pick<SavedDesign, 'params' | 'overrides'>
): Promise<Result<WrittenParams, StorageError>> {
  const before = { name: '', isOvertaken: false };
  const variantsBefore = new Map<DesignId, BinParams>();
  const variantsFailed: DesignId[] = [];
  const saved = await updateInSaveOrder(id, (current) => {
    if (
      expected &&
      !(
        sameJson(current.params, expected.params) && sameJson(current.overrides, expected.overrides)
      )
    ) {
      before.isOvertaken = true;
      return null;
    }
    before.name = current.name;
    return {
      ...withParams(current, params),
      ...(thumbnail !== undefined
        ? { thumbnail, thumbnailState: 'fresh' as const }
        : { thumbnailState: 'outdated' as const }),
      ...(exportFileNameConfig !== undefined ? { exportFileNameConfig } : {}),
    };
  });
  if (isErr(saved)) return saved;
  if (before.isOvertaken) {
    return ok({
      saved: saved.value,
      variants: [],
      variantsBefore,
      variantsFailed,
      isOvertaken: true,
    });
  }

  // Push the change into every variant of this design. Best-effort and never
  // fails the parent's own save: the parent's params are already correct, and a
  // variant that missed one propagation is rebuilt from scratch by the next.
  const variants = await propagateToVariants(id, params, {
    before: variantsBefore,
    failed: variantsFailed,
  }).catch((): SavedDesign[] => []);
  const renamed = saved.value.name !== before.name;
  return ok({
    saved: saved.value,
    variants,
    variantsBefore,
    variantsFailed,
    ...(renamed ? { renamedFrom: before.name } : {}),
  });
}

interface Renamed {
  /** The name before this write, when the write changed it with the size. */
  readonly renamedFrom?: string;
}

export interface ReplacedParams {
  readonly saved: SavedDesign;
  readonly variants: readonly SavedDesign[];
}

interface WrittenParams extends ReplacedParams, Renamed {
  readonly variantsBefore: ReadonlyMap<DesignId, BinParams>;
  /** Variants that storage left as they were before this write. */
  readonly variantsFailed: readonly DesignId[];
  /** An edit was stored first, so nothing was written. */
  readonly isOvertaken?: true;
}

/**
 * Writes `params` only while the stored bin design still holds `expected`, checked in its
 * save queue, so a newer save from any tab or a pull stays. Ok(null): nothing was written.
 */
export async function replaceDesignParams(
  id: DesignId,
  expected: BinParams,
  params: BinParams,
  stays: (current: SavedDesign) => boolean = () => true
): Promise<Result<ReplacedParams | null, StorageError>> {
  const check = { moved: false };
  const saved = await updateInSaveOrder(id, (current) => {
    if (!isBinDesign(current) || !sameJson(current.params, expected) || !stays(current)) {
      check.moved = true;
      return null;
    }
    return { ...withParams(current, params), thumbnailState: 'outdated' };
  });
  if (isErr(saved)) return saved;
  if (check.moved) return ok(null);
  const variants = await propagateToVariants(id, params).catch((): SavedDesign[] => []);
  return ok({ saved: saved.value, variants });
}

/**
 * Rewrite every variant of `parentId` from the parent's new params.
 *
 * Runs over STORAGE rather than in-memory state: most variants of a design are
 * not open, and the ones that are pick the change up through the designer's
 * own reload path.
 *
 * A variant's `params` is a materialized cache of
 * `applyOverrides(parent.params, overrides)`, so this is a recompute, not a
 * merge: whatever the variant's stored params held for a field the overrides do
 * not name is discarded in favour of the parent's. That is the model working,
 * and it is why controls outside the override surface must not be editable in a
 * variant.
 */
async function propagateToVariants(
  parentId: DesignId,
  nextParams: BinParams,
  told?: { readonly before: Map<DesignId, BinParams>; readonly failed: DesignId[] }
): Promise<SavedDesign[]> {
  const db = await getDb();
  const all = (await db.getAll(DESIGNS_STORE)) as SavedDesign[];
  const variants = all.filter((d) => d.variantOf === parentId && d.id !== parentId);
  const rewritten: SavedDesign[] = [];
  for (const variant of variants) {
    // Rebuilt from the variant as its queue leaves it: an override edit queued
    // first would otherwise be overwritten by the overrides read above.
    const result = await updateInSaveOrder(variant.id, (current) => {
      if (current.variantOf !== parentId) return null;
      if (current.params) told?.before.set(variant.id, current.params);
      const { params: resolved } = applyOverrides(nextParams, current.overrides);
      return { ...withParams(current, resolved), thumbnailState: 'outdated' };
    });
    if (isErr(result)) {
      if (result.error.code !== 'STORAGE_NOT_FOUND') told?.failed.push(variant.id);
    } else if (result.value.variantOf === parentId) rewritten.push(result.value);
  }
  return rewritten;
}

/**
 * Create a variant: a design that stays in step with `parentId` except for the
 * values named in `overrides`.
 *
 * Its params are materialized at creation, exactly as propagation will
 * recompute them, so every existing consumer (export, publish, thumbnails,
 * generation, sync) reads a complete `BinParams` and needs no knowledge that
 * variants exist.
 */
export async function createVariant(
  parentId: DesignId,
  name: string,
  overrides: DesignOverrides
): Promise<Result<SavedDesign, StorageError>> {
  const parentResult = await loadDesign(parentId);
  if (isErr(parentResult)) return parentResult;
  const parent = parentResult.value;
  if (!parent.params) {
    return err(storageCorrupted(parentId, ['only a bin design can have variants']));
  }

  const { params } = applyOverrides(parent.params, overrides);
  return saveDesign({
    name,
    params,
    thumbnail: null,
    exportFileNameConfig: parent.exportFileNameConfig ? { ...parent.exportFileNameConfig } : null,
    tags: parent.tags,
    lineage: parent.lineage,
    // Both links: `parentDesignId` places it in the family tree beside branches,
    // `variantOf` is what makes propagation find it.
    parentDesignId: parentId,
    variantOf: parentId,
    overrides,
  });
}

/** Replace a variant's overrides and rebuild its params from its parent. */
export async function updateVariantOverrides(
  variantId: DesignId,
  overrides: DesignOverrides
): Promise<Result<SavedDesign, StorageError>> {
  // The parent's queued save holds the params the variant derives from. Wait for
  // it before taking the variant's own slot: holding that slot while waiting
  // would deadlock a design linked to itself, or two linked to each other.
  const linked = await loadDesign(variantId);
  if (isOk(linked) && linked.value.variantOf) await pendingSaves.get(linked.value.variantOf);

  const update = async (): Promise<Result<SavedDesign, StorageError>> => {
    const variantResult = await loadDesign(variantId);
    if (isErr(variantResult)) return variantResult;
    const variant = variantResult.value;
    if (!variant.variantOf) {
      return err(storageCorrupted(variantId, ['design is not a variant']));
    }

    const parentResult = await loadDesign(variant.variantOf);
    if (isErr(parentResult)) return parentResult;
    const parentParams = parentResult.value.params;
    if (!parentParams) {
      return err(storageCorrupted(variant.variantOf, ['variant parent has no params']));
    }

    const { params } = applyOverrides(parentParams, overrides);
    const next = { ...withParams(variant, params), overrides };
    const written = await writeUnlessOvertaken(next, variant.updatedAt);
    if (written === null) return update();
    // Another tab can have saved the parent since the read above, and its rebuild
    // of the variants can have come before this write. A later save rebuilds this one.
    const parentNow = await loadDesign(variant.variantOf);
    return isOk(written) && isOk(parentNow) && !sameJson(parentNow.value.params, parentParams)
      ? update()
      : written;
  };
  return inSaveOrder(variantId, update);
}

/**
 * Detach a variant: it keeps the params it currently has and stops tracking its
 * parent. `parentDesignId` is left in place, so it still reads as part of the
 * family; only the live link goes.
 */
export function detachVariant(variantId: DesignId): Promise<Result<SavedDesign, StorageError>> {
  return inSaveOrder(variantId, async () => {
    const loaded = await loadDesign(variantId);
    if (isErr(loaded)) return loaded;

    const db = await getDb();
    const { variantOf: _variantOf, overrides: _overrides, ...rest } = loaded.value;
    // Written through the store directly: `saveDesign` falls back to the STORED
    // value for both fields, so passing them as undefined would restore them.
    const detached: SavedDesign = { ...rest, updatedAt: isoStampAfter(loaded.value.updatedAt) };
    await clearHereEnded();
    if (isAppDataCleared()) return ok(detached);
    await db.put(DESIGNS_STORE, detached);
    emitDesignerEvent({ type: 'put', id: detached.id, updatedAt: detached.updatedAt });
    return ok(detached);
  });
}

/**
 * Update only the thumbnail for an existing design.
 *
 * Used when a design is created before the mesh is ready (e.g., from layout
 * planner "Create Design" flow) and we need to update the thumbnail after
 * the first successful mesh generation.
 *
 * The design is read in its save order, so the thumbnail lands on a save
 * queued before it instead of writing back the params that save replaced.
 *
 * @param id - The design ID
 * @param thumbnail - The new thumbnail data URL
 * @param drawnFrom - The params in the picture. A design that holds others by
 *   now keeps the thumbnail it has.
 * @returns A `Result` with the design as stored on success
 */
export function updateDesignThumbnail(
  id: DesignId,
  thumbnail: string,
  drawnFrom?: BinParams
): Promise<Result<SavedDesign, StorageError>> {
  let drawn = drawnFrom;
  return updateInSaveOrder(id, (current) => {
    drawn ??= current.params;
    return sameJson(current.params, drawn)
      ? { ...current, thumbnail, thumbnailState: 'fresh' }
      : null;
  });
}

/**
 * Create a new design with default parameters and save it to IndexedDB.
 * Returns the saved design.
 */
export async function createNewDesign(
  name: string = 'Untitled Bin'
): Promise<Result<SavedDesign, StorageError>> {
  return saveDesign({
    name,
    params: { ...DEFAULT_BIN_PARAMS },
    thumbnail: null,
    exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG },
  });
}

/**
 * Open the active design, or create a new one when there is none or it can
 * never open (not found, corrupted). A retryable load error keeps the active
 * design ID, because the failure can pass and a later call must still open it.
 */
export async function initializeDesigner(): Promise<Result<SavedDesign, StorageError>> {
  const activeId = getActiveDesignId();
  if (activeId) {
    const loadResult = await loadDesign(activeId);
    if (!isErr(loadResult) || isRetryable(loadResult.error.code)) {
      return loadResult;
    }
    setActiveDesignId(null);
  }

  const createResult = await createNewDesign();
  if (!isErr(createResult)) {
    setActiveDesignId(createResult.value.id);
  }
  return createResult;
}
