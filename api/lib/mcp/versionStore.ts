import { randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
import { err, ok } from '../agent/index.js';
import type { Result } from '../agent/index.js';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { userProfileKey, userVersionCopyKey, userVersionsKey } from '../redisKeys.js';
import type { SaveError } from './accountStore.js';

export const VERSION_LIMITS = {
  KEPT: 50,
  KEPT_DAYS: 30,
  /** The most that one stored copy takes, after compression. */
  COPY_BYTES_MAX: 256_000,
  /** The most that the copies of one account take together. */
  ACCOUNT_BYTES_MAX: 4_000_000,
  /**
   * The copy of a deleted item is the only way back for that item, so no other
   * copy pushes it out. These two keep room for the copies of changes.
   */
  DELETED_KEPT: 25,
  DELETED_BYTES_MAX: 2_000_000,
} as const;

const TEXT_MAX = 200;

const keptVersion = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(['layout', 'design']),
  itemId: z.string().min(1).max(64),
  /** The name of the item when the server kept the copy. */
  name: z.string().max(TEXT_MAX),
  /** What the assistant did to the item after the copy. */
  cause: z.enum(['change', 'delete', 'restore']),
  /** The name of the assistant, as the maker saw it at consent. */
  by: z.string().max(TEXT_MAX),
  createdAt: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  /** What the assistant said its change does. */
  note: z.string().max(TEXT_MAX).optional(),
  /** There until the write that the copy is for happened. For some minutes, such a copy does not count for the limits. */
  pending: z.literal(true).optional(),
  /** On the copy of a deleted item that is there again: the copy counts as the copy of a change. */
  restored: z.literal(true).optional(),
});
export type KeptVersion = z.infer<typeof keptVersion>;
export type VersionDraft = Omit<KeptVersion, 'id' | 'createdAt' | 'bytes' | 'pending' | 'restored'>;

export const ITEM_WORD = { layout: 'layout', design: 'bin design' } as const;

export interface KeptCopy {
  readonly version: KeptVersion;
  /** The stored envelope of the item, as it was before the write. */
  readonly envelope: unknown;
}

/**
 * The copies of items from before an assistant changed or deleted them. A copy
 * does not depend on its item, so it is there after a delete also.
 */
export interface VersionStore {
  /** Keeps a pending copy. Call `confirm` after the write, or `drop` when it did not happen. */
  keep(
    userId: string,
    draft: VersionDraft,
    envelope: unknown
  ): Promise<Result<KeptVersion, SaveError>>;
  /** The write happened: the copy counts from now on, and the oldest copies past the limits go. */
  confirm(userId: string, version: KeptVersion): Promise<void>;
  /** Removes a copy whose write did not happen. */
  drop(userId: string, id: string): Promise<void>;
  /**
   * A deleted item is there again, so the copies of its deletes until `before`
   * give their room for deleted items back. The copy of a later delete keeps it.
   */
  itemIsBack(userId: string, itemId: string, before: number): Promise<void>;
  /**
   * The versions that count for the limits, newest first: the copy of a write
   * in progress is not in the list. Null when the store cannot answer.
   */
  list(userId: string): Promise<KeptVersion[] | null>;
  read(userId: string, id: string): Promise<KeptCopy | null | 'unavailable'>;
}

type Redis = NonNullable<ReturnType<typeof getRedis>>;

const KEPT_SECONDS = VERSION_LIMITS.KEPT_DAYS * 24 * 60 * 60;
// A write takes seconds. A copy that is pending after this time lost its call, and its
// write can be there, so the copy stays and counts for the limits from then on.
const PENDING_MS = 5 * 60 * 1000;

