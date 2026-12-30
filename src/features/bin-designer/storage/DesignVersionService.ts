/**
 * Named version history for saved designs.
 *
 * Mirrors what `core/storage/SnapshotService` gives layouts, with two
 * deliberate differences:
 *
 *  - **Capture is manual.** Layouts snapshot on a timer; a design version is
 *    only written when the user asks for one, or automatically as the
 *    `pre-restore` safety copy taken before a restore overwrites the working
 *    state. There is no unlabeled churn to roll over, so eviction is keyed on
 *    {@link DesignVersion.origin} and `pinned` rather than on "has a label".
 *  - **The body is a `DesignVersionContent`,** not a `BinParams`, so non-bin
 *    item kinds version their `envelope`/`structure` correctly.
 */

import { clearHereEnded, isAppDataCleared } from '@/core/storage/dataCleared';
import { compressString, decompressString } from '@/shared/utils/compression';
import type { DesignId } from '@/core/types';
import type { Result, StorageError } from '@/core/result';
import { ok, err, storageNotFound, storageUnavailable, storageCorrupted } from '@/core/result';
import type {
  DesignVersion,
  DesignVersionContent,
  DesignVersionOrigin,
  DesignVersionSummary,
} from '@/features/bin-designer/types';
import { MAX_VERSIONS_PER_DESIGN } from '@/features/bin-designer/types';
import { getDb, runOnDb, DESIGN_VERSIONS_STORE } from './designerDb';
import { emit as announce } from '@/features/bin-designer/sync/designVersionEvents';
import { generateUUID } from '@/shared/utils/uuid';
import { isoStampAfter, stampAfter } from '@/shared/utils/editStamp';
import { storeHolderMeshes } from '@/shared/generation/meshRefs';

/** Strip the compressed body so the history list never holds every design in memory. */
function toSummary(version: DesignVersion): DesignVersionSummary {
  const { content: _content, ...summary } = version;
  return summary;
}

export function announceVersionDelete({ id, updatedAt, createdAt }: DesignVersionSummary): void {
  const deletedAt = stampAfter(Date.parse(updatedAt ?? createdAt));
  announce({ type: 'delete', id, deletedAt });
}

function byNewest(a: DesignVersion, b: DesignVersion): number {
  return b.createdAt.localeCompare(a.createdAt);
}

async function readAll(designId: DesignId): Promise<DesignVersion[]> {
  const db = await getDb();
  const rows = (await db.getAllFromIndex(
    DESIGN_VERSIONS_STORE,
    'designId',
    designId
  )) as DesignVersion[];
  return rows.sort(byNewest);
}

/**
 * Versions this design would drop to make room for one more.
 *
 * Pinned versions never qualify. Among the rest, automatic `pre-restore`
 * captures go first however old they are: the user named one of these and not
 * the other, and dropping the named one while keeping a machine-made copy of a
 * state they deliberately moved away from is the wrong trade.
 */
