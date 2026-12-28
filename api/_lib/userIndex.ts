import type { Redis } from 'ioredis';
import {
  userIndexKey,
  userIndexUpdatedAtKey,
  userTombstoneSweepKey,
  type SyncItemKind,
} from './redisKeys.js';
import { execPipeline } from './redisPipeline.js';

export type { SyncItemKind } from './redisKeys.js';

/**
 * Per-item index entry stored as a JSON-encoded value in the user's
 * `users:{uid}:index:{kind}` hash.
 *
 *   modifiedAt  — ms since epoch, the LWW comparison value
 *   sizeBytes   — payload size, used by quota math (excluded for tombstones)
 *   deletedAt   — present only for tombstones; swept after TOMBSTONE_RETENTION_MS
 */
export interface IndexEntry {
  modifiedAt: number;
  sizeBytes: number;
  deletedAt?: number;
  designId?: string;
}

/** {@link getIndex} for several kinds. */
export async function getIndexes<K extends SyncItemKind>(
  redis: Redis,
  userId: string,
  kinds: readonly K[]
): Promise<Record<K, Record<string, IndexEntry>>> {
  const entries = await Promise.all(
    kinds.map(async (kind) => [kind, await getIndex(redis, userId, kind)] as const)
  );
  return Object.fromEntries(entries) as Record<K, Record<string, IndexEntry>>;
}

/**
 * Read every entry in a user's index hash. Returns an empty object if the
 * user has nothing of this kind yet.
 */
export async function getIndex(
  redis: Redis,
  userId: string,
  kind: SyncItemKind
): Promise<Record<string, IndexEntry>> {
  const raw = await redis.hgetall(userIndexKey(userId, kind));
  const out: Record<string, IndexEntry> = {};
  for (const [id, encoded] of Object.entries(raw)) {
    const parsed = parseEntry(encoded);
    if (parsed) out[id] = parsed;
  }
  return out;
}

/** Read a single entry. Returns null if absent or malformed. */
export async function getEntry(
  redis: Redis,
  userId: string,
  kind: SyncItemKind,
  id: string
): Promise<IndexEntry | null> {
  const raw = await redis.hget(userIndexKey(userId, kind), id);
  if (raw === null) return null;
  return parseEntry(raw);
}

// The manifest answers 304 up to and including the time that a client has, so each
// write has to leave a later one, whatever order writes land in.
const RAISE_LUA = `
local function raise(key, now)
  local last = tonumber(redis.call("GET", key) or "0") or 0
  redis.call("SET", key, string.format("%.0f", math.max(tonumber(now), last + 1)))
end
`;
const RAISE_UPDATED_AT_LUA = `${RAISE_LUA}
raise(KEYS[1], ARGV[1])
return 1
`;

// An item can come back between the sweep's read and its delete.
const DELETE_UNCHANGED_LUA = `
for at = 1, #ARGV, 2 do
  if redis.call('HGET', KEYS[1], ARGV[at]) == ARGV[at + 1] then
    redis.call('HDEL', KEYS[1], ARGV[at])
  end
end
return 1
`;

/**
 * Insert or replace an entry, atomically bumping `indexUpdatedAt` so
 * `/api/sync/manifest` can serve `If-Modified-Since` 304s without reading
 * the hash. Opportunistically sweeps the kind's tombstones past
 * `TOMBSTONE_RETENTION_MS`, but at most once every `SWEEP_INTERVAL_SECONDS` —
 * otherwise every write would HGETALL the index just to discover there's
 * nothing to clean up.
 */
export async function upsertEntry(
  redis: Redis,
  userId: string,
  kind: SyncItemKind,
  id: string,
  entry: IndexEntry
): Promise<void> {
  const now = Date.now();
  const stale = (await reserveSweep(redis, userId, kind))
    ? await findStaleTombstones(redis, userId, kind, now)
    : [];
  const pipeline = redis.pipeline();
  pipeline.hset(userIndexKey(userId, kind), id, JSON.stringify(entry));
  if (stale.length > 0) {
    pipeline.eval(DELETE_UNCHANGED_LUA, 1, userIndexKey(userId, kind), ...stale.flat());
  }
  pipeline.eval(RAISE_UPDATED_AT_LUA, 1, userIndexUpdatedAtKey(userId), String(now));
  await execPipeline(pipeline, 'userIndex pipeline failed');
}

const UPSERT_IF_LUA = `${RAISE_LUA}
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if ARGV[2] == '' then
  if raw then return 0 end
else
  if not raw then return 0 end
  local read, stored = pcall(cjson.decode, raw)
  if not read or type(stored) ~= 'table' then return 0 end
  local deletedAt = type(stored.deletedAt) == 'number' and stored.deletedAt or -1
  if stored.modifiedAt ~= tonumber(ARGV[2]) or deletedAt ~= tonumber(ARGV[3]) then return 0 end
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[4])
raise(KEYS[2], ARGV[5])
return 1
`;

