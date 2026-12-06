import { randomUUID } from 'node:crypto';
import { err, ok } from '../agent/index.js';
import type { Result } from '../agent/index.js';
import {
  resource as designs,
  SCHEMA_VERSION as DESIGN_SCHEMA_VERSION,
} from '../../sync/designs/[id].js';
import { resource as layouts, SCHEMA_VERSION } from '../../sync/layouts/[id].js';
import type { SyncEnvelope, SyncResourceConfig } from '../../sync/lib/resourceHandler.js';
import { getJson, putJson } from '../blobStore.js';
import { unheldMeshes } from '../meshIndex.js';
import { checkQuota } from '../quota.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { userAssistantWriteLockKey } from '../redisKeys.js';
import { recordSyncCommit } from '../serverEvents.js';
import { getEntry, upsertEntry } from '../userIndex.js';
import { redisVersions } from './versionStore.js';
import type { VersionStore } from './versionStore.js';

export type SaveRefusal = 'unavailable' | 'rate' | 'invalid' | 'quota' | 'gone' | 'changed';

export interface Saved {
  readonly id: string;
  readonly modifiedAt: number;
}
export interface SaveError {
  readonly reason: SaveRefusal;
  readonly message: string;
}
export type SaveResult = Result<Saved, SaveError>;

/** What a write to an item that the account has must know. */
export interface Replace {
  /** The stored time of the copy that the new one came from. */
  readonly from: number;
  /** The name of the item, for the copy that the server keeps first. */
  readonly name: string;
  /** The name of the assistant that makes the write. */
  readonly by: string;
}
export interface Replaced extends Saved {
  /** The copy of the item from before the write. */
  readonly versionId: string;
}
export type ReplaceResult = Result<Replaced, SaveError>;

/**
 * The writes to one account. A save makes a new item, so it meets no item that
 * a device edits. A replace is one more writer in the last-write-wins sync: it
 * keeps a copy first, and refuses when the item moved after the caller read it.
 */
export interface AccountStore {
  addLayout(userId: string, layout: unknown): Promise<SaveResult>;
  addDesign(userId: string, design: { name: string; params: unknown }): Promise<SaveResult>;
  replaceLayout(
    userId: string,
    id: string,
    layout: unknown,
    replace: Replace
  ): Promise<ReplaceResult>;
}

const refused = (reason: SaveRefusal, message: string): SaveResult => err({ reason, message });

async function add<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  schemaVersion: number,
  what: string,
  userId: string,
  payload: unknown
): Promise<SaveResult> {
  const redis = getRedis();
  if (redis === null) return refused('unavailable', 'The account is not available at this time.');
  const rate = await checkRateLimit(userId, 'sync.write');
  if (!rate.allowed) {
    return refused('rate', `Too many saves. Try again in ${rate.retryAfterSeconds} seconds.`);
  }
  const id = randomUUID();
  const modifiedAt = Date.now();
  const built = resource.buildPut(payload, modifiedAt, id, { schemaVersion });
  if (!built.ok) return refused('invalid', built.error);
  // A mesh file belongs to the account that uploaded it, and no tool here uploads one.
  if ((built.meshHashes?.length ?? 0) > 0) {
    return refused('invalid', `A ${what} with an imported model cannot be saved here.`);
  }
  const quota = await checkQuota(redis, userId, resource.kind, {
    op: 'put',
    sizeBytes: built.sizeBytes,
  });
  if (!quota.ok) {
    return refused(
      'quota',
      `The account is full (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}. The maker must delete a ${what} first.`
    );
  }
  await putJson(`users/${userId}/${resource.kind}/${id}.json`, built.envelope);
  await upsertEntry(redis, userId, resource.kind, id, { modifiedAt, sizeBytes: built.sizeBytes });
  recordSyncCommit(resource.kind, 'put');
  return ok({ id, modifiedAt });
}

