import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { serverError } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { clearSessionCookie } from '../_lib/cookies.js';
import { deleteBlob } from '../_lib/blobStore.js';
import {
  COMMUNITY_INDEX_SORTS,
  communityAuthorKey,
  communityChildrenKey,
  communityDesignKey,
  communityIndexKey,
  communityLikedKey,
  communityLikesKey,
  communityPrintedKey,
  communityPrintReportedKey,
  communityPrintReportsKey,
  communityPublishedKey,
  communityReportedKey,
  communityReportReasonKey,
  communityReportsKey,
  sessionKey,
  userIndexKey,
  userIndexUpdatedAtKey,
  userMeshesKey,
  userMeshUsageKey,
  userProfileKey,
  userProposalsKey,
  userSessionsKey,
  userTombstoneSweptAtKey,
} from '../_lib/redisKeys.js';
import { releaseAllAccountMeshes } from '../_lib/meshIndex.js';
import {
  adjustRemixCredit,
  communityDesignBlobPath,
  readCommunityDesignBlob,
  type CommunityDesignRecord,
} from '../_lib/communityStore.js';
import {
  clearCommunityCoverIfFromPhotos,
  deleteCommunityPrint,
  readCommunityPrint,
  syncCommunityPrintCount,
} from '../_lib/communityPrintStore.js';
import { deriveAuthorPublicId } from '../_lib/communityIds.js';
import { dropAccountVersions } from '../_lib/mcp/versionStore.js';
import { revokeAllGrants } from '../_lib/oauth/store.js';
import { unlinkSupporterAccount } from '../_lib/supporterLink.js';
import { requireSyncContext } from './_lib/requireSyncContext.js';

