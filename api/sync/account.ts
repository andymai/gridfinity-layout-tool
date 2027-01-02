import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { ErrorCode, sendError, serverError } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { endAccountSessions, markAccountDeletion } from '../_lib/accountDeletion.js';
import { clearSessionCookie, readSessionCookie } from '../_lib/cookies.js';
import { beforeDeadline, deleteBlobs, fewAtOnce, listBlobPaths } from '../_lib/blobStore.js';
import {
  legacyTombstoneSweptAtKey,
  communityAuthorKey,
  communityDesignKey,
  communityIndexKey,
  communityLikedKey,
  communityLikesKey,
  communityPrintedKey,
  communityPrintKey,
  communityPrintReportedKey,
  communityPrintReportsKey,
  communityPublishedKey,
  communityReportedKey,
  communityReportsKey,
  SYNC_ITEM_KINDS,
  syncItemBlobPath,
  userIndexKey,
  userIndexUpdatedAtKey,
  userMeshesKey,
  userMeshUsageKey,
  userProfileKey,
  userProposalsKey,
  userTombstoneSweepKey,
} from '../_lib/redisKeys.js';
import { releaseAllAccountMeshes } from '../_lib/meshIndex.js';
import {
  communityDesignBlobPrefixes,
  readCommunityDesignBlob,
  type CommunityDesignRecord,
} from '../_lib/communityStore.js';
import {
  clearCommunityCoverIfFromPrint,
  communityPrintAssetUrls,
  communityPrintBlobPrefix,
  deleteCommunityPrint,
  readCommunityPrint,
  syncCommunityPrintCount,
  withdrawCommunityPrint,
  type CommunityPrintRecord,
} from '../_lib/communityPrintStore.js';
import { removeCommunityDesignState, withdrawCommunityDesign } from '../_lib/communityRemoval.js';
import { deriveAuthorPublicId } from '../_lib/communityIds.js';
import { releaseKofiPayers } from '../_lib/credits/kofiPayer.js';
import { forgetLedger } from '../_lib/credits/ledger.js';
import { dropAccountVersions } from '../_lib/mcp/versionStore.js';
import { revokeAllGrants } from '../_lib/oauth/store.js';
import { dropAccountWallRecord, unlinkSupporterAccount } from '../_lib/supporterLink.js';
import { isSameSession, namedSession } from '../_lib/session.js';
import { requireSyncContext } from './_lib/requireSyncContext.js';

const FILES_DEADLINE_MS = 40_000;