function evictionOrder(existing: readonly DesignVersion[]): DesignVersion[] {
  return existing
    .filter((v) => !v.pinned)
    .sort((a, b) => {
      if (a.origin !== b.origin) return a.origin === 'pre-restore' ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

export interface CreateVersionResult {
  readonly version: DesignVersionSummary;
  /** Versions dropped to make room. The caller announces these; eviction is never silent. */
  readonly evicted: readonly DesignVersionSummary[];
}

/**
 * Capture the current state of a design as a named version.
 *
 * Enforces {@link MAX_VERSIONS_PER_DESIGN} by evicting in {@link evictionOrder}.
 * A design whose versions are all pinned is at its ceiling with nothing to drop;
 * the write still succeeds, because refusing to save is a worse answer than
 * exceeding a soft cap by the one version the user is actively trying to keep.
 *
 * The body holds mesh refs, like the design, so a version adds no copy of a mesh.
 */
export async function createDesignVersion(
  designId: DesignId,
  name: string,
  content: DesignVersionContent,
  thumbnail: string | null,
  origin: DesignVersionOrigin = 'manual',
  { evict = true }: { readonly evict?: boolean } = {}
): Promise<Result<CreateVersionResult, StorageError>> {
  try {
    const body = await storeHolderMeshes(content);
    const existing = await readAll(designId);

    const overBy = evict ? Math.max(0, existing.length - MAX_VERSIONS_PER_DESIGN + 1) : 0;
    const evicted = evictionOrder(existing).slice(0, overBy).map(toSummary);

    const version: DesignVersion = {
      id: generateUUID(),
      designId,
      name,
      content: compressString(JSON.stringify(body)),
      thumbnail,
      createdAt: new Date().toISOString(),
      origin,
    };
    await clearHereEnded();
    const stored = await runOnDb(async (db) => {
      if (isAppDataCleared()) return false;
      const tx = db.transaction(DESIGN_VERSIONS_STORE, 'readwrite');
      await Promise.all([
        ...evicted.map((victim) => tx.store.delete(victim.id)),
        tx.store.put(version),
        tx.done,
      ]);
      return true;
    });
    if (!stored) return ok({ version: toSummary(version), evicted });
    announce({ type: 'put', id: version.id, modifiedAt: Date.parse(version.createdAt) });
    evicted.forEach(announceVersionDelete);

    return ok({ version: toSummary(version), evicted });
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

export async function listDesignVersions(
  designId: DesignId
): Promise<Result<DesignVersionSummary[], StorageError>> {
  try {
    return ok((await readAll(designId)).map(toSummary));
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

export async function readDesignVersion(
  versionId: string
): Promise<Result<DesignVersionContent, StorageError>> {
  try {
    const db = await getDb();
    const version = (await db.get(DESIGN_VERSIONS_STORE, versionId)) as DesignVersion | undefined;
    if (!version) return err(storageNotFound(versionId));

    const json = decompressString(version.content);
    if (!json) return err(storageCorrupted(versionId, ['version content failed to decompress']));
    // Parsed inside its own try: a body that decompresses but will not parse is
    // corruption, and reporting it as `indexedDB unavailable` sends the caller
    // to a retry that can never succeed.
    try {
      return ok(JSON.parse(json) as DesignVersionContent);
    } catch {
      return err(storageCorrupted(versionId, ['version content is not valid JSON']));
    }
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

async function patch(
  versionId: string,
  fields: Partial<Pick<DesignVersion, 'name' | 'pinned'>>
): Promise<Result<DesignVersionSummary, StorageError>> {
  try {
    const db = await getDb();
    const existing = (await db.get(DESIGN_VERSIONS_STORE, versionId)) as DesignVersion | undefined;
    if (!existing) return err(storageNotFound(versionId));

    // `updatedAt` is what the adapter reports as the mtime. Stamping it here is
    // what lets a rename win last-write-wins against the copy already synced;
    // `createdAt` is when the state was captured and never moves.
    const updatedAt = isoStampAfter(existing.updatedAt ?? existing.createdAt);
    const updated: DesignVersion = { ...existing, ...fields, updatedAt };
    await clearHereEnded();
    if (isAppDataCleared()) return ok(toSummary(updated));
    await db.put(DESIGN_VERSIONS_STORE, updated);
    announce({ type: 'put', id: updated.id, modifiedAt: Date.parse(updatedAt) });
    return ok(toSummary(updated));
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

export async function renameDesignVersion(
  versionId: string,
  name: string
): Promise<Result<DesignVersionSummary, StorageError>> {
  return patch(versionId, { name });
}

export async function setDesignVersionPinned(
  versionId: string,
  pinned: boolean
): Promise<Result<DesignVersionSummary, StorageError>> {
  return patch(versionId, { pinned });
}

export async function deleteDesignVersion(versionId: string): Promise<Result<void, StorageError>> {
  try {
    const db = await getDb();
    const version = (await db.get(DESIGN_VERSIONS_STORE, versionId)) as DesignVersion | undefined;
    await db.delete(DESIGN_VERSIONS_STORE, versionId);
    if (version) announceVersionDelete(version);
    else announce({ type: 'delete', id: versionId, deletedAt: Date.now() });
    return ok(undefined);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Makes room after a copy saved with `evict: false`. The older automatic copies
 * with the copy's name go past `keep`, then other versions go down to the cap,
 * as {@link createDesignVersion} would drop them. The copy itself always stays,
 * also when a copy from a device with a faster clock sorts ahead of it.
 *
 * @returns The versions dropped for the cap, which the caller announces.
 */
export async function settleAutomaticCopy(
  designId: DesignId,
  copy: Pick<DesignVersionSummary, 'id' | 'name'>,
  keep: number
): Promise<Result<readonly DesignVersionSummary[], StorageError>> {
  try {
    const others = (await readAll(designId)).filter((version) => version.id !== copy.id);
    const sameCopies = others.filter(
      (version) => version.origin === 'pre-restore' && !version.pinned && version.name === copy.name
    );
    const pruned = new Set(sameCopies.slice(Math.max(0, keep - 1)));
    const left = others.filter((version) => !pruned.has(version));
    const overBy = Math.max(0, left.length + 1 - MAX_VERSIONS_PER_DESIGN);
    const evicted = evictionOrder(left).slice(0, overBy);
    for (const version of [...pruned, ...evicted]) {
      const dropped = await deleteDesignVersion(version.id);
      if (!dropped.ok) return dropped;
    }
    return ok(evicted.map(toSummary));
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Drop every version of a design. Called when the design itself is deleted:
 * versions keyed to a design that no longer exists are unreachable rows that
 * would still occupy the store.
 */
export async function deleteVersionsForDesign(
  designId: DesignId,
  { keepQuiet = false } = {}
): Promise<Result<number, StorageError>> {
  try {
    const db = await getDb();
    const existing = await readAll(designId);
    for (const version of existing) {
      await db.delete(DESIGN_VERSIONS_STORE, version.id);
      if (!keepQuiet) announceVersionDelete(version);
    }
    return ok(existing.length);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

// Sync-facing surface. The engine needs whole records across every design,
// and writes that do NOT re-announce (an applied pull must not echo back).

/** Every stored version, across all designs. Used by the sync adapter's `list`. */
export async function listAllDesignVersions(): Promise<Result<DesignVersion[], StorageError>> {
  try {
    const db = await getDb();
    return ok((await db.getAll(DESIGN_VERSIONS_STORE)) as DesignVersion[]);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Each version's design and capture time. A cursor keeps one record in memory
 * at a time, so a long history's bodies and thumbnails are never held together.
 */
export async function listDesignVersionDates(): Promise<
  Result<{ readonly designId: DesignId; readonly createdAt: string }[], StorageError>
> {
  try {
    const dates = await runOnDb(async (db) => {
      const read: { designId: DesignId; createdAt: string }[] = [];
      let cursor = await db.transaction(DESIGN_VERSIONS_STORE).store.openCursor();
      while (cursor) {
        const version = cursor.value as DesignVersion;
        read.push({ designId: version.designId, createdAt: version.createdAt });
        cursor = await cursor.continue();
      }
      return read;
    });
    return ok(dates);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/** One whole version record including its compressed body. */
export async function getDesignVersionRecord(
  versionId: string
): Promise<Result<DesignVersion | null, StorageError>> {
  try {
    const db = await getDb();
    const row = (await db.get(DESIGN_VERSIONS_STORE, versionId)) as DesignVersion | undefined;
    return ok(row ?? null);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/**
 * Write a version that came from the cloud.
 *
 * Deliberately writes through the store directly rather than
 * {@link createDesignVersion}: only the announcing paths emit, so a pull is
 * silent by construction and cannot echo back to the server as a push.
 */
export async function putRemoteDesignVersion(
  version: DesignVersion,
  staysOver: (stored: DesignVersion) => boolean
): Promise<Result<'done' | 'kept-local', StorageError>> {
  try {
    const put = await runOnDb(async (db) => {
      const tx = db.transaction(DESIGN_VERSIONS_STORE, 'readwrite');
      const stored = (await tx.store.get(version.id)) as DesignVersion | undefined;
      if (stored && staysOver(stored)) {
        await tx.done;
        return 'kept-local';
      }
      await Promise.all([tx.store.put(version), tx.done]);
      return 'done';
    });
    return ok(put);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}

/** Delete a version because the cloud says it is gone. Silent, as above. */
export async function deleteRemoteDesignVersion(
  versionId: string
): Promise<Result<void, StorageError>> {
  try {
    const db = await getDb();
    await db.delete(DESIGN_VERSIONS_STORE, versionId);
    return ok(undefined);
  } catch (e) {
    return err(storageUnavailable('indexedDB', e));
  }
}