/**
 * DELETE /api/sync/account
 *
 * Hard-delete the signed-in user's account. The cascade order matters:
 *
 *   1. Sessions   : DEL session:{token} for every token in the user's set
 *                   (so other tabs/devices flip to anonymous on next sync)
 *   2. Blobs      : del() each layouts/{id}.json, designs/{id}.json, baseplates/{id}.json,
 *                   designVersions/{id}.json, folders/{id}.json,
 *                   cutoutItems/{id}.json, cutoutFolders/{id}.json, settings/{id}.json
 *   3. Community  : delete each published design (record/thumbnail/mesh blobs,
 *                   card hash, per-design sets, membership in the parent's
 *                   children set, every liker's reverse liked set, sort-index
 *                   memberships), un-like everything
 *                   in the reverse liked set, un-report everything in the
 *                   reverse reported set
 *   3c. Meshes    : leave every stored mesh file's holder set
 *   4. KV keys    : drop indexes, profile, sessions set, indexUpdatedAt,
 *                   tombstoneSweptAt, held meshes, liked/published/reported
 *                   sets, author set
 *   4b. Assistants: end every OAuth grant, so each connected assistant loses access,
 *                   and drop the copies kept before the writes of assistants
 *   5. Cookie     : clear the session cookie on the responding device
 *
 * Deny-list membership survives deletion on purpose: the userId is a
 * deterministic hash of the OAuth identity, so deleting the account and
 * signing back in would otherwise reset a publishing ban. The set stores
 * only that pseudonymous hash.
 *
 * Idempotent on partial-failure replay: each step uses unconditional DEL,
 * so repeating after a timeout/cold-start just no-ops on already-cleared
 * keys. The blob loop catches per-blob errors and continues, so a stuck
 * blob won't block the rest of the cascade.
 *
 * Vercel function timeout is 60s. Max 100 layouts + 100 designs +
 * 100 baseplates plus 25 published community designs at up to 5 blobs each
 * (record + 3 thumbnails + mesh) is 425 Blob deletes x ~50ms = ~21s worst
 * case, within budget.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const context = await requireSyncContext(req, res, ['DELETE'], 'sync.write');
  if (!context) return;
  const { session, redis } = context;

  const { userId } = session;
  try {
    // 1. Cascade-delete every active session for this user.
    const tokens = await redis.smembers(userSessionsKey(userId));
    if (tokens.length > 0) {
      await redis.del(...tokens.map((t) => sessionKey(t)));
    }
    // An error in a later step must not leave an assistant with access.
    await revokeAllGrants(redis, userId);

    // 2. Delete every blob this user owns. Errors per-blob are logged but
    //    don't block the cascade: leftover blobs are storage cost only,
    //    not a correctness issue, and re-issuing the request will retry.
    const layoutIds = await redis.hkeys(userIndexKey(userId, 'layouts'));
    const designIds = await redis.hkeys(userIndexKey(userId, 'designs'));
    const baseplateIds = await redis.hkeys(userIndexKey(userId, 'baseplates'));
    const designVersionIds = await redis.hkeys(userIndexKey(userId, 'designVersions'));
    const folderIds = await redis.hkeys(userIndexKey(userId, 'folders'));
    const cutoutItemIds = await redis.hkeys(userIndexKey(userId, 'cutoutItems'));
    const cutoutFolderIds = await redis.hkeys(userIndexKey(userId, 'cutoutFolders'));
    const settingsIds = await redis.hkeys(userIndexKey(userId, 'settings'));

    await Promise.all([
      ...layoutIds.map((id) => deleteBlobSafe(`users/${userId}/layouts/${id}.json`, userId)),
      ...designIds.map((id) => deleteBlobSafe(`users/${userId}/designs/${id}.json`, userId)),
      ...baseplateIds.map((id) => deleteBlobSafe(`users/${userId}/baseplates/${id}.json`, userId)),
      ...designVersionIds.map((id) =>
        deleteBlobSafe(`users/${userId}/designVersions/${id}.json`, userId)
      ),
      ...folderIds.map((id) => deleteBlobSafe(`users/${userId}/folders/${id}.json`, userId)),
      ...cutoutItemIds.map((id) =>
        deleteBlobSafe(`users/${userId}/cutoutItems/${id}.json`, userId)
      ),
      ...cutoutFolderIds.map((id) =>
        deleteBlobSafe(`users/${userId}/cutoutFolders/${id}.json`, userId)
      ),
      ...settingsIds.map((id) => deleteBlobSafe(`users/${userId}/settings/${id}.json`, userId)),
    ]);

    // 3. Community cascade. The record blob is read first because it is the
    //    only place the revision-stamped thumbnail/mesh blob URLs live; a
    //    failed read only costs that design's asset deletes, not the cascade.
    const publishedIds = await redis.smembers(communityPublishedKey(userId));
    const records = await Promise.all(
      publishedIds.map((id) => readCommunityDesignSafe(id, userId))
    );

    await Promise.all(
      publishedIds.flatMap((id, i) => {
        const record = records[i];
        const assetUrls = record ? [...record.thumbnails, record.meshUrl] : [];
        return [
          deleteBlobSafe(communityDesignBlobPath(id), userId),
          ...assetUrls.map((url) => deleteBlobSafe(url, userId)),
        ];
      })
    );

    if (publishedIds.length > 0) {
      // Mirrors the single-design DELETE handler: each liker's reverse liked
      // set must drop these ids before the likes sets are deleted, or other
      // users keep phantom hearts pointing at dead designs forever.
      const likerSets = await Promise.all(
        publishedIds.map((id) => redis.smembers(communityLikesKey(id)))
      );
      await Promise.all(
        publishedIds.flatMap((id, i) =>
          likerSets[i].map((liker) => redis.srem(communityLikedKey(liker), id))
        )
      );
      await Promise.all(
        COMMUNITY_INDEX_SORTS.map((sort) => redis.zrem(communityIndexKey(sort), ...publishedIds))
      );
      // A remix must also leave its parent's children set, mirroring the
      // single-design DELETE handler; otherwise a live parent keeps a
      // dangling child id forever.
      await Promise.all(
        publishedIds.flatMap((id, i) => {
          const parentId = records[i]?.lineage?.parentId;
          return parentId === undefined ? [] : [redis.srem(communityChildrenKey(parentId), id)];
        })
      );
      // A1: deleting a remix returns its credit to the parent and root,
      // matching the single-design DELETE handler.
      await Promise.all(
        publishedIds.flatMap((_id, i) => {
          const lineage = records[i]?.lineage;
          return !lineage ? [] : [adjustRemixCredit(redis, lineage.parentId, lineage.rootId, -1)];
        })
      );
      await redis.del(
        ...publishedIds.flatMap((id) => [
          communityDesignKey(id),
          communityLikesKey(id),
          communityChildrenKey(id),
          communityReportsKey(id),
          communityReportReasonKey(id),
        ])
      );
    }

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

    // The author set falls back to the publicId stored on a published record
    // so the print keys and the author key still resolve if TOKEN_SALT was
    // rotated out since publish.
    const authorPublicId =
      deriveAuthorPublicId(userId) ??
      records.find((record) => record !== null)?.authorPublicId ??
      null;

    // 3b. Community prints. A print report carries the user's display name and
    //     their uploaded photos and is served publicly for any still-live
    //     design, so a deletion request that skipped it would leave the most
    //     personally-identifiable content of all in place. The two reverse
    //     indexes exist for exactly this cascade (see redisKeys.ts).
    //     Prints are addressed by the SALTED author id, so an unset or rotated
    //     TOKEN_SALT means we cannot name this user's print keys at all. The
    //     reverse index is then the only handle left on those records, and
    //     dropping it below would orphan the photos permanently.
    const printsPurged =
      authorPublicId === null ? false : await purgeCommunityPrints(redis, userId, authorPublicId);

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

    // 3b. Release the Ko-fi supporter link and pull the badge.
    //
    // The DONOR RECORD deliberately survives: it is the wall, and it carries no
    // user identifier, so deleting an account is still a real erasure without
    // silently reducing the supporter count. What must go is the binding — a
    // deleted account would otherwise keep a public badge, and its claim would
    // hold the donor record forever, so the same person could never re-link by
    // signing in again.
    await unlinkSupporterAccount(redis, userId);

    // 3c. Leave every stored mesh file's holder set. The files themselves are
    //     shared by content hash across accounts, so they are not ours to delete.
    //     This must stay after step 1: a mesh upload records its hold only if
    //     its session still exists, so once sessions are gone no in-flight
    //     upload can add a hold behind this release.
    await releaseAllAccountMeshes(redis, userId);

    // 4. Drop all per-user KV state in one DEL.
    await redis.del(
      userIndexKey(userId, 'layouts'),
      userIndexKey(userId, 'designs'),
      userIndexKey(userId, 'baseplates'),
      userIndexKey(userId, 'designVersions'),
      userIndexKey(userId, 'folders'),
      userIndexKey(userId, 'cutoutItems'),
      userIndexKey(userId, 'cutoutFolders'),
      userIndexKey(userId, 'settings'),
      userIndexUpdatedAtKey(userId),
      userProfileKey(userId),
      userSessionsKey(userId),
      userTombstoneSweptAtKey(userId),
      userMeshesKey(userId),
      userMeshUsageKey(userId),
      userProposalsKey(userId),
      communityLikedKey(userId),
      communityPublishedKey(userId),
      communityReportedKey(userId),
      communityPrintReportedKey(userId),
      ...(printsPurged ? [communityPrintedKey(userId)] : []),
      ...(authorPublicId === null ? [] : [communityAuthorKey(authorPublicId)])
    );

    // 4b. This must stay after step 4: a pending authorization code makes a grant only
    //     while the profile exists, so no grant comes into being behind this.
    await revokeAllGrants(redis, userId);
    await dropAccountVersions(redis, userId);

    // 5. Clear the session cookie on the device making this request.
    clearSessionCookie(res);
    res.status(204).end();
  } catch (error) {
    logger.error('sync/account delete failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    serverError(res);
  }
}

/**
 * Delete every print report this user posted: the record hash, its membership
 * in each design's public ZSET, and the photo blobs.
 *
 * Photo deletes are best-effort for the same reason the layout-blob deletes are
 * — a stuck blob must not strand the rest of an account deletion.
 *
 * Returns whether the purge can be trusted to have found this user's prints.
 * A print is addressed by `(designId, authorPublicId)`, and `authorPublicId` is
 * salted with TOKEN_SALT: if the salt was ROTATED (not merely unset, which the
 * caller's fallback covers) the derived id addresses keys that never existed,
 * so every delete is a no-op. The caller must not drop the reverse index in
 * that case — it is the only remaining handle on the orphaned records.
 */
