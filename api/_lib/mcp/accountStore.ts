import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { err, ok } from '../agent/index.js';
import type { Result, StoredDesign, StoredLayout } from '../agent/index.js';
import {
  resource as designs,
  SCHEMA_VERSION as DESIGN_SCHEMA_VERSION,
} from '../../sync/designs/[id].js';
import { resource as layouts, SCHEMA_VERSION } from '../../sync/layouts/[id].js';
import type { SyncEnvelope, SyncResourceConfig } from '../../sync/_lib/resourceHandler.js';
import {
  deleteBlobIfMatch,
  getJsonVersion,
  headBlob,
  putJson,
  putJsonIfMatch,
} from '../blobStore.js';
import { unheldMeshes } from '../meshIndex.js';
import { checkQuota } from '../quota.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { userProfileKey } from '../redisKeys.js';
import { recordSyncCommit } from '../serverEvents.js';
import { getEntry, getIndex, upsertEntry, upsertEntryIf } from '../userIndex.js';
import type { IndexEntry, SyncItemKind } from '../userIndex.js';
import { ITEM_WORD, redisVersions } from './versionStore.js';
import type { KeptVersion, VersionStore } from './versionStore.js';

export type SaveRefusal =
  | 'unavailable'
  | 'rate'
  | 'invalid'
  | 'quota'
  | 'gone'
  | 'changed'
  /** The caller's edit or a rule of the app refused the change. The message gives the reason. */
  | 'refused';

export interface Saved {
  readonly id: string;
  readonly modifiedAt: number;
}
export interface SaveError {
  readonly reason: SaveRefusal;
  readonly message: string;
  /** For a restore that the item itself refuses: the item is as the version has it, or the settings of the bin design moved on. */
  readonly detail?: 'same' | 'settings';
}
export type SaveResult = Result<Saved, SaveError>;

/** What the caller makes of the stored item: the item to store in its place. */
export interface Edited<R> {
  readonly payload: unknown;
  /** The name of the item, for the copy that the server keeps first. */
  readonly name: string;
  /** What the caller wants back when the write happened. */
  readonly report: R;
  /** For a payload that comes from another envelope: the schema version of that envelope. */
  readonly schemaVersion?: number;
  /** What the assistant said the change does, for the copy. */
  readonly note?: string;
}
export interface Restored {
  readonly kind: KeptVersion['kind'];
  readonly name: string;
  readonly from: KeptVersion;
}
export interface Replaced<R> extends Saved {
  /** The copy of the item from before the write. */
  readonly versionId: string;
  readonly report: R;
}
export type ReplaceResult<R> = Result<Replaced<R>, SaveError>;
/** A restore that brings a deleted item back has no item to keep a copy of first. */
export type RestoreResult = Result<
  Saved & { readonly versionId?: string; readonly report: Restored },
  SaveError
>;

/**
 * The writes to one account. A save makes a new item, so it meets no item that
 * a device edits. A replace is one more writer in the last-write-wins sync: it
 * reads the stored item, lets the caller change it, keeps a copy, and writes
 * only while the stored item is still the one that it read.
 */
export interface AccountStore {
  addLayout(userId: string, layout: unknown): Promise<SaveResult>;
  addDesign(userId: string, design: { name: string; params: unknown }): Promise<SaveResult>;
  /** `by` is the name of the assistant that makes the write. */
  replaceLayout<R>(
    userId: string,
    id: string,
    by: string,
    edit: (stored: StoredLayout) => Result<Edited<R>, string>
  ): Promise<ReplaceResult<R>>;
  /** Deletes a layout as a device does, and keeps a copy of it first. */
  deleteLayout(userId: string, id: string, by: string): Promise<ReplaceResult<{ name: string }>>;
  replaceDesign<R>(
    userId: string,
    id: string,
    by: string,
    edit: (stored: StoredDesign) => Result<Edited<R>, string>
  ): Promise<ReplaceResult<R>>;
  /** Newest first. Null when the store cannot answer. */
  keptVersions(userId: string): Promise<KeptVersion[] | null>;
  /**
   * Writes the item of a kept version over the item as it is now, which becomes
   * a version first. A deleted item comes back as a new item, with no version.
   */
  restoreVersion(userId: string, versionId: string, by: string): Promise<RestoreResult>;
}

type RedisClient = NonNullable<ReturnType<typeof getRedis>>;

const unavailable: SaveError = {
  reason: 'unavailable',
  message: 'The account is not available at this time.',
};

