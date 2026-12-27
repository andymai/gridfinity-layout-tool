/**
 * Storage helpers for community print reports.
 *
 * Unlike designs, a print has no blob half: the whole record is small and
 * bounded (enum settings, a 200-char note, at most four photo URLs), so it
 * lives entirely in one Redis hash. The per-design ZSET provides both ordering
 * and the distinct-printer count, and the card hash carries a mirrored `prints`
 * counter so the gallery list index can show "printed by N" without reading
 * every print.
 */

import { createHash } from 'node:crypto';
import type { ChainableCommander, Redis } from 'ioredis';
import {
  communityDesignKey,
  communityPrintKey,
  communityPrintLockKey,
  communityPrintReportsKey,
  communityPrintedKey,
  communityPrintsIndexKey,
  communityPrintsKey,
  sessionKey,
} from './redisKeys.js';
import { acquireLock } from './redisLock.js';
import { REPORT_THRESHOLD } from './contentFilter.js';
import type {
  CommunityPrintFitVerdict,
  CommunityPrintMaterial,
} from './communityPrintValidation.js';
import {
  COMMUNITY_PRINT_FIT_VERDICTS,
  COMMUNITY_PRINT_MATERIALS,
} from './communityPrintValidation.js';

/** Mirrors CommunityPrintStatus in `src/shared/types/communityPrint.ts`. */
export type CommunityPrintStatus = 'live' | 'hidden' | 'removed';

export interface CommunityPrintRecord {
  designId: string;
  authorPublicId: string;
  authorName: string;
  photos: string[];
  /**
   * Browsing-sized copies, one per photo and in the same order; '' where a
   * photo predates the field. Same length as `photos` by construction — the
   * write path builds both in one pass — so an index into one is valid in the
   * other and a reader can pick per photo without a lookup.
   */
  photoThumbs: string[];
  /** null throughout when the reporter did not say; excluded from the modes and medians. */
  material: CommunityPrintMaterial | null;
  nozzleMm: number | null;
  layerHeightMm: number | null;
  printMinutes: number | null;
  filamentGrams: number | null;
  printer: string | null;
  /** '' unless `printer` is 'other'. */
  printerOther: string;
  fitVerdict: CommunityPrintFitVerdict;
  note: string;
  /** Bumped on every edit that uploads photos, so replaced photos get fresh immutable URLs. */
  rev: number;
  createdAt: number;
  updatedAt: number;
  status: CommunityPrintStatus;
}

/**
 * Print photo paths carry the same salted segment as design assets and for the
 * same reason: blobs are world-readable and the store hostname leaks through
 * every thumbnail URL, so a path derivable from public ids alone would let
 * anyone fetch a hidden print's photos directly, bypassing the API's
 * moderation 404.
 */
function printPathSecret(designId: string, authorPublicId: string): string {
  const salt = process.env.TOKEN_SALT;
  if (!salt) {
    throw new Error('TOKEN_SALT is required to derive community print blob paths');
  }
  return createHash('sha256')
    .update(`${salt}:community-print:${designId}:${authorPublicId}`)
    .digest('hex')
    .slice(0, 16);
}

export function communityPrintPhotoBlobPath(
  designId: string,
  authorPublicId: string,
  rev: number,
  index: number
): string {
  const secret = printPathSecret(designId, authorPublicId);
  return `community/prints/${designId}-${authorPublicId}-${secret}-${rev}-${index}.webp`;
}

/**
 * The browsing-sized copy sits beside its photo under the same salted secret,
 * so a hidden print's thumbnails are no more guessable than its photos.
 */
export function communityPrintThumbBlobPath(
  designId: string,
  authorPublicId: string,
  rev: number,
  index: number
): string {
  const secret = printPathSecret(designId, authorPublicId);
  return `community/prints/${designId}-${authorPublicId}-${secret}-${rev}-${index}-t.webp`;
}

/** What the path of every photo and thumbnail of a print report starts with. */
export function communityPrintBlobPrefix(designId: string, authorPublicId: string): string {
  return `community/prints/${designId}-${authorPublicId}-`;
}

function isMaterial(value: string): value is CommunityPrintMaterial {
  return (COMMUNITY_PRINT_MATERIALS as readonly string[]).includes(value);
}

function isFitVerdict(value: string): value is CommunityPrintFitVerdict {
  return (COMMUNITY_PRINT_FIT_VERDICTS as readonly string[]).includes(value);
}

