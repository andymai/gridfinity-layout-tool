/** PUT and DELETE on a community design: revise the published record and its assets, or remove them. */
import { randomInt } from 'node:crypto';
import { del } from '@vercel/blob';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import { isAccountDeletedMeanwhile, sessionAccessKey } from './accountDeletion.js';
import {
  dropUploads,
  getTaggedJson,
  headBlob,
  findHeldJson,
  putAllOrNone,
  putJsonIfMatch,
} from './blobStore.js';
import {
  cardFromRecord,
  DUPLICATE_DESIGN_RESPONSE,
  REMIX_UNCHANGED_RESPONSE,
} from './communityRecord.js';
import {
  communityDenylistKey,
  communityDesignKey,
  communityParamsHashKey,
  communityPublishedKey,
} from './redisKeys.js';
import { checkRateLimit, getClientIP, getRedis } from './rateLimit.js';
import { requireSession } from './session.js';
import { meshRefHashes } from './designerCutoutValidation.js';
import { holdCommunityMeshes } from './meshIndex.js';
import { resolveHeldMeshFiles, unvalidatedMeshRefHashes } from './shareMeshes.js';
import { logger } from './logger.js';
import {
  ErrorCode,
  rateLimited,
  sendError,
  serviceUnavailable,
  timingSafeCompare,
} from './shared.js';
import {
  communityContentHash,
  communityDesignBlobPath,
  communityMeshBlobPath,
  communityDesignContent,
  communityParamsFingerprint,
  communityThumbBlobPath,
  deleteCommunityDesignBlob,
  deriveAssemblyMetrics,
  deriveCommunityMetrics,
  isModeratedContent,
  readCommunityDesignBlob,
  writeCommunityCard,
} from './communityStore.js';
import type { CommunityDesignRecord } from './communityStore.js';
import { removeCommunityDesignState } from './communityRemoval.js';
import {
  COMMUNITY_FEATURE_REASONS,
  MAX_COMMUNITY_THUMBNAILS,
  validateCommunityPublish,
} from './communityValidation.js';
import { COMMUNITY_EXAMPLE_PARAM_HASHES } from './communityExampleParamHashes.js';
import { designNotFound, readModerationStatus } from './communityDesignShared.js';

interface CurrentCard {
  readonly feature: Pick<CommunityDesignRecord, 'featured' | 'featureReason'>;
  /** '' when the card names none. */
  readonly thumbnailUrl: string;
}

/**
 * What the card knows about the stored record. The card is current, while the
 * CDN can serve a record from before the last update or the last `feature`.
 */
async function readCurrentCard(
  redis: Redis,
  existing: CommunityDesignRecord
): Promise<CurrentCard> {
  const [featured, featureReason, thumbnailUrl] = await redis.hmget(
    communityDesignKey(existing.id),
    'featured',
    'featureReason',
    'thumbnailUrl'
  );
  return {
    feature: {
      featured: featured === null ? existing.featured : featured === '1',
      ...(featureReason === null ? {} : { featureReason }),
    },
    thumbnailUrl: thumbnailUrl ?? '',
  };
}

/**
 * The files that an update replaces. When the card shows a picture that the
 * record does not name, the record is an older one, and the files to delete are
 * those of the picture's revision. A path with no file is no error for `del`.
 */
function replacedAssets(existing: CommunityDesignRecord, cardThumbnailUrl: string): string[] {
  const named = [...existing.thumbnails, existing.meshUrl].filter((url) => url !== '');
  const cardRev = /-(\d+)-\d+\.webp$/.exec(cardThumbnailUrl)?.[1];
  if (cardRev === undefined || named.includes(cardThumbnailUrl)) return named;
  const rev = Number(cardRev);
  return [
    ...named,
    ...Array.from({ length: MAX_COMMUNITY_THUMBNAILS }, (_, angle) =>
      communityThumbBlobPath(existing.id, rev, angle)
    ),
    communityMeshBlobPath(existing.id, rev),
  ];
}