const noAccount: SaveError = { reason: 'unavailable', message: 'The account is not there.' };

const moved = (what: string): SaveError => ({
  reason: 'changed',
  message: `The ${what} changed during this call. Call the tool again.`,
});

const settling = (what: string): SaveError => ({
  reason: 'changed',
  message: `The store still serves the ${what} from before its last change. Wait one minute, then call the tool again.`,
});

// A write puts the blob first and the index entry some milliseconds later. A blob
// that is ahead of its entry for longer than this has no writer left.
const UNFINISHED_MS = 60_000;

const rateLimited = async (userId: string): Promise<SaveError | null> => {
  const rate = await checkRateLimit(userId, 'sync.write');
  return rate.allowed
    ? null
    : {
        reason: 'rate',
        message: `Too many saves. Try again in ${rate.retryAfterSeconds} seconds.`,
      };
};

const deleteFirst = (word: string): string => ` The maker must delete a ${word} first.`;

async function refusePut(
  redis: RedisClient,
  userId: string,
  kind: SyncItemKind,
  built: { readonly sizeBytes: number; readonly meshHashes?: readonly string[] },
  word: string,
  replacingId?: string,
  whenFull = ''
): Promise<SaveError | null> {
  if ((await unheldMeshes(redis, userId, built.meshHashes ?? [])).length > 0) {
    return {
      reason: 'invalid',
      message: `The ${word} names an imported model that the account does not hold.`,
    };
  }
  const quota = await checkQuota(redis, userId, kind, {
    op: 'put',
    sizeBytes: built.sizeBytes,
    ...(replacingId === undefined ? {} : { replacingId }),
  });
  if (quota.ok) return null;
  return {
    reason: 'quota',
    message: `The account is full (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}.${whenFull}`,
  };
}

async function add<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  schemaVersion: number,
  what: string,
  userId: string,
  payload: unknown
): Promise<SaveResult> {
  const redis = getRedis();
  if (redis === null) return err(unavailable);
  const limited = await rateLimited(userId);
  if (limited !== null) return err(limited);
  if ((await redis.exists(userProfileKey(userId))) === 0) return err(noAccount);
  const id = randomUUID();
  const modifiedAt = Date.now();
  const built = resource.buildPut(payload, modifiedAt, id, { schemaVersion });
  if (!built.ok) return err({ reason: 'invalid', message: built.error });
  // A mesh file belongs to the account that uploaded it, and no tool here uploads one.
  if ((built.meshHashes?.length ?? 0) > 0) {
    return err({
      reason: 'invalid',
      message: `A ${what} with an imported model cannot be saved here.`,
    });
  }
  const refusal = await refusePut(
    redis,
    userId,
    resource.kind,
    built,
    what,
    undefined,
    deleteFirst(what)
  );
  if (refusal !== null) return err(refusal);
  await putJson(`users/${userId}/${resource.kind}/${id}.json`, built.envelope);
  await upsertEntry(redis, userId, resource.kind, id, { modifiedAt, sizeBytes: built.sizeBytes });
  recordSyncCommit(resource.kind, 'put');
  return ok({ id, modifiedAt });
}

interface StoredRead<T> {
  readonly redis: RedisClient;
  readonly path: string;
  readonly entry: IndexEntry;
  readonly stored: T;
  readonly etag: string;
}

/** The stored item with the tag of its blob, for a write that happens only over that blob. */
async function readForWrite<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  what: 'layout' | 'design',
  userId: string,
  id: string
): Promise<Result<StoredRead<T>, SaveError>> {
  const redis = getRedis();
  if (redis === null) return err(unavailable);
  const limited = await rateLimited(userId);
  if (limited !== null) return err(limited);
  const gone: SaveError = { reason: 'gone', message: `The account has no ${what} with this id.` };
  if (!resource.isValidId(id)) return err(gone);
  const path = `users/${userId}/${resource.kind}/${id}.json`;
  const entry = await getEntry(redis, userId, resource.kind, id);
  if (entry === null || entry.deletedAt !== undefined) return err(gone);
  const read = await getJsonVersion<T>(path);
  if (read === null) return err(gone);
  if (read === 'stale') return err(settling(what));
  if (read.value.modifiedAt === entry.modifiedAt) {
    return ok({ redis, path, entry, stored: read.value, etag: read.etag });
  }
  const unfinished =
    read.value.modifiedAt < entry.modifiedAt || Date.now() - read.uploadedAt <= UNFINISHED_MS;
  if (unfinished) return err(moved(what));
  // No device knows of this blob, and each later call would wait for its entry. The entry takes it up.
  const caughtUp: IndexEntry = { modifiedAt: read.value.modifiedAt, sizeBytes: read.sizeBytes };
  if (!(await upsertEntryIf(redis, userId, resource.kind, id, entry, caughtUp))) {
    return err(moved(what));
  }
  return ok({ redis, path, entry: caughtUp, stored: read.value, etag: read.etag });
}