/**
 * An unreported measurement round-trips as ''. The hash holds only strings and
 * `Number('')` is 0, so reading one back as a number would put a nozzle nobody
 * measured into the modes and medians as if it had been.
 *
 * A corrupt field reads as unreported for the same reason, since `Number('x')`
 * is NaN and NaN is not null: it would survive the absence filter, group with
 * itself in `modeOf` (Map keys use SameValueZero) and win, and reach the client
 * as JSON `null`, which `formatMillimetres` renders as "0mm".
 */
function readOptionalNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function writeOptionalNumber(value: number | null): string {
  return value === null ? '' : String(value);
}

function parseStatus(status: string | null | undefined): CommunityPrintStatus | null {
  return status === 'live' || status === 'hidden' || status === 'removed' ? status : null;
}

function parsePrint(fields: Record<string, string | undefined>): CommunityPrintRecord | null {
  if (fields.designId === undefined || fields.authorPublicId === undefined) return null;
  const status = parseStatus(fields.status);
  if (status === null) return null;
  const rawMaterial = fields.material ?? '';
  const fitVerdict = fields.fitVerdict ?? '';
  // A record whose enum fields no longer parse is malformed rather than
  // defaultable: silently coercing it to 'pla'/'as-designed' would feed a
  // fabricated value into the aggregate summary. '' is the distinct case of a
  // reporter who did not say, and stays out of the aggregate instead.
  if (rawMaterial !== '' && !isMaterial(rawMaterial)) return null;
  if (!isFitVerdict(fitVerdict)) return null;
  const material = rawMaterial === '' ? null : rawMaterial;
  const parseUrlArray = (raw: string | undefined): string[] => {
    try {
      const parsed: unknown = JSON.parse(raw ?? '[]');
      return Array.isArray(parsed)
        ? parsed.filter((url): url is string => typeof url === 'string')
        : [];
    } catch {
      return [];
    }
  };
  const photos = parseUrlArray(fields.photos);
  // Normalised to the photo count on read, so every record — including the
  // ones written before this field existed — satisfies the same-length
  // invariant and a reader can index one from the other without checking.
  const storedThumbs = parseUrlArray(fields.photoThumbs);
  const photoThumbs = photos.map((_, index) => storedThumbs[index] ?? '');
  const printer = fields.printer ?? '';
  return {
    designId: fields.designId,
    authorPublicId: fields.authorPublicId,
    authorName: fields.authorName ?? '',
    photos,
    photoThumbs,
    material,
    nozzleMm: readOptionalNumber(fields.nozzleMm),
    layerHeightMm: readOptionalNumber(fields.layerHeightMm),
    printMinutes: readOptionalNumber(fields.printMinutes),
    filamentGrams: readOptionalNumber(fields.filamentGrams),
    printer: printer === '' ? null : printer,
    printerOther: fields.printerOther ?? '',
    fitVerdict,
    note: fields.note ?? '',
    rev: Number(fields.rev ?? 1),
    createdAt: Number(fields.createdAt ?? 0),
    updatedAt: Number(fields.updatedAt ?? 0),
    status,
  };
}

/** Longer than a request can run (`maxDuration` in vercel.json). */
const PRINT_LOCK_TTL_MS = 65_000;

/**
 * Runs `write` as the only writer of this report, or gives false while another
 * one runs. Two at the same time would both start from the same record, and one
 * could then delete a photo that the other one keeps.
 */
export async function lockCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string,
  write: () => Promise<void>
): Promise<boolean> {
  const lockKey = communityPrintLockKey(designId, authorPublicId);
  const release = await acquireLock(redis, lockKey, PRINT_LOCK_TTL_MS);
  if (release === null) return false;
  try {
    await write();
  } finally {
    await release();
  }
  return true;
}

function printFields(record: Omit<CommunityPrintRecord, 'status'>): Record<string, string> {
  return {
    designId: record.designId,
    authorPublicId: record.authorPublicId,
    authorName: record.authorName,
    photos: JSON.stringify(record.photos),
    photoThumbs: JSON.stringify(record.photoThumbs),
    material: record.material ?? '',
    nozzleMm: writeOptionalNumber(record.nozzleMm),
    layerHeightMm: writeOptionalNumber(record.layerHeightMm),
    printMinutes: writeOptionalNumber(record.printMinutes),
    filamentGrams: writeOptionalNumber(record.filamentGrams),
    printer: record.printer ?? '',
    printerOther: record.printerOther,
    fitVerdict: record.fitVerdict,
    note: record.note,
    rev: String(record.rev),
    createdAt: String(record.createdAt),
    updatedAt: String(record.updatedAt),
  };
}