/**
 * DELETE /api/sync/account
 *
 * Hard-delete the signed-in user's account. The cascade order matters:
 *
 *   1. Sessions   : mark the account as deleted, then DEL session:{token} for every
 *                   token in the user's set and for the one of this request (so other
 *                   tabs/devices flip to anonymous on next sync). A request that is
 *                   under way reads the mark after its writes and takes them back.
 *   2. Blobs      : del() every synced item of each kind, then whatever is left
 *                   under users/{userId}/
 *   3. Community  : delete each published design (thumbnail/mesh blobs, then the
 *                   record blob that names them, then the card hash, per-design
 *                   sets, membership in the parent's children set, the reverse
 *                   set of each liker and reporter, sort-index memberships),
 *                   un-like everything in the reverse liked set, un-report
 *                   everything in the reverse reported set
 *   3c. Meshes    : leave every stored mesh file's holder set
 *   4. KV keys    : drop indexes, profile, indexUpdatedAt,
 *                   tombstone sweeps, held meshes, liked/published/reported
 *                   sets, author set. Then end the sessions that began meanwhile
 *   4b. Assistants: end every OAuth grant, so each connected assistant loses access,
 *                   and drop the copies kept before the writes of assistants
 *   5. Cookie     : clear the session cookie on the responding device, unless the body
 *                   names the session
 *
 * A body `{ userId, signedInAt }` names the session that the person was asked
 * about. The cookie can belong to another account by now, after a sign-in in
 * another tab, and that one must stay.
 *
 * Deny-list membership survives deletion on purpose: the userId is a
 * deterministic hash of the OAuth identity, so deleting the account and
 * signing back in would otherwise reset a publishing ban. The set stores
 * only that pseudonymous hash.
 *
 * A file that cannot be deleted does not stop the rest, but the answer is then
 * an error, and a repeat after a new sign-in finishes the work. For that repeat,
 * whatever names a leftover file stays: a published design or a print report
 * keeps its state while one of its files is there, but out of public view, which
 * ends before the first file goes. The synced items need no such record, because
 * the prefix finds them. Their indexes always go, or the next
 * sign-in would list deleted items.
 *
 * The files get FILES_DEADLINE_MS of the 60s that a function may run, so that
 * the rest of the cascade still runs when the store does not answer.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const context = await requireSyncContext(req, res, ['DELETE'], 'sync.write');
  if (!context) return;
  const { session, redis } = context;

  const { userId } = session;
  const named = namedSession(req.body);
  if (named && !isSameSession(session, named)) {
    sendError(res, 409, ErrorCode.VALIDATION_ERROR, 'Somebody else is signed in now.');
    return;
  }

  const deadline = AbortSignal.timeout(FILES_DEADLINE_MS);
  try {
    // 1. Cascade-delete every active session for this user.
    await markAccountDeletion(redis, userId);
    await endAccountSessions(redis, userId, readSessionCookie(req));
    // An error in a later step must not leave an assistant with access.
    await revokeAllGrants(redis, userId);

    // The public view ends first, because the file store can stall.
    const publishedIds = await withdrawPublished(redis, userId);
    const authorPublicId = deriveAuthorPublicId(userId);
    const withdrawnPrints =
      authorPublicId === null ? null : await withdrawPrints(redis, userId, authorPublicId);

    // 2. Delete the file of every synced item.
    const syncedGone = await deleteSyncedFiles(redis, userId, deadline);

    // 3. Community cascade. The record blob is read first because it names the
    //    designs that a design remixes.
    const records = await Promise.all(
      publishedIds.map((id) => readCommunityDesignSafe(id, userId, deadline))
    );

    await fewAtOnce([...publishedIds.entries()], async ([i, id]) => {
      const record = records[i];
      if (await deleteDesignFiles(id, record, deadline)) {
        await removeCommunityDesignState(redis, id, record, userId);
      }
    });
    // Each finished design left the list. One can be new there: a publish that was
    // under way when the sessions ended.
    const designsLeft = (await withdrawPublished(redis, userId)).length;

    const likedIds = await redis.smembers(communityLikedKey(userId));
    for (const likedId of likedIds) {
      const removed = await redis.srem(communityLikesKey(likedId), userId);
      // The SREM result gates the decrement so a replayed cascade can't
      // double-decrement a surviving design's like count.
      if (removed > 0 && (await redis.hexists(communityDesignKey(likedId), 'likes')) === 1) {
        // A13: clamp at zero and rescore the likes index, matching the Lua
        // toggle. Only a still-live design is rescored (a plain ZADD would
        // resurrect a hidden/removed design into the likes sort).
        let likes = await redis.hincrby(communityDesignKey(likedId), 'likes', -1);
        if (likes < 0) {
          await redis.hset(communityDesignKey(likedId), { likes: '0' });
          likes = 0;
        }
        if ((await redis.hget(communityDesignKey(likedId), 'status')) === 'live') {
          await redis.zadd(communityIndexKey('likes'), likes, likedId);
        }
      }
    }

    const reportedIds = await redis.smembers(communityReportedKey(userId));
    for (const reportedId of reportedIds) {
      await redis.srem(communityReportsKey(reportedId), userId);
    }

    // 3b. Community prints. A print report carries the user's display name and
    //     their uploaded photos and is served publicly for any still-live
    //     design, so a deletion request that skipped it would leave the most
    //     personally-identifiable content of all in place. The two reverse
    //     indexes exist for exactly this cascade (see redisKeys.ts).
    //     Prints are addressed by the SALTED author id, so an unset or rotated
    //     TOKEN_SALT means we cannot name this user's print keys at all. The
    //     reverse index is then the only handle left on those records, and
    //     dropping it below would orphan the photos permanently.
    const prints =
      authorPublicId === null || withdrawnPrints === null
        ? {
            purged: false,
            photosLeft: (await redis.exists(communityPrintedKey(userId))) > 0,
          }
        : await purgeCommunityPrints(redis, userId, authorPublicId, withdrawnPrints, deadline);

    const printReportedIds = await redis.smembers(communityPrintReportedKey(userId));
    for (const printId of printReportedIds) {
      // Members are `${designId}:${authorPublicId}`; the author id is the last
      // segment, and a design id never contains ':'.
      const separator = printId.lastIndexOf(':');
      if (separator <= 0) continue;
      await redis.srem(
        communityPrintReportsKey(printId.slice(0, separator), printId.slice(separator + 1)),
        userId
      );
    }

    // 3b. Pull the badge and take the account's own name off the wall, so that a
    //     deletion that fails in a later step shows neither. A Ko-fi link stays
    //     until the call after the profile.
    await unlinkSupporterAccount(redis, userId);

    // 3c. Leave every stored mesh file's holder set. The files themselves are
    //     shared by content hash across accounts, so they are not ours to delete.
    //     This must stay after step 1: a mesh upload records its hold only if
    //     its session still exists, so once sessions are gone no in-flight
    //     upload can add a hold behind this release.
    await releaseAllAccountMeshes(redis, userId);

    // 4. Drop all per-user KV state in one DEL.
    await redis.del(
      ...SYNC_ITEM_KINDS.map((kind) => userIndexKey(userId, kind)),
      userIndexUpdatedAtKey(userId),
      userProfileKey(userId),
      legacyTombstoneSweptAtKey(userId),
      ...SYNC_ITEM_KINDS.map((kind) => userTombstoneSweepKey(userId, kind)),
      userMeshesKey(userId),
      userMeshUsageKey(userId),
      userProposalsKey(userId),
      communityLikedKey(userId),
      ...(designsLeft > 0 ? [] : [communityPublishedKey(userId)]),
      communityReportedKey(userId),
      communityPrintReportedKey(userId),
      ...(prints.purged ? [communityPrintedKey(userId)] : []),
      ...(designsLeft > 0 || authorPublicId === null ? [] : [communityAuthorKey(authorPublicId)])
    );

    // This must stay after the profile: a payment adds credits only while there is one. No
    // other step comes between, because its error would keep the credits.
    try {
      await forgetLedger(redis, userId);
    } finally {
      // These must stay after the profile too: a link and a name on the wall are written
      // only while there is one, so a request that still saw it can no longer bring them back.
      // Also after an error above: only this call releases a Ko-fi link, and a repeat
      // of the deletion needs a new sign-in, which may never come.
      try {
        await unlinkSupporterAccount(redis, userId);
        await dropAccountWallRecord(redis, userId);
      } finally {
        await releaseKofiPayers(redis, userId);
      }
    }

    // The profile of a sign-in that came since step 1 is gone now.
    await endAccountSessions(redis, userId, null);

    // 4b. This must stay after step 4: a pending authorization code makes a grant only
    //     while the profile exists, so no grant comes into being behind this.
    await revokeAllGrants(redis, userId);
    await dropAccountVersions(redis, userId);

    // 5. Clear the session cookie on the device making this request. A newer sign-in can
    //    replace it while a named answer is on its way, and the cookie of a session that
    //    no longer exists signs nobody in.
    if (!named) clearSessionCookie(res);

    if (!syncedGone || designsLeft > 0 || prints.photosLeft) {
      logger.error('account-delete: files left', {
        userId,
        synced: !syncedGone,
        designs: designsLeft,
        printPhotos: prints.photosLeft,
      });
      sendError(
        res,
        500,
        ErrorCode.SERVER_ERROR,
        'Some files could not be deleted. Sign in again and repeat the deletion.'
      );
      return;
    }
    res.status(204).end();
  } catch (error) {
    logger.error('sync/account delete failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    serverError(res);
  }
}

/** Ends the public view of every design that the account published, and gives their ids. */
async function withdrawPublished(redis: Redis, userId: string): Promise<string[]> {
  const ids = await redis.smembers(communityPublishedKey(userId));
  for (const id of ids) await withdrawCommunityDesign(redis, id);
  return ids;
}