/** `record`, and all that `feature` and `unfeature` can make of it. */
function withEachFlag(record: CommunityDesignRecord): CommunityDesignRecord[] {
  return [
    record,
    { ...record, featured: false, featureReason: '' },
    ...COMMUNITY_FEATURE_REASONS.map((featureReason) => ({
      ...record,
      featured: true,
      featureReason,
    })),
  ];
}

/**
 * The stored record when it is `record`, or null when it is another one. A write
 * that failed can have landed: the blob client repeats a write whose answer got
 * lost, and the store then refuses the second one because the first one is there.
 * `feature` can have written its flag in between, on the record before the card.
 */
async function readOwnRecord(record: CommunityDesignRecord): Promise<CommunityDesignRecord | null> {
  const path = communityDesignBlobPath(record.id);
  const own = await findHeldJson(path, withEachFlag(record));
  if (own) return own;
  // An older body that names the mesh proves nothing: another update can have
  // replaced that record since.
  const current = await getTaggedJson<CommunityDesignRecord>(path);
  return current?.tagMatches && current.value.meshUrl === record.meshUrl ? current.value : null;
}

/**
 * Stores the record only over the one that `etag` names, and returns what is
 * stored then. Null when that is another record. The uploaded files are deleted
 * when the record is not stored, but not when the check for it throws, because
 * the stored record can name them.
 */
async function replaceRecord(
  record: CommunityDesignRecord,
  etag: string
): Promise<CommunityDesignRecord | null> {
  const write = putJsonIfMatch(communityDesignBlobPath(record.id), record, etag);
  if (await write.catch(() => false)) return record;
  const own = await readOwnRecord(record);
  if (own) return own;
  await dropUploads([...record.thumbnails, record.meshUrl]);
  await write;
  return null;
}

/** Removes the files of an update whose design went meanwhile. */
async function takeBackUpdate(stored: CommunityDesignRecord): Promise<void> {
  await dropUploads([...stored.thumbnails, stored.meshUrl]);
  await deleteCommunityDesignBlob(stored.id);
}

/**
 * B3 exact-duplicate guard for updates. True when the edited params match a
 * built-in example or another author's live design. The design being edited is
 * excluded (its own params-hash index entry points back at itself).
 */
async function isDuplicateOnUpdate(
  redis: Redis,
  contentFingerprint: string,
  authorPublicId: string,
  selfId: string
): Promise<boolean> {
  if (COMMUNITY_EXAMPLE_PARAM_HASHES.has(contentFingerprint)) return true;
  const candidateId = await redis.get(communityParamsHashKey(contentFingerprint));
  if (candidateId === null || candidateId === '' || candidateId === selfId) return false;
  const [status, candidateAuthor] = await redis.hmget(
    communityDesignKey(candidateId),
    'status',
    'authorPublicId'
  );
  return status === 'live' && candidateAuthor !== null && candidateAuthor !== authorPublicId;
}