// One script, because reports can hide the print at any moment: an edit must
// leave the status alone, and must not list the print again. HSETNX gives a new
// print its status. The reporter set outlives a print that its owner deletes, so
// a print posted again after enough reports starts hidden. It is counted here
// because a report can arrive while the new photos upload, when there is no
// print to hide. The session check shares the step because account deletion
// removes the sessions before the reports: a report saved after that would stay
// public with no account behind it.
const SAVE_PRINT = `
if redis.call('EXISTS', KEYS[4]) == 0 then
  return 'signed-out'
end
local reported = redis.call('SCARD', KEYS[5]) >= tonumber(ARGV[1])
redis.call('HSETNX', KEYS[1], 'status', reported and 'hidden' or 'live')
redis.call('HSET', KEYS[1], unpack(ARGV, 5))
local status = redis.call('HGET', KEYS[1], 'status')
if status == 'live' then
  redis.call('ZADD', KEYS[2], ARGV[2], ARGV[3])
end
redis.call('SADD', KEYS[3], ARGV[4])
return status`;

interface PrintSaveRedis extends Redis {
  communityPrintSave(
    printKey: string,
    printsKey: string,
    printedKey: string,
    accountSessionKey: string,
    reportsKey: string,
    reportThreshold: number,
    createdAt: number,
    authorPublicId: string,
    designId: string,
    ...fields: string[]
  ): Promise<string>;
}

/**
 * Stores a print with its place in the lists, and gives the status that it has
 * after that. Stores nothing once the session is gone.
 */
export async function saveCommunityPrint(
  redis: Redis,
  record: Omit<CommunityPrintRecord, 'status'>,
  account: { readonly userId: string; readonly sessionToken: string }
): Promise<CommunityPrintStatus | 'signed-out'> {
  const { designId, authorPublicId } = record;
  const client = redis as PrintSaveRedis;
  if (typeof client.communityPrintSave !== 'function') {
    client.defineCommand('communityPrintSave', { numberOfKeys: 5, lua: SAVE_PRINT });
  }
  const status = await client.communityPrintSave(
    communityPrintKey(designId, authorPublicId),
    communityPrintsKey(designId),
    communityPrintedKey(account.userId),
    sessionKey(account.sessionToken),
    communityPrintReportsKey(designId, authorPublicId),
    REPORT_THRESHOLD,
    record.createdAt,
    authorPublicId,
    designId,
    ...Object.entries(printFields(record)).flat()
  );
  if (status === 'signed-out') return status;
  return parseStatus(status) ?? 'hidden';
}

export async function readCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string
): Promise<CommunityPrintRecord | null> {
  const fields = await redis.hgetall(communityPrintKey(designId, authorPublicId));
  if (Object.keys(fields).length === 0) return null;
  return parsePrint(fields);
}

/**
 * Pipelined HGETALL for a page of printers. Positional like `readCommunityCards`:
 * a missing or malformed hash yields null at its index rather than shifting the
 * page, so the caller's ordering from the ZSET is preserved.
 */
export async function readCommunityPrints(
  redis: Redis,
  designId: string,
  authorPublicIds: readonly string[]
): Promise<(CommunityPrintRecord | null)[]> {
  if (authorPublicIds.length === 0) return [];
  const pipeline = redis.pipeline();
  for (const authorPublicId of authorPublicIds) {
    pipeline.hgetall(communityPrintKey(designId, authorPublicId));
  }
  const results = await pipeline.exec();
  if (results === null) {
    throw new Error('Community print read failed: redis connection lost');
  }
  return results.map(([error, value]) => {
    if (error || typeof value !== 'object' || value === null) return null;
    return parsePrint(value as Record<string, string | undefined>);
  });
}

/** Newest first, matching the design list's default ordering. */
export async function listCommunityPrinterIds(
  redis: Redis,
  designId: string,
  offset: number,
  limit: number
): Promise<string[]> {
  return redis.zrevrange(communityPrintsKey(designId), offset, offset + limit - 1);
}