/** Null when no report has this address. */
type WithdrawnPrint = Pick<CommunityPrintRecord, 'photos' | 'photoThumbs'> | null | 'unread';

/**
 * Ends the public view of every print report that the account posted, also on
 * the card of a design that has one of its photos as the cover. Gives the
 * reports by the id of their design.
 */
async function withdrawPrints(
  redis: Redis,
  userId: string,
  authorPublicId: string
): Promise<ReadonlyMap<string, WithdrawnPrint>> {
  const prints = new Map<string, WithdrawnPrint>();
  for (const designId of await redis.smembers(communityPrintedKey(userId))) {
    prints.set(designId, 'unread');
    try {
      await withdrawCommunityPrint(redis, designId, authorPublicId);
      await syncCommunityPrintCount(redis, designId).catch(() => undefined);
      const print = await readCommunityPrint(redis, designId, authorPublicId);
      const photos = print?.photos ?? [];
      await clearCommunityCoverIfFromPrint(redis, { photos, designId, authorPublicId });
      const isDamaged =
        print === null && (await redis.exists(communityPrintKey(designId, authorPublicId))) > 0;
      // The prefix of a damaged report still finds its files.
      prints.set(designId, isDamaged ? { photos: [], photoThumbs: [] } : print);
    } catch (error) {
      logger.error('account-delete: community print withdrawal failed', {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return prints;
}

/** Whether every file of the synced items is gone. */
async function deleteSyncedFiles(
  redis: Redis,
  userId: string,
  deadline: AbortSignal
): Promise<boolean> {
  const indexed = await Promise.all(
    SYNC_ITEM_KINDS.map(async (kind) =>
      (await redis.hkeys(userIndexKey(userId, kind))).map((id) =>
        syncItemBlobPath(userId, kind, id)
      )
    )
  );
  const refused = await deleteBlobs(indexed.flat(), deadline);
  return deleteFiles(refused, [`users/${userId}/`], deadline);
}

/** A published record names its files by URL, and the store lists them by path. Null for a damaged URL. */
function blobPathOf(target: string): string | null {
  if (!target.startsWith('https://')) return target;
  return URL.canParse(target) ? new URL(target).pathname.slice(1) : null;
}

/**
 * Whether the named files are gone, and all others under the prefixes too. An
 * edit that could not delete the files that it replaced leaves them with
 * nothing that names them, and only a prefix finds those.
 */
async function deleteFiles(
  named: readonly string[],
  prefixes: readonly string[],
  deadline: AbortSignal
): Promise<boolean> {
  let listed: string[] | null = null;
  try {
    const lists = prefixes.map((prefix) => listBlobPaths(prefix, deadline));
    listed = (await Promise.all(lists)).flat();
  } catch (error) {
    logger.error('account-delete: listing files failed', {
      prefixes,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const paths = new Set(listed);
  const unlisted = named.filter((target) => {
    const path = blobPathOf(target);
    return path !== null && !paths.has(path) && prefixes.some((prefix) => path.startsWith(prefix));
  });
  const left = await deleteBlobs([...unlisted, ...paths], deadline);
  return listed !== null && left.length === 0;
}

/**
 * Whether every file of a published design is gone. The record goes last: a
 * repeat reads there which designs lose the credit for this remix. `record` is
 * null when an earlier try got that far, or when it cannot be read.
 */
async function deleteDesignFiles(
  designId: string,
  record: CommunityDesignRecord | null,
  deadline: AbortSignal
): Promise<boolean> {
  const prefixes = communityDesignBlobPrefixes(designId);
  const assets = record ? [...record.thumbnails, record.meshUrl].filter((url) => url !== '') : [];
  return (
    (await deleteFiles(assets, prefixes.assets, deadline)) &&
    (await deleteFiles([], [prefixes.record], deadline))
  );
}

interface PrintPurge {
  /** Nothing is left that the reverse index still has to name. */
  readonly purged: boolean;
  /** Also true for a report that could not be read: it can have photos. */
  readonly photosLeft: boolean;
}

/**
 * Delete every print report this user posted: the photo blobs, then the record
 * hash that names them and its membership in each design's public ZSET. A
 * report stays, with its place in the reverse index, while its photos do.
 *
 * `purged` says whether the purge can be trusted to have found this user's prints.
 * A print is addressed by `(designId, authorPublicId)`, and `authorPublicId` is
 * salted with TOKEN_SALT: if the salt was ROTATED the derived id addresses keys
 * that never existed, so every delete is a no-op. The caller must not drop the reverse index in
 * that case — it is the only remaining handle on the orphaned records.
 */
async function purgeCommunityPrints(
  redis: Redis,
  userId: string,
  authorPublicId: string,
  prints: ReadonlyMap<string, WithdrawnPrint>,
  deadline: AbortSignal
): Promise<PrintPurge> {
  let resolved = 0;
  let photosLeft = false;

  for (const [designId, print] of prints) {
    if (print === 'unread') {
      photosLeft = true;
      continue;
    }
    // A record we cannot find is a record we cannot address. Deleting anyway
    // would be a no-op on the hash and the ZSET but would still SREM this
    // entry from the reverse index — destroying the only handle on a record
    // the rotated salt has already hidden from us.
    if (print === null) continue;
    resolved += 1;

    const prefix = communityPrintBlobPrefix(designId, authorPublicId);
    if (!(await deleteFiles(communityPrintAssetUrls(print), [prefix], deadline))) {
      photosLeft = true;
      continue;
    }

    await deleteCommunityPrint(redis, designId, authorPublicId, userId);
  }

  // Every entry must have resolved. Partial success still leaves unreadable
  // records with photos on the CDN, and the caller drops the reverse index on
  // `true` — the only handle left on them. Resolved entries have already been
  // SREM'd by deleteCommunityPrint, so a retry sees an index narrowed to
  // exactly the unresolved ones.
  if (resolved < prints.size) {
    logger.error('account-delete: community prints unresolved; keeping the reverse index', {
      userId,
      indexed: prints.size,
      resolved,
    });
    return { purged: false, photosLeft };
  }
  return { purged: !photosLeft, photosLeft };
}

/** The fields that the deletion of a design reads. */
function isUsableRecord(record: CommunityDesignRecord, designId: string): boolean {
  const { id, thumbnails, meshUrl, authorPublicId, lineage }: Partial<Record<string, unknown>> = {
    ...record,
  };
  return (
    id === designId &&
    Array.isArray(thumbnails) &&
    thumbnails.every((url) => typeof url === 'string') &&
    typeof meshUrl === 'string' &&
    typeof authorPublicId === 'string' &&
    isLineage(lineage)
  );
}

/** Null for a design that is no remix. */
function isLineage(value: unknown): boolean {
  if (typeof value !== 'object') return false;
  const { parentId, rootId }: Partial<Record<string, unknown>> = { ...value };
  return value === null || (typeof parentId === 'string' && typeof rootId === 'string');
}

/** Null when an earlier try deleted the record, or when it cannot be read. */
async function readCommunityDesignSafe(
  designId: string,
  userId: string,
  deadline: AbortSignal
): Promise<CommunityDesignRecord | null> {
  try {
    const record = await beforeDeadline(deadline, () => readCommunityDesignBlob(designId));
    if (record !== null && !isUsableRecord(record, designId)) throw new Error('damaged record');
    return record;
  } catch (error) {
    logger.error('account-delete: community record read failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