// One step, so that a deleted account gets no copy when requests overlap, and so
// that deletes at the same moment do not pass the limits for deleted items
// together. A pending copy counts there also: its delete can be there.
const KEEP_LUA = `
if redis.call('EXISTS', KEYS[2]) == 0 then return 0 end
if tonumber(ARGV[5]) > 0 then
  local count = 0
  local bytes = tonumber(ARGV[7])
  for _, json in ipairs(redis.call('HVALS', KEYS[1])) do
    local read, version = pcall(cjson.decode, json)
    if read and type(version) == 'table' and version.cause == 'delete' and version.restored ~= true
      and type(version.createdAt) == 'number' and version.createdAt >= tonumber(ARGV[8]) then
      count = count + 1
      bytes = bytes + (tonumber(version.bytes) or 0)
    end
  end
  if count >= tonumber(ARGV[5]) or bytes > tonumber(ARGV[6]) then return -1 end
end
redis.call('SET', KEYS[3], ARGV[3], 'EX', ARGV[4])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return 1
`;

// A record that the account deletion removed must not come back.
const CONFIRM_LUA = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
return 1
`;

interface VersionCommands extends Redis {
  versionConfirm(versionsKey: string, id: string, record: string): Promise<number>;
  versionKeep(
    versionsKey: string,
    profileKey: string,
    copyKey: string,
    id: string,
    record: string,
    copy: string,
    ttlSeconds: number,
    deletedMax: number,
    deletedBytesMax: number,
    bytes: number,
    oldestCounted: number
  ): Promise<number>;
}

function commands(redis: Redis): VersionCommands {
  const client = redis as VersionCommands;
  if (typeof client.versionKeep !== 'function') {
    client.defineCommand('versionKeep', { numberOfKeys: 3, lua: KEEP_LUA });
    client.defineCommand('versionConfirm', { numberOfKeys: 1, lua: CONFIRM_LUA });
  }
  return client;
}

// The limit of a client name counts graphemes, and one grapheme can take many code units.
function clipped(text: string): string {
  let out = '';
  for (const character of text) {
    if (out.length + character.length > TEXT_MAX) break;
    out += character;
  }
  return out;
}

function parsed(json: string): KeptVersion | null {
  try {
    const read = keptVersion.safeParse(JSON.parse(json));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

// One transaction: the account deletion finds a copy only through its record.
async function removeVersions(redis: Redis, userId: string, ids: readonly string[]): Promise<void> {
  await redis
    .multi()
    .del(...ids.map((id) => userVersionCopyKey(userId, id)))
    .hdel(userVersionsKey(userId), ...ids)
    .exec();
}

const holdsDeletedItem = (version: KeptVersion): boolean =>
  version.cause === 'delete' && version.restored !== true;

// A copy for a write that can still fail must not push an older copy out.
const inProgress = (version: KeptVersion, now: number): boolean =>
  version.pending === true && now - version.createdAt <= PENDING_MS;

/** Removes the versions past the limits, with their copies. Returns the others, newest first. */
async function trimToLimits(redis: Redis, userId: string, now: number): Promise<KeptVersion[]> {
  const key = userVersionsKey(userId);
  const live: KeptVersion[] = [];
  const dead: string[] = [];
  for (const [id, json] of Object.entries(await redis.hgetall(key))) {
    const version = parsed(json);
    if (version === null || now - version.createdAt > KEPT_SECONDS * 1000) dead.push(id);
    else live.push(version);
  }
  live.sort((a, b) => b.createdAt - a.createdAt);
  const counted = live.filter((version) => !inProgress(version, now));
  let count = 0;
  let bytes = 0;
  const over = new Set<string>();
  // The copies of deleted items take their room first, so a copy of a change pushes none out.
  for (const version of [
    ...counted.filter(holdsDeletedItem),
    ...counted.filter((one) => !holdsDeletedItem(one)),
  ]) {
    count += 1;
    bytes += version.bytes;
    if (count > VERSION_LIMITS.KEPT || bytes > VERSION_LIMITS.ACCOUNT_BYTES_MAX) {
      over.add(version.id);
    }
  }
  dead.push(...over);
  if (dead.length > 0) {
    await removeVersions(redis, userId, dead);
  }
  return live.filter((version) => !over.has(version.id));
}

/**
 * Removes each copy of a deleted account. Call it after the profile key is
 * gone: from then on `keep` adds nothing, so no copy comes into being behind it.
 */
export async function dropAccountVersions(redis: Redis, userId: string): Promise<void> {
  const key = userVersionsKey(userId);
  const ids = await redis.hkeys(key);
  await redis.del(key, ...ids.map((id) => userVersionCopyKey(userId, id)));
}

export const redisVersions: VersionStore = {
  async keep(userId, draft, envelope) {
    const redis = getRedis();
    if (redis === null) {
      return err({ reason: 'unavailable', message: 'The account is not available at this time.' });
    }
    const copy = gzipSync(JSON.stringify(envelope)).toString('base64');
    const bytes = Buffer.byteLength(copy, 'utf8');
    if (bytes > VERSION_LIMITS.COPY_BYTES_MAX) {
      return err({
        reason: 'invalid',
        message: 'The item is too large for the server to keep a copy of it first.',
      });
    }
    const now = Date.now();
    const record = keptVersion.safeParse({
      ...draft,
      name: clipped(draft.name),
      by: clipped(draft.by),
      ...(draft.note === undefined ? {} : { note: clipped(draft.note) }),
      id: randomUUID(),
      createdAt: now,
      bytes,
      pending: true,
    });
    if (!record.success) {
      return err({ reason: 'invalid', message: 'The server cannot keep a copy of this item.' });
    }
    const version = record.data;
    const added = await commands(redis).versionKeep(
      userVersionsKey(userId),
      userProfileKey(userId),
      userVersionCopyKey(userId, version.id),
      version.id,
      JSON.stringify(version),
      copy,
      KEPT_SECONDS,
      draft.cause === 'delete' ? VERSION_LIMITS.DELETED_KEPT : 0,
      VERSION_LIMITS.DELETED_BYTES_MAX,
      bytes,
      now - KEPT_SECONDS * 1000
    );
    if (added === -1) {
      return err({
        reason: 'quota',
        message: `The server keeps the copies of ${VERSION_LIMITS.DELETED_KEPT} deleted items at most, each for ${VERSION_LIMITS.KEPT_DAYS} days, and it has no room for one more now. The maker can delete the item in the app.`,
      });
    }
    if (added !== 1) {
      return err({ reason: 'unavailable', message: 'The account is not there.' });
    }
    return ok(version);
  },

  async confirm(userId, { pending: _pending, ...version }) {
    const redis = getRedis();
    if (redis === null) return;
    // The write happened, so a failure here does not become the answer. The copy stays, as pending.
    try {
      await commands(redis).versionConfirm(
        userVersionsKey(userId),
        version.id,
        JSON.stringify(version)
      );
      await trimToLimits(redis, userId, Date.now());
    } catch (error) {
      logger.warn('version confirm failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },

  async drop(userId, id) {
    const redis = getRedis();
    if (redis !== null) await removeVersions(redis, userId, [id]);
  },

  async itemIsBack(userId, itemId, before) {
    const redis = getRedis();
    if (redis === null) return;
    const key = userVersionsKey(userId);
    for (const json of Object.values(await redis.hgetall(key))) {
      const version = parsed(json);
      if (version === null || version.itemId !== itemId || !holdsDeletedItem(version)) continue;
      if (version.createdAt > before) continue;
      await commands(redis).versionConfirm(
        key,
        version.id,
        JSON.stringify({ ...version, restored: true })
      );
    }
  },

  async list(userId) {
    const redis = getRedis();
    if (redis === null) return null;
    const now = Date.now();
    return (await trimToLimits(redis, userId, now)).filter((version) => !inProgress(version, now));
  },

  async read(userId, id) {
    const redis = getRedis();
    if (redis === null) return 'unavailable';
    const record = await redis.hget(userVersionsKey(userId), id);
    const version = record === null ? null : parsed(record);
    if (version === null || Date.now() - version.createdAt > KEPT_SECONDS * 1000) return null;
    const copy = await redis.get(userVersionCopyKey(userId, id));
    if (copy === null) return null;
    try {
      const envelope: unknown = JSON.parse(gunzipSync(Buffer.from(copy, 'base64')).toString());
      return { version, envelope };
    } catch {
      return null;
    }
  },
};