export async function countCommunityPrints(redis: Redis, designId: string): Promise<number> {
  return redis.zcard(communityPrintsKey(designId));
}

async function execPrintPipeline(pipeline: ChainableCommander, context: string): Promise<void> {
  const results = await pipeline.exec();
  if (results === null) {
    throw new Error(`${context}: redis connection lost`);
  }
  for (const [err] of results) {
    if (err) {
      throw new Error(`${context}: ${err.message}`);
    }
  }
}

// One script, because a print can outlive its design: a design deleted between
// the check and the HSET would come back as a hash with only `prints` in it.
const SYNC_PRINT_COUNT = `
local count = redis.call('ZCARD', KEYS[1])
if redis.call('EXISTS', KEYS[2]) == 1 then
  redis.call('HSET', KEYS[2], 'prints', count)
  redis.call('ZADD', KEYS[3], 'XX', count, ARGV[1])
end
return count`;

interface PrintCountRedis extends Redis {
  communityPrintCountSync(
    printsKey: string,
    designKey: string,
    indexKey: string,
    designId: string
  ): Promise<number>;
}

/**
 * Re-derive the design's print count from the ZSET and mirror it onto the card
 * hash and the prints sort index. Writes nothing when the card is gone.
 *
 * Recomputed from ZCARD rather than incremented, so an edit (which must not
 * change the count), a retried delete, or a moderation hide all converge on the
 * truth instead of drifting the way a counter would.
 *
 * The index ZADD uses XX (update-score-only, never add), mirroring the like
 * toggle: a print on a design that moderation already dropped from the indexes
 * must not resurrect it into the gallery.
 */
export async function syncCommunityPrintCount(redis: Redis, designId: string): Promise<number> {
  const client = redis as PrintCountRedis;
  if (typeof client.communityPrintCountSync !== 'function') {
    client.defineCommand('communityPrintCountSync', { numberOfKeys: 3, lua: SYNC_PRINT_COUNT });
  }
  return client.communityPrintCountSync(
    communityPrintsKey(designId),
    communityDesignKey(designId),
    communityPrintsIndexKey(),
    designId
  );
}

export function communityPrintAssetUrls(
  print: Pick<CommunityPrintRecord, 'photos' | 'photoThumbs'>
): string[] {
  return [...print.photos, ...print.photoThumbs].filter((url) => url !== '');
}

/**
 * Remove one print entirely: hash, per-design ZSET membership, and the
 * printer's reverse index. The caller owns blob cleanup and the count sync,
 * because a delete triggered by moderation keeps different bookkeeping from an
 * owner delete.
 */
export async function deleteCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string,
  userId: string
): Promise<void> {
  const pipeline = redis.pipeline();
  pipeline.del(communityPrintKey(designId, authorPublicId));
  pipeline.zrem(communityPrintsKey(designId), authorPublicId);
  pipeline.srem(communityPrintedKey(userId), designId);
  await execPrintPipeline(pipeline, 'Community print delete failed');
}

// Reports do not take the print lock, so an owner's delete can run between their
// check and this write. Each of the two checks the status in its own step:
// otherwise a hide would bring a deleted print back as a hash with only the
// status in it, or a delete would remove a print that is under review.
const HIDE_PRINT = `
if redis.call('HGET', KEYS[1], 'status') ~= 'live' then
  return 0
end
redis.call('HSET', KEYS[1], 'status', 'hidden', 'hiddenReason', 'reports', 'hiddenReasonCategory', ARGV[2])
redis.call('ZREM', KEYS[2], ARGV[1])
return 1`;

const DELETE_LIVE_PRINT = `
if redis.call('HGET', KEYS[1], 'status') ~= 'live' then
  return 0
end
redis.call('DEL', KEYS[1])
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('SREM', KEYS[3], ARGV[2])
return 1`;

const WITHDRAW_PRINT = `
if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('HSET', KEYS[1], 'status', 'removed') end
redis.call('ZREM', KEYS[2], ARGV[1])`;

interface PrintStatusRedis extends Redis {
  communityPrintWithdraw(
    printKey: string,
    printsKey: string,
    authorPublicId: string
  ): Promise<null>;
  communityPrintHide(
    printKey: string,
    printsKey: string,
    authorPublicId: string,
    reasonCategory: string
  ): Promise<number>;
  communityPrintDeleteLive(
    printKey: string,
    printsKey: string,
    printedKey: string,
    authorPublicId: string,
    designId: string
  ): Promise<number>;
}