async function purgeCommunityPrints(
  redis: Redis,
  userId: string,
  authorPublicId: string
): Promise<boolean> {
  const designIds = await redis.smembers(communityPrintedKey(userId));
  // Nothing indexed is a complete purge, not a failed one — this is also what
  // a replay of an already-finished cascade sees, so it stays idempotent.
  if (designIds.length === 0) return true;

  let resolved = 0;

  for (const designId of designIds) {
    const print = await readCommunityPrint(redis, designId, authorPublicId).catch(
      (error: unknown) => {
        logger.error('account-delete: community print read failed', {
          userId,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }
    );
    // A record we cannot read is a record we cannot address. Deleting anyway
    // would be a no-op on the hash and the ZSET but would still SREM this
    // entry from the reverse index — destroying the only handle on a record
    // the rotated salt has already hidden from us.
    if (print === null) continue;
    resolved += 1;

    await deleteCommunityPrint(redis, designId, authorPublicId, userId);

    // Resync only a design whose card still exists. The community cascade
    // above has already DEL'd the cards for designs this user published, and
    // HSET would recreate one as a malformed, never-expiring hash holding
    // nothing but `prints` — the exact index/blob drift `pnpm sync-admin`
    // exists to hunt. A user printing their own design is the common case.
    if ((await redis.exists(communityDesignKey(designId))) === 1) {
      await syncCommunityPrintCount(redis, designId).catch(() => undefined);
    }

    if (print.photos.length > 0) {
      // A design's cover can point at one of these photos; clearing it keeps
      // the gallery card from rendering a now-deleted image.
      await clearCommunityCoverIfFromPhotos(redis, designId, print.photos);
      await Promise.all(print.photos.map((url) => deleteBlobSafe(url, userId)));
    }
  }

  // Every entry must have resolved. Partial success still leaves unreadable
  // records with photos on the CDN, and the caller drops the reverse index on
  // `true` — the only handle left on them. Resolved entries have already been
  // SREM'd by deleteCommunityPrint, so a retry sees an index narrowed to
  // exactly the unresolved ones.
  if (resolved < designIds.length) {
    logger.error('account-delete: community prints unresolved; keeping the reverse index', {
      userId,
      indexed: designIds.length,
      resolved,
    });
    return false;
  }
  return true;
}

async function readCommunityDesignSafe(
  designId: string,
  userId: string
): Promise<CommunityDesignRecord | null> {
  try {
    return await readCommunityDesignBlob(designId);
  } catch (error) {
    logger.error('account-delete: community record read failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

async function deleteBlobSafe(path: string, userId: string): Promise<void> {
  try {
    await deleteBlob(path);
  } catch (error) {
    logger.error('account-delete: blob delete failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    // Continue: leftover blobs are storage cost, not a correctness issue.
  }
}