export async function handlePut(req: VercelRequest, res: VercelResponse, id: string) {
  try {
    if (process.env.COMMUNITY_PUBLISH_ENABLED !== 'true') {
      return serviceUnavailable(res, 'Community publishing is not available.');
    }

    const session = await requireSession(req, res);
    if (!session) return;

    // As on publish: the refusal is resent inline, so it spends no budget.
    const unvalidatedHashes = unvalidatedMeshRefHashes(req.body);
    if (unvalidatedHashes.length > 0) {
      const checkRate = await checkRateLimit(session.userId, 'community.meshCheck');
      if (!checkRate.allowed) return rateLimited(res, checkRate.retryAfterSeconds);
      const preCheck = await resolveHeldMeshFiles(
        res,
        getRedis(),
        session.userId,
        unvalidatedHashes
      );
      if (!preCheck) return;
    }

    const rateLimit = await checkRateLimit(session.userId, 'community.manage');
    if (!rateLimit.allowed) {
      return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many updates. Try again later.');
    }

    const redis = getRedis();
    if (!redis) {
      return serviceUnavailable(res);
    }

    const denied = await redis.sismember(communityDenylistKey(), session.userId);
    if (denied === 1) {
      // Deliberately neutral: the response must not reveal deny-listing.
      return sendError(
        res,
        403,
        ErrorCode.UNAUTHORIZED,
        'Publishing is not available for this account.'
      );
    }

    const owns = (await redis.sismember(communityPublishedKey(session.userId), id)) === 1;
    if (!owns) {
      return designNotFound(res);
    }

    const result = validateCommunityPublish(req.body);
    if (!result.valid) {
      return res.status(400).json({
        error: result.error.message,
        code: result.error.code,
      });
    }
    const payload = result.payload;

    const meshFiles = await resolveHeldMeshFiles(
      res,
      redis,
      session.userId,
      meshRefHashes(payload.params?.meshAssets)
    );
    if (!meshFiles) return;

    // The CDN can serve an older record. That one is good enough here, because
    // the author, the lineage, the kind and the creation date never change. The
    // tag is current, so the write below replaces no update that came after it.
    const [current, existing, hadCard] = await Promise.all([
      headBlob(communityDesignBlobPath(id)),
      readCommunityDesignBlob(id),
      redis.exists(communityDesignKey(id)),
    ]);
    if (!current || !existing) {
      return designNotFound(res);
    }

    // A moderated design must not keep accepting fresh public assets: an
    // update to a hidden/removed design would upload new blobs to the CDN
    // even though the design itself is off the gallery.
    const status = await readModerationStatus(id, existing.status);
    if (status !== 'live') {
      return sendError(res, 403, ErrorCode.UNAUTHORIZED, 'This design cannot be updated.');
    }

    // A design's kind is fixed at publish: the update payload must stay the
    // same shape as the stored record, or the content fields below would mix.
    if ((existing.kind === 'assembly') !== (payload.kind === 'assembly')) {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'design kind cannot change on update');
      return;
    }
    const contentHash = communityContentHash({
      content: communityDesignContent(payload),
      name: payload.name,
      description: payload.description,
      category: payload.category,
      authorName: payload.authorName,
      lineage: existing.lineage,
    });
    // As on publish: neutral, so that the reply does not confirm a takedown.
    if (await isModeratedContent(redis, contentHash)) {
      return sendError(
        res,
        403,
        ErrorCode.UNAUTHORIZED,
        'Publishing is not available for this design.'
      );
    }

    const contentFingerprint = communityParamsFingerprint(communityDesignContent(payload));
    const previousFingerprint = communityParamsFingerprint(communityDesignContent(existing));

    // B3: reject an edit into a verbatim built-in example or another author's
    // live design.
    if (await isDuplicateOnUpdate(redis, contentFingerprint, existing.authorPublicId, id)) {
      return res.status(409).json(DUPLICATE_DESIGN_RESPONSE);
    }

    // B4: a remix must still differ from its parent after an edit.
    if (existing.lineage !== null) {
      const parent = await readCommunityDesignBlob(existing.lineage.parentId);
      if (
        parent !== null &&
        communityParamsFingerprint(communityDesignContent(parent)) === contentFingerprint
      ) {
        return res.status(409).json(REMIX_UNCHANGED_RESPONSE);
      }
    }

    // Held before the record names them; holds only grow.
    await holdCommunityMeshes(redis, id, Object.keys(meshFiles));

    // Random, because the record can be an older one: a revision counted up from
    // it can name files that the last update wrote and caches still hold. No other
    // request has it, also not in the same millisecond, so a repeat may overwrite.
    const rev = randomInt(2 ** 48 - 1);
    const uploadedUrls = await putAllOrNone([
      ...payload.thumbnails.map((thumbnail, angle) => ({
        path: communityThumbBlobPath(id, rev, angle),
        body: Buffer.from(thumbnail, 'base64'),
        contentType: 'image/webp',
        allowOverwrite: true,
      })),
      {
        path: communityMeshBlobPath(id, rev),
        body: Buffer.from(payload.glb, 'base64'),
        contentType: 'model/gltf-binary',
        allowOverwrite: true,
      },
    ]);
    const thumbnailCount = payload.thumbnails.length;

    // As late as possible, because an update or a `feature` that has just stored
    // its record writes the card a moment later.
    const card = await readCurrentCard(redis, existing).catch(async (cardErr: unknown) => {
      await dropUploads(uploadedUrls);
      throw cardErr;
    });

    // Update in place: id, author identity, lineage, createdAt, featured, and
    // moderation status all survive the rewrite. Status in particular is
    // never client-writable.
    // The previous files go with the previous params; this edit names its own.
    const { meshFiles: _previousFiles, ...kept } = existing;
    void _previousFiles;
    const updated: CommunityDesignRecord = {
      ...kept,
      ...card.feature,
      name: payload.name,
      description: payload.description,
      authorName: payload.authorName,
      category: payload.category,
      techniques: payload.techniques,
      ...(payload.kind === 'assembly'
        ? { kind: 'assembly' as const, envelope: payload.envelope, structure: payload.structure }
        : { params: payload.params }),
      ...(Object.keys(meshFiles).length > 0 ? { meshFiles } : {}),
      metrics:
        payload.kind === 'assembly'
          ? deriveAssemblyMetrics(payload.envelope ?? {}, payload.heightUnits ?? 1)
          : deriveCommunityMetrics(payload.params ?? {}),
      thumbnails: uploadedUrls.slice(0, thumbnailCount),
      meshUrl: uploadedUrls[thumbnailCount],
      updatedAt: Date.now(),
    };

    const stored = await replaceRecord(updated, current.etag);
    if (!stored) {
      return res.status(409).json({
        error: 'Another update of this design is already in progress. Try again in a moment.',
        code: 'PUBLISH_IN_PROGRESS',
      });
    }

    // An unpublish or a deletion of the account took the card since the start. A new one
    // would also let a second removal take the remix credit twice. A card that was lost
    // before is written again below.
    if (hadCard === 1 && (await redis.exists(communityDesignKey(id))) === 0) {
      await takeBackUpdate(stored);
      return designNotFound(res);
    }

    // A4: re-read moderation status immediately before writing the card. A hide
    // (setCommunityDesignStatus) landing during the asset upload above must not
    // be flipped back to live by this in-flight edit; the card carries the
    // current status, never the publish-time one.
    const statusAtWrite = await readModerationStatus(id, existing.status);
    await writeCommunityCard(redis, cardFromRecord({ ...stored, status: statusAtWrite }));

    // Publish idempotency keys on this hash; without the refresh a retried
    // POST of the pre-edit content would 200 against this id and a POST of
    // the edited content would mint a duplicate design. Includes authorName +
    // lineage (A8) so it matches the publish-side hash.
    await redis.hset(communityDesignKey(id), { contentHash });

    // Keep the exact-duplicate index pointing at the edited params. Only a
    // still-live design is indexed (A4: never re-index a non-live design), and
    // a changed fingerprint drops the stale entry. Best-effort bookkeeping.
    if (statusAtWrite === 'live' && contentFingerprint !== previousFingerprint) {
      await redis.set(communityParamsHashKey(contentFingerprint), id).catch(() => undefined);
      await redis.del(communityParamsHashKey(previousFingerprint)).catch(() => undefined);
    }

    const access = { userId: session.userId, key: sessionAccessKey(req) };
    if (await isAccountDeletedMeanwhile(redis, access)) {
      await takeBackUpdate(stored);
      await removeCommunityDesignState(redis, id, stored, session.userId);
      return sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Session expired');
    }

    // Replaced-asset cleanup is best-effort: the record already points at the
    // new rev, so a failed delete only strands unreferenced blobs.
    const staleAssets = replacedAssets(existing, card.thumbnailUrl);
    if (staleAssets.length > 0) {
      await del(staleAssets).catch((delErr: unknown) => {
        logger.warn('Failed to delete replaced community assets', {
          id,
          error: delErr instanceof Error ? delErr.message : String(delErr),
        });
      });
    }

    return res.status(200).json({ design: stored });
  } catch (error) {
    logger.error('Community design update error', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to update design');
  }
}