/**
 * Hides a live print after reports, or gives false when it is not live any
 * more. The hash stays, so the owner still sees their report and cannot post it
 * again.
 */
export async function hideCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string,
  reasonCategory: string
): Promise<boolean> {
  const client = redis as PrintStatusRedis;
  if (typeof client.communityPrintHide !== 'function') {
    client.defineCommand('communityPrintHide', { numberOfKeys: 2, lua: HIDE_PRINT });
  }
  const hidden = await client.communityPrintHide(
    communityPrintKey(designId, authorPublicId),
    communityPrintsKey(designId),
    authorPublicId,
    reasonCategory
  );
  return hidden === 1;
}

/** Ends the public view of a print in any status. The hash still names its photos. */
export async function withdrawCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string
): Promise<void> {
  const client = redis as PrintStatusRedis;
  if (typeof client.communityPrintWithdraw !== 'function') {
    client.defineCommand('communityPrintWithdraw', { numberOfKeys: 2, lua: WITHDRAW_PRINT });
  }
  await client.communityPrintWithdraw(
    communityPrintKey(designId, authorPublicId),
    communityPrintsKey(designId),
    authorPublicId
  );
}

/**
 * The owner's delete: like `deleteCommunityPrint`, but gives false and keeps a
 * print that is not live. Account deletion removes a print in any status.
 */
export async function deleteLiveCommunityPrint(
  redis: Redis,
  designId: string,
  authorPublicId: string,
  userId: string
): Promise<boolean> {
  const client = redis as PrintStatusRedis;
  if (typeof client.communityPrintDeleteLive !== 'function') {
    client.defineCommand('communityPrintDeleteLive', { numberOfKeys: 3, lua: DELETE_LIVE_PRINT });
  }
  const deleted = await client.communityPrintDeleteLive(
    communityPrintKey(designId, authorPublicId),
    communityPrintsKey(designId),
    communityPrintedKey(userId),
    authorPublicId,
    designId
  );
  return deleted === 1;
}

export interface CommunityPrintSummary {
  count: number;
  asDesigned: number;
  adjusted: number;
  didNotFit: number;
  commonMaterial: CommunityPrintMaterial | null;
  commonLayerHeightMm: number | null;
  medianPrintMinutes: number | null;
  medianFilamentGrams: number | null;
}