async function remove<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  what: 'layout' | 'design',
  versions: VersionStore,
  userId: string,
  id: string,
  by: string,
  nameIn: (stored: T) => string
): Promise<ReplaceResult<{ name: string }>> {
  const read = await readForWrite(resource, what, userId, id);
  if (!read.ok) return read;
  const { redis, path, entry, stored, etag } = read.value;
  // The app refuses to delete its last layout, and has no screen for a library with none.
  const index = await getIndex(redis, userId, resource.kind);
  if (Object.values(index).filter((one) => one.deletedAt === undefined).length <= 1) {
    return err({
      reason: 'refused',
      message: `This is the only ${ITEM_WORD[what]} in the account, and the app keeps one at least.`,
    });
  }
  const name = nameIn(stored);
  const kept = await versions.keep(
    userId,
    { kind: what, itemId: id, name, cause: 'delete', by },
    stored
  );
  if (!kept.ok) return kept;
  // A device that wrote after the read has a new blob, and that blob stays.
  if (!(await deleteBlobIfMatch(path, etag))) {
    await versions.drop(userId, kept.value.id).catch(() => undefined);
    return err(moved(what));
  }
  // modifiedAt comes from a device clock, which can run ahead of this one.
  const deletedAt = Math.max(Date.now(), entry.modifiedAt + 1);
  let deleted = true;
  try {
    // A device that wrote after the delete owns the index entry, and its item stays.
    deleted = await upsertEntryIf(redis, userId, resource.kind, id, entry, {
      modifiedAt: deletedAt,
      sizeBytes: 0,
      deletedAt,
    });
  } finally {
    await versions.confirm(userId, kept.value).catch(() => undefined);
  }
  // A device that deleted the item also leaves this copy as the only way back.
  if (!deleted && (await isLive(redis, userId, resource.kind, id))) {
    await versions.itemIsBack(userId, id, kept.value.createdAt).catch(() => undefined);
  }
  recordSyncCommit(resource.kind, 'delete');
  return ok({ id, modifiedAt: deletedAt, versionId: kept.value.id, report: { name } });
}

async function isLive(
  redis: RedisClient,
  userId: string,
  kind: SyncItemKind,
  id: string
): Promise<boolean> {
  const entry = await getEntry(redis, userId, kind, id);
  return entry !== null && entry.deletedAt === undefined;
}

/** Writes a kept item as a new item in the place of one that is deleted. */
async function revive<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  versions: VersionStore,
  redis: RedisClient,
  userId: string,
  version: KeptVersion,
  payload: unknown,
  schemaVersion: unknown,
  entry: IndexEntry | null
): Promise<RestoreResult> {
  const what = version.kind;
  const id = version.itemId;
  // A delete that starts after this moment has a newer copy, which keeps its room.
  const started = Date.now();
  const limited = await rateLimited(userId);
  if (limited !== null) return err(limited);
  if ((await redis.exists(userProfileKey(userId))) === 0) return err(noAccount);
  // A write that is newer than the deletion replaces it on each device.
  const modifiedAt = Math.max(Date.now(), (entry?.modifiedAt ?? 0) + 1);
  const built = resource.buildPut(
    payload,
    modifiedAt,
    id,
    typeof schemaVersion === 'number' ? { schemaVersion } : {}
  );
  if (!built.ok) return err({ reason: 'invalid', message: built.error });
  // A live entry with no blob counts for the account already.
  const refusal = await refusePut(
    redis,
    userId,
    resource.kind,
    built,
    ITEM_WORD[what],
    id,
    deleteFirst(ITEM_WORD[what])
  );
  if (refusal !== null) return err(refusal);
  const path = `users/${userId}/${resource.kind}/${id}.json`;
  // A blob in the place of a deleted item is a write that brings it back: of a
  // device, or of a restore that did not reach the index.
  const there = await getJsonVersion<T>(path);
  if (there === 'stale') return err(settling(what));
  if (there !== null) {
    const ahead = there.value.modifiedAt > (entry?.modifiedAt ?? 0);
    if (ahead && Date.now() - there.uploadedAt > UNFINISHED_MS) {
      const listed = await upsertEntryIf(redis, userId, resource.kind, id, entry, {
        modifiedAt: there.value.modifiedAt,
        sizeBytes: there.sizeBytes,
      });
      if (listed) await versions.itemIsBack(userId, id, started).catch(() => undefined);
    }
    return err(moved(what));
  }
  try {
    await putJson(path, built.envelope);
  } catch (error) {
    // The put writes only where no blob is, so a device that wrote after the look fails it.
    if ((await headBlob(path)) !== null) return err(moved(what));
    throw error;
  }
  const listed = await upsertEntryIf(redis, userId, resource.kind, id, entry, {
    modifiedAt,
    sizeBytes: built.sizeBytes,
  });
  if (listed || (await isLive(redis, userId, resource.kind, id))) {
    await versions.itemIsBack(userId, id, started).catch(() => undefined);
  }
  recordSyncCommit(resource.kind, 'put');
  return ok({
    id,
    modifiedAt,
    report: { kind: what, name: nameOf(payload), from: version },
  });
}