export async function handleDelete(req: VercelRequest, res: VercelResponse, id: string) {
  try {
    const adminHeader = req.headers['x-admin-token'];
    const adminToken = Array.isArray(adminHeader) ? adminHeader[0] : adminHeader;
    const expectedAdminToken = process.env.COMMUNITY_ADMIN_TOKEN;
    const adminPathEnabled = expectedAdminToken !== undefined && expectedAdminToken !== '';

    let ownerUserId: string | null = null;
    if (adminToken !== undefined && adminPathEnabled) {
      const clientIP = getClientIP(req);
      const rateLimit = await checkRateLimit(clientIP, 'community.manage');
      if (!rateLimit.allowed) {
        return rateLimited(res, rateLimit.retryAfterSeconds);
      }
      if (!timingSafeCompare(adminToken, expectedAdminToken)) {
        return sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Invalid admin token');
      }
    } else {
      // With COMMUNITY_ADMIN_TOKEN unset the admin path is disabled outright;
      // a supplied header falls through to owner authorization.
      const session = await requireSession(req, res);
      if (!session) return;
      const rateLimit = await checkRateLimit(session.userId, 'community.manage');
      if (!rateLimit.allowed) {
        return rateLimited(res, rateLimit.retryAfterSeconds);
      }
      ownerUserId = session.userId;
    }

    const redis = getRedis();
    if (!redis) {
      // Cleanup spans blob and Redis; deleting only the blob would strand
      // index entries pointing at a missing record, so fail closed.
      return serviceUnavailable(res);
    }

    const record = await readCommunityDesignBlob(id);
    // A retried delete whose blob removal already succeeded still has Redis
    // state to clean; the card hash stands in for the missing record.
    const cardFields = record ? null : await redis.hgetall(communityDesignKey(id));
    if (!record && (cardFields === null || Object.keys(cardFields).length === 0)) {
      return designNotFound(res);
    }

    if (ownerUserId !== null) {
      const owns = (await redis.sismember(communityPublishedKey(ownerUserId), id)) === 1;
      if (!owns) {
        return designNotFound(res);
      }
      // A2: the owner cannot unpublish a design that moderation has hidden or
      // removed. Deleting it would clear the reports/record and let a clean
      // re-publish escape the moderation state. The card hash is the
      // moderation truth (record.status is the publish-time blob status). The
      // admin-token path (ownerUserId === null) still purges.
      const moderationStatus = await redis.hget(communityDesignKey(id), 'status');
      if (moderationStatus === 'hidden' || moderationStatus === 'removed') {
        // 409 (state conflict) so the client routes this through the coded
        // conflict channel and shows the localized under-review message,
        // rather than the generic neutral 403 used for deny-list rejections.
        return res.status(409).json({
          error: 'This design is under moderation review and cannot be unpublished.',
          code: 'UNDER_REVIEW',
        });
      }
    }

    // Blobs before Redis, assets before the record JSON: any failure leaves
    // enough state (record blob, then card hash) for a retry to find and
    // finish the cleanup instead of stranding public CDN content.
    if (record) {
      const assetUrls = [...record.thumbnails, record.meshUrl].filter((url) => url !== '');
      if (assetUrls.length > 0) {
        await del(assetUrls);
      }
      await deleteCommunityDesignBlob(id);
    }

    await removeCommunityDesignState(redis, id, record, ownerUserId);

    return res.status(200).json({ success: true });
  } catch (error) {
    logger.error('Community design delete error', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to delete design');
  }
}