function modeOf<T>(values: readonly T[]): T | null {
  if (values.length === 0) return null;
  const counts = new Map<T, number>();
  let best: T = values[0];
  let bestCount = 0;
  for (const value of values) {
    const next = (counts.get(value) ?? 0) + 1;
    counts.set(value, next);
    // Strict > keeps the first-seen value on a tie, which for a list ordered
    // newest-first means the tiebreak favours the most recent practice.
    if (next > bestCount) {
      best = value;
      bestCount = next;
    }
  }
  return best;
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Rollup shown above the print list.
 *
 * Modes and medians rather than means throughout: one printer reporting a
 * 40-hour job (they printed twelve at once) would drag an average print time
 * into uselessness, while the median still answers "what should I expect".
 */
export function summarizeCommunityPrints(
  prints: readonly CommunityPrintRecord[]
): CommunityPrintSummary {
  const live = prints.filter((print) => print.status === 'live');
  // Unreported values have to leave the sample BEFORE the aggregate. `modeOf`
  // is generic over `T | null`, so a field most reporters skipped would elect
  // `null` as its own mode and typecheck while doing it.
  const reported = <T>(pick: (print: CommunityPrintRecord) => T | null): T[] =>
    live.map(pick).filter((value): value is T => value !== null);
  // NaN needs the same treatment for the same reason, and is not covered by the
  // null filter: `Map` keys compare with SameValueZero, so NaNs group together
  // and can carry a mode outright. Guarded at this one chokepoint rather than
  // per field, which is how filament ended up the only one that was safe.
  const measured = (pick: (print: CommunityPrintRecord) => number | null): number[] =>
    reported(pick).filter((value) => Number.isFinite(value));

  return {
    count: live.length,
    asDesigned: live.filter((print) => print.fitVerdict === 'as-designed').length,
    adjusted: live.filter((print) => print.fitVerdict === 'adjusted').length,
    didNotFit: live.filter((print) => print.fitVerdict === 'did-not-fit').length,
    commonMaterial: modeOf(reported((print) => print.material)),
    commonLayerHeightMm: modeOf(measured((print) => print.layerHeightMm)),
    medianPrintMinutes: medianOf(measured((print) => print.printMinutes)),
    medianFilamentGrams: medianOf(measured((print) => print.filamentGrams)),
  };
}

// One script each. Whatever takes a print down clears the cover once, right
// after: a cover set from an earlier look at the print would stay behind that,
// and a clear from an earlier look at the cover would drop a newer choice.
const SET_COVER = `
if redis.call('EXISTS', KEYS[1]) == 0 or redis.call('HGET', KEYS[2], 'status') ~= 'live' then
  return 0
end
for _, photo in ipairs(cjson.decode(redis.call('HGET', KEYS[2], 'photos') or '[]')) do
  if photo == ARGV[1] then
    redis.call('HSET', KEYS[1], 'coverPhotoUrl', ARGV[1], 'coverPhotoThumbUrl', ARGV[2])
    return 1
  end
end
return 0`;

// Both fields go: the browsing copy is the one that the gallery card reads.
const CLEAR_COVER = `
local cover = redis.call('HGET', KEYS[1], 'coverPhotoUrl')
if not cover or cover == '' then return 0 end
local gone = ARGV[1] ~= '' and string.find(cover, ARGV[1], 1, true)
for i = 2, #ARGV do gone = gone or cover == ARGV[i] end
if not gone then return 0 end
redis.call('HSET', KEYS[1], 'coverPhotoUrl', '', 'coverPhotoThumbUrl', '')
return 1`;

interface CoverRedis extends Redis {
  communityCoverSet(
    designKey: string,
    printKey: string,
    photoUrl: string,
    thumbUrl: string
  ): Promise<number>;
  communityCoverClear(designKey: string, path: string, ...photos: string[]): Promise<number>;
}

/** Makes a photo of a print the cover of its design, or gives false when the print is not live or has no such photo. */
export async function setCommunityCover(
  redis: Redis,
  print: Pick<CommunityPrintRecord, 'designId' | 'authorPublicId'>,
  photoUrl: string,
  thumbUrl: string
): Promise<boolean> {
  const client = redis as CoverRedis;
  if (typeof client.communityCoverSet !== 'function') {
    client.defineCommand('communityCoverSet', { numberOfKeys: 2, lua: SET_COVER });
  }
  const set = await client.communityCoverSet(
    communityDesignKey(print.designId),
    communityPrintKey(print.designId, print.authorPublicId),
    photoUrl,
    thumbUrl
  );
  return set === 1;
}

/**
 * Drop the design's promoted cover when it came from a print that is no longer
 * publicly visible.
 *
 * Without this, hiding a print leaves its photo on the design's card: the most
 * public surface in the app would keep showing an image moderation just took
 * down, which defeats the report path entirely. The account-deletion cascade
 * needs the same guarantee for a deleted user's photos, which is why this lives
 * here rather than beside the one handler that used to own it.
 */
export async function clearCommunityCoverIfFromPhotos(
  redis: Redis,
  designId: string,
  photos: readonly string[]
): Promise<void> {
  if (photos.length === 0) return;
  await clearCommunityCover(redis, designId, '', photos);
}

/**
 * The same for every photo that a person ever posted for the design. An edit
 * that failed after its save can leave the cover on a photo that the report no
 * longer names.
 */
export async function clearCommunityCoverIfFromPrint(
  redis: Redis,
  print: Pick<CommunityPrintRecord, 'designId' | 'authorPublicId' | 'photos'>
): Promise<void> {
  const path = `/${communityPrintBlobPrefix(print.designId, print.authorPublicId)}`;
  await clearCommunityCover(redis, print.designId, path, print.photos);
}

async function clearCommunityCover(
  redis: Redis,
  designId: string,
  path: string,
  photos: readonly string[]
): Promise<void> {
  const client = redis as CoverRedis;
  if (typeof client.communityCoverClear !== 'function') {
    client.defineCommand('communityCoverClear', { numberOfKeys: 1, lua: CLEAR_COVER });
  }
  await client.communityCoverClear(communityDesignKey(designId), path, ...photos);
}