async function replace<T extends SyncEnvelope, R>(
  resource: SyncResourceConfig<T>,
  what: 'layout' | 'design',
  versions: VersionStore,
  userId: string,
  id: string,
  by: string,
  edit: (stored: T) => Result<Edited<R>, string>,
  cause: KeptVersion['cause'] = 'change'
): Promise<ReplaceResult<R>> {
  const read = await readForWrite(resource, what, userId, id);
  if (!read.ok) return read;
  const { redis, path, entry, stored, etag } = read.value;

  const edited = edit(stored);
  if (!edited.ok) return err({ reason: 'refused', message: edited.error });
  const { payload, name, report, note, schemaVersion = stored.schemaVersion } = edited.value;
  // modifiedAt comes from a device clock, which can run ahead of this one.
  const modifiedAt = Math.max(Date.now(), entry.modifiedAt + 1);
  // An older schema version says that a missing field is unknown, not cleared.
  // The write keeps it, so no device clears a field that an older app never sent.
  const built = resource.buildPut(payload, modifiedAt, id, { schemaVersion });
  if (!built.ok) return err({ reason: 'invalid', message: built.error });
  const refusal = await refusePut(redis, userId, resource.kind, built, what, id);
  if (refusal !== null) return err(refusal);
  const kept = await versions.keep(
    userId,
    { kind: what, itemId: id, name, cause, by, ...(note === undefined ? {} : { note }) },
    stored
  );
  if (!kept.ok) return kept;
  // The write happens only while the blob is the one that was read, so it
  // replaces no write of a device and no write of a second assistant call.
  // A put that throws can be there or not, so its copy stays, as pending.
  if (!(await putJsonIfMatch(path, built.envelope, etag))) {
    await versions.drop(userId, kept.value.id).catch(() => undefined);
    return err(moved(what));
  }
  try {
    // A device that wrote or deleted after this write owns the index entry.
    await upsertEntryIf(redis, userId, resource.kind, id, entry, {
      modifiedAt,
      sizeBytes: built.sizeBytes,
    });
  } finally {
    await versions.confirm(userId, kept.value).catch(() => undefined);
  }
  recordSyncCommit(resource.kind, 'put');
  return ok({ id, modifiedAt, versionId: kept.value.id, report });
}

function sameBut(a: unknown, b: unknown, skip: readonly string[]): boolean {
  const rest = (value: unknown): unknown =>
    typeof value === 'object' && value !== null
      ? Object.fromEntries(Object.entries(value).filter(([key]) => !skip.includes(key)))
      : value;
  return isDeepStrictEqual(rest(a), rest(b));
}

// A kept design can be the bare settings of an old app, and the sync store writes a wrapper
// around them. A compare of two designs needs both in the form that the store writes now.
function designAsStored(design: unknown, id: string): unknown {
  const built = designs.buildPut(design, 0, id, {});
  return built.ok ? (JSON.parse(JSON.stringify(built.envelope.design)) as unknown) : design;
}

const nameOf = (payload: unknown): string => {
  const name = (payload as { name?: unknown } | null)?.name;
  return typeof name === 'string' ? name : '';
};