const WRITE_LOCK_MS = 30_000;
const RELEASE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function replace<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  what: 'layout' | 'design',
  versions: VersionStore,
  userId: string,
  id: string,
  payload: unknown,
  { from, name, by }: Replace
): Promise<ReplaceResult> {
  const refuse = (reason: SaveRefusal, message: string): ReplaceResult => err({ reason, message });
  const redis = getRedis();
  if (redis === null) return refuse('unavailable', 'The account is not available at this time.');
  const rate = await checkRateLimit(userId, 'sync.write');
  if (!rate.allowed) {
    return refuse('rate', `Too many saves. Try again in ${rate.retryAfterSeconds} seconds.`);
  }
  const gone = (): ReplaceResult => refuse('gone', `The account has no ${what} with this id.`);
  const moved = (): ReplaceResult =>
    refuse(
      'changed',
      `The ${what} changed after this call read it, so nothing changed. Call the tool again.`
    );
  if (!resource.isValidId(id)) return gone();

  // Two assistant writes to one item must not both pass the checks below. A
  // device does not take this lock: the second read of the index is for it.
  const lockKey = userAssistantWriteLockKey(userId, resource.kind, id);
  const token = randomUUID();
  if ((await redis.set(lockKey, token, 'PX', WRITE_LOCK_MS, 'NX')) !== 'OK') return moved();
  try {
    const path = `users/${userId}/${resource.kind}/${id}.json`;
    const entry = await getEntry(redis, userId, resource.kind, id);
    if (entry === null || entry.deletedAt !== undefined) return gone();
    if (entry.modifiedAt !== from) return moved();
    const stored = await getJson<T>(path);
    if (stored === null) return gone();
    // A device writes the blob before the index, so the two can differ for a moment.
    if (stored.modifiedAt !== from) return moved();
    // modifiedAt comes from a device clock, which can run ahead of this one.
    const modifiedAt = Math.max(Date.now(), from + 1);
    // An older schema version says that a missing field is unknown, not cleared.
    // The write keeps it, so no device clears a field that an older app never sent.
    const built = resource.buildPut(payload, modifiedAt, id, {
      schemaVersion: stored.schemaVersion,
    });
    if (!built.ok) return refuse('invalid', built.error);
    if ((await unheldMeshes(redis, userId, built.meshHashes ?? [])).length > 0) {
      return refuse(
        'invalid',
        `The ${what} names an imported model that the account does not hold.`
      );
    }
    const quota = await checkQuota(redis, userId, resource.kind, {
      op: 'put',
      sizeBytes: built.sizeBytes,
      replacingId: id,
    });
    if (!quota.ok) {
      return refuse(
        'quota',
        `The account is full (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}.`
      );
    }
    const kept = await versions.keep(
      userId,
      { kind: what, itemId: id, name, cause: 'change', by },
      stored
    );
    if (!kept.ok) return kept;
    // The copy took time. A device that wrote in that time must not lose its write.
    const now = await getEntry(redis, userId, resource.kind, id);
    if (now === null || now.deletedAt !== undefined || now.modifiedAt !== from) return moved();
    await putJson(path, built.envelope, { allowOverwrite: true });
    await upsertEntry(redis, userId, resource.kind, id, { modifiedAt, sizeBytes: built.sizeBytes });
    recordSyncCommit(resource.kind, 'put');
    return ok({ id, modifiedAt, versionId: kept.value.id });
  } finally {
    // A lock that stays expires by itself.
    await redis.eval(RELEASE_LUA, 1, lockKey, token).catch(() => undefined);
  }
}

export function accountStore(versions: VersionStore): AccountStore {
  return {
    addLayout: (userId, layout) => add(layouts, SCHEMA_VERSION, 'layout', userId, layout),
    addDesign: (userId, design) =>
      add(designs, DESIGN_SCHEMA_VERSION, 'design', userId, { ...design, tags: [] }),
    replaceLayout: (userId, id, layout, write) =>
      replace(layouts, 'layout', versions, userId, id, layout, write),
  };
}

export const syncStore: AccountStore = accountStore(redisVersions);