/**
 * Writes `entry` only while the stored entry is still `expected` (null: no
 * entry). The compare and the write are one step, so the write goes over no
 * entry that another writer put there after the caller's read. False when it
 * did not write.
 */
export async function upsertEntryIf(
  redis: Redis,
  userId: string,
  kind: SyncItemKind,
  id: string,
  expected: IndexEntry | null,
  entry: IndexEntry
): Promise<boolean> {
  const wrote = await redis.eval(
    UPSERT_IF_LUA,
    2,
    userIndexKey(userId, kind),
    userIndexUpdatedAtKey(userId),
    id,
    expected === null ? '' : String(expected.modifiedAt),
    String(expected?.deletedAt ?? -1),
    JSON.stringify(entry),
    String(Date.now())
  );
  return wrote === 1;
}

/**
 * Corrects the size in an entry, for `sync-admin`, which prints it as a shell
 * command. KEYS: the index and its time. ARGV: the item's id, its size and the
 * `modifiedAt` that the size was measured at. The time comes from Redis, as
 * `date` gives no milliseconds on macOS.
 */
export const RESIZE_ENTRY_LUA = `${RAISE_LUA}
local raw = redis.call("HGET", KEYS[1], ARGV[1])
if not raw then return "absent" end
local entry = cjson.decode(raw)
if entry.modifiedAt ~= tonumber(ARGV[3]) then return "stale-modifiedAt" end
entry.sizeBytes = tonumber(ARGV[2])
redis.call("HSET", KEYS[1], ARGV[1], cjson.encode(entry))
local time = redis.call("TIME")
raise(KEYS[2], time[1] * 1000 + math.floor(time[2] / 1000))
return "ok"
`;

// 90 days covers the longest legitimate offline propagation window for a
// dormant device to still pick up deletes; beyond that the tombstone just
// bloats every manifest poll.
export const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;

// Bounded growth between sweeps is tiny (one tombstone per delete) and
// amortizes the HGETALL cost.
const SWEEP_INTERVAL_SECONDS = 60 * 60;

/**
 * Per kind: a write only sees the tombstones of its own, so one kind's sweep
 * must not use up another's turn.
 */
async function reserveSweep(redis: Redis, userId: string, kind: SyncItemKind): Promise<boolean> {
  const key = userTombstoneSweepKey(userId, kind);
  return (await redis.set(key, '1', 'EX', SWEEP_INTERVAL_SECONDS, 'NX')) === 'OK';
}

async function findStaleTombstones(
  redis: Redis,
  userId: string,
  kind: SyncItemKind,
  now: number
): Promise<[id: string, encoded: string][]> {
  const raw = await redis.hgetall(userIndexKey(userId, kind));
  const stale: [id: string, encoded: string][] = [];
  for (const [id, encoded] of Object.entries(raw)) {
    // Substring check avoids JSON.parse on every live entry.
    if (!encoded.includes('"deletedAt"')) continue;
    const parsed = parseEntry(encoded);
    if (!parsed?.deletedAt) continue;
    if (now - parsed.deletedAt > TOMBSTONE_RETENTION_MS) stale.push([id, encoded]);
  }
  if (kind !== 'designs' || stale.length === 0) return stale;
  const versions = Object.values(await getIndex(redis, userId, 'designVersions'));
  const named = new Set(versions.map((version) => version.designId));
  return stale.filter(([id]) => !named.has(id));
}

/**
 * Mark an entry as a tombstone. Tombstones replace the live entry in the
 * same hash so manifest/poll logic doesn't have to merge two stores.
 *
 * `sizeBytes` is preserved as 0 — quota math excludes tombstones, but
 * keeping the field present means the on-the-wire shape is uniform.
 */
export async function tombstone(
  redis: Redis,
  userId: string,
  kind: SyncItemKind,
  id: string,
  deletedAt: number
): Promise<void> {
  await upsertEntry(redis, userId, kind, id, {
    modifiedAt: deletedAt,
    sizeBytes: 0,
    deletedAt,
  });
}

/**
 * Read the last-mutation timestamp used by the manifest's
 * `If-Modified-Since` cache. Returns 0 if the user has never written.
 */
export async function getIndexUpdatedAt(redis: Redis, userId: string): Promise<number> {
  const raw = await redis.get(userIndexUpdatedAtKey(userId));
  if (raw === null) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseEntry(raw: string): IndexEntry | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Partial<IndexEntry>;
    // Reject NaN/Infinity — they would corrupt LWW comparisons (NaN
    // compares false to everything) and quota math (Infinity makes the
    // total unboundedly wrong). Same posture as `getIndexUpdatedAt`.
    if (!Number.isFinite(record.modifiedAt)) return null;
    if (!Number.isFinite(record.sizeBytes)) return null;
    if (record.deletedAt !== undefined && !Number.isFinite(record.deletedAt)) return null;
    return record as IndexEntry;
  } catch {
    return null;
  }
}