async function restore(
  versions: VersionStore,
  userId: string,
  versionId: string,
  by: string
): Promise<RestoreResult> {
  const copy = await versions.read(userId, versionId);
  if (copy === 'unavailable') return err(unavailable);
  if (copy === null) {
    return err({
      reason: 'gone',
      message: 'The account keeps no version with this id. list_versions gives the ids.',
    });
  }
  const { version } = copy;
  const word = ITEM_WORD[version.kind];
  const envelope =
    typeof copy.envelope === 'object' && copy.envelope !== null
      ? (copy.envelope as Record<string, unknown>)
      : null;
  const keptPayload = envelope?.[version.kind];
  if (envelope === null || keptPayload === undefined) {
    return err({ reason: 'invalid', message: 'The server cannot read this version.' });
  }
  const { schemaVersion } = envelope;
  const redis = getRedis();
  if (redis === null) return err(unavailable);
  const bringBack = (entry: IndexEntry | null): Promise<RestoreResult> =>
    version.kind === 'layout'
      ? revive(layouts, versions, redis, userId, version, keptPayload, schemaVersion, entry)
      : revive(designs, versions, redis, userId, version, keptPayload, schemaVersion, entry);
  const kind = version.kind === 'layout' ? layouts.kind : designs.kind;
  const entry = await getEntry(redis, userId, kind, version.itemId);
  if (entry === null || entry.deletedAt !== undefined) return bringBack(entry);
  const form = (payload: unknown): unknown =>
    version.kind === 'design' ? designAsStored(payload, version.itemId) : payload;
  const keptNow = form(keptPayload);
  let detail: SaveError['detail'];
  const edit = (stored: unknown): Result<Edited<Restored>, string> => {
    const now = form(stored);
    if (isDeepStrictEqual(now, keptNow)) {
      detail = 'same';
      return err(`The ${word} is as this version has it already.`);
    }
    // A change of the settings of a bin design also moves its variants and its linked
    // bins, and only the app does that.
    if (version.kind === 'design' && !sameBut(now, keptNow, ['name', 'tags'])) {
      detail = 'settings';
      return err(
        'The settings of this bin design changed after the version, and a restore puts back only the name and the tags of a bin design. Call rename_item or tag_design.'
      );
    }
    return ok({
      payload: keptPayload,
      name: nameOf(stored),
      // A device reads a missing field of an older schema version as unknown, not cleared.
      // The kept item has the fields of its own version, so the write says that version.
      ...(typeof schemaVersion === 'number' ? { schemaVersion } : {}),
      report: { kind: version.kind, name: nameOf(keptPayload), from: version },
    });
  };
  // The entry is live at this moment. A delete that starts after it has a newer copy.
  const live = Date.now();
  const restored =
    version.kind === 'layout'
      ? await replace(
          layouts,
          'layout',
          versions,
          userId,
          version.itemId,
          by,
          (stored) => edit(stored.layout),
          'restore'
        )
      : await replace(
          designs,
          'design',
          versions,
          userId,
          version.itemId,
          by,
          (stored) => edit(stored.design),
          'restore'
        );
  if (restored.ok) {
    // A device can bring a deleted item back, and no call here sees that write.
    await versions.itemIsBack(userId, version.itemId, live).catch(() => undefined);
    return restored;
  }
  if (restored.error.reason === 'refused' && detail !== undefined) {
    return err({ ...restored.error, detail });
  }
  if (restored.error.reason !== 'gone') return restored;
  // The entry was live and the item is not there: a device deleted it in the time
  // between, or its blob is gone under a live entry. The restore is the later write.
  return bringBack(await getEntry(redis, userId, kind, version.itemId));
}

export function accountStore(versions: VersionStore): AccountStore {
  return {
    keptVersions: (userId) => versions.list(userId),
    restoreVersion: (userId, versionId, by) => restore(versions, userId, versionId, by),
    addLayout: (userId, layout) => add(layouts, SCHEMA_VERSION, 'layout', userId, layout),
    addDesign: (userId, design) =>
      add(designs, DESIGN_SCHEMA_VERSION, 'design', userId, { ...design, tags: [] }),
    replaceLayout: (userId, id, by, edit) =>
      replace(layouts, 'layout', versions, userId, id, by, (envelope) =>
        edit({ id, modifiedAt: envelope.modifiedAt, layout: envelope.layout })
      ),
    deleteLayout: (userId, id, by) =>
      remove(layouts, 'layout', versions, userId, id, by, (envelope) => nameOf(envelope.layout)),
    replaceDesign: (userId, id, by, edit) =>
      replace(designs, 'design', versions, userId, id, by, (envelope) =>
        edit({ id, modifiedAt: envelope.modifiedAt, design: envelope.design })
      ),
  };
}

export const syncStore: AccountStore = accountStore(redisVersions);
