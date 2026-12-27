import { createHash } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import {
  communityDesignKey,
  communityLikesKey,
  communityReportReasonKey,
  communityViewedKey,
} from '../_lib/redisKeys.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { readOptionalSession } from '../_lib/session.js';
import { logger } from '../_lib/logger.js';
import { ErrorCode, methodNotAllowed, rateLimited, sendError } from '../_lib/shared.js';
import {
  COMMUNITY_DEDUPE_TTL_SECONDS,
  communityDedupeBucket,
  readCommunityDesignBlob,
} from '../_lib/communityStore.js';
import type { CommunityHiddenReason } from '../_lib/communityStore.js';
import { COMMUNITY_REPORT_REASONS } from '../_lib/communityValidation.js';
import type { CommunityReportReason } from '../_lib/communityValidation.js';
import { resolveSupporterAuthors } from '../_lib/supporterLink.js';
import {
  designNotFound,
  isPublishedBy,
  moderationStatusOf,
  COMMUNITY_DEDUPE_MAX_MEMBERS,
} from '../_lib/communityDesignShared.js';
import { handlePost } from '../_lib/communityDesignActions.js';
import { handlePut, handleDelete } from '../_lib/communityDesignMutations.js';

const COMMUNITY_DESIGN_ID_REGEX = /^[a-zA-Z0-9]{12}$/;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { id } = req.query;

  if (typeof id !== 'string' || !COMMUNITY_DESIGN_ID_REGEX.test(id)) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid design ID');
  }

  switch (req.method) {
    case 'OPTIONS':
      return res.status(200).end();
    case 'GET':
      return handleGet(req, res, id);
    case 'PUT':
      return handlePut(req, res, id);
    case 'POST':
      return handlePost(req, res, id);
    case 'DELETE':
      return handleDelete(req, res, id);
    default:
      return methodNotAllowed(res, 'GET, PUT, POST, DELETE');
  }
}

/**
 * Dominant reported-reason category for the owner-facing hidden explanation.
 * Ties resolve in COMMUNITY_REPORT_REASONS order; null when nothing was
 * tallied (pre-tally hides, admin hides).
 */
async function readTopReportReason(
  redis: Redis,
  id: string
): Promise<CommunityReportReason | null> {
  const tallies = await redis.hgetall(communityReportReasonKey(id));
  let top: CommunityReportReason | null = null;
  let topCount = 0;
  for (const reason of COMMUNITY_REPORT_REASONS) {
    const count = Number(tallies[reason] ?? 0);
    if (count > topCount) {
      top = reason;
      topCount = count;
    }
  }
  return top;
}

/**
 * Owner-only "views" counter, bumped on public detail GETs of live designs.
 * Dedupes on the hashed caller IP per weekly bucket (GET has no request body,
 * so there is no clientId to pair it with the way open/export do) and shares
 * their cardinality ceiling. Runs after the reply, so it never rejects.
 */
async function recordCommunityView(redis: Redis, id: string, clientIP: string): Promise<void> {
  try {
    const dedupeKey = communityViewedKey(id, communityDedupeBucket(Date.now()));
    if ((await redis.scard(dedupeKey)) >= COMMUNITY_DEDUPE_MAX_MEMBERS) return;
    const ipAdded = await redis.sadd(
      dedupeKey,
      `ip:${createHash('sha256').update(clientIP).digest('hex').slice(0, 16)}`
    );
    if (ipAdded !== 1) return;
    const pipeline = redis.pipeline();
    pipeline.expire(dedupeKey, COMMUNITY_DEDUPE_TTL_SECONDS);
    pipeline.hincrby(communityDesignKey(id), 'views', 1);
    const results = await pipeline.exec();
    if (results === null) {
      throw new Error('Community view pipeline failed: redis connection lost');
    }
    for (const [pipelineError] of results) {
      if (pipelineError) throw pipelineError;
    }
  } catch (error) {
    logger.warn('Community view counter failed', {
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Everything the detail reply needs from the card hash, in one round trip. */
async function readDetailCard(redis: Redis, id: string) {
  const [status, likes, remixes, exports, opens, views, hiddenReason, coverPhotoUrl] =
    await redis.hmget(
      communityDesignKey(id),
      'status',
      'likes',
      'remixes',
      'exports',
      'opens',
      'views',
      'hiddenReason',
      'coverPhotoUrl'
    );
  return { status, likes, remixes, exports, opens, views, hiddenReason, coverPhotoUrl };
}

async function isLikedBy(redis: Redis, userId: string, id: string): Promise<boolean> {
  return (await redis.sismember(communityLikesKey(id), userId)) === 1;
}

/**
 * A read that starts before the handler knows that it needs it. Its failure
 * counts only where it is awaited, so a 404 decided before that stays a 404.
 */
function readAhead<T>(read: Promise<T>): Promise<T> {
  read.catch(() => undefined);
  return read;
}

async function handleGet(req: VercelRequest, res: VercelResponse, id: string) {
  try {
    const clientIP = getClientIP(req);
    const rateLimit = await checkRateLimit(clientIP, 'community.read');
    if (!rateLimit.allowed) {
      return rateLimited(res, rateLimit.retryAfterSeconds);
    }

    const redis = getRedis();
    const cardRead = redis && readAhead(readDetailCard(redis, id));
    const [record, session] = await Promise.all([
      readCommunityDesignBlob(id),
      readOptionalSession(req),
    ]);
    // Without Redis no status is readable, so every design counts as hidden.
    if (!record || !redis || !cardRead) {
      return designNotFound(res);
    }

    const card = await cardRead;
    const status = moderationStatusOf(card.status, record.status);
    // Ownership resolves on every GET (not only the hidden/removed branch) so
    // the detail view can render owner actions without a second request.
    const ownsRead = session !== null && isPublishedBy(session.userId, id);
    const likedRead = session !== null && readAhead(isLikedBy(redis, session.userId, id));
    const supportersRead = resolveSupporterAuthors(redis, [record.authorPublicId]);
    const owns = await ownsRead;
    if (status !== 'live' && !owns) {
      // Hidden/removed designs must be indistinguishable from missing ones
      // for everyone but their owner, so a takedown can't be probed.
      return designNotFound(res);
    }

    const [likedByMe, supporters] = await Promise.all([likedRead, supportersRead]);
    let hiddenReason: CommunityHiddenReason | null = null;
    let hiddenReasonCategory: CommunityReportReason | null = null;
    if (owns && status === 'hidden') {
      if (
        card.hiddenReason === 'reports' ||
        card.hiddenReason === 'denylist' ||
        card.hiddenReason === 'moderation'
      ) {
        hiddenReason = card.hiddenReason;
      }
      hiddenReasonCategory = await readTopReportReason(redis, id);
    }

    res.status(200).json({
      // An old record can still name a photo that moderation removed, so the
      // card's cover replaces it even when the card has none.
      design: { ...record, coverPhotoUrl: card.coverPhotoUrl ?? undefined, status },
      isOwner: owns,
      // Counts and like-state ship with the detail so the stats row does not
      // depend on the capped browse index: a design past the client's index cap
      // (or any index fetch failure) still gets a heart and counters.
      counts: {
        likes: Number(card.likes ?? 0),
        remixes: Number(card.remixes ?? 0),
        exports: Number(card.exports ?? 0),
        // Opens/views are owner-only stats and must never reach a public
        // response, so they are attached only on the owns branch.
        ...(owns && { opens: Number(card.opens ?? 0), views: Number(card.views ?? 0) }),
      },
      likedByMe,
      authorIsSupporter: supporters.size > 0,
      ...(owns && status === 'hidden' && { hiddenReason, hiddenReasonCategory }),
    });

    // A15: lineage-resolution and publish-dialog fetches pass ?view=0 so a
    // parent design's view count is not inflated by the remix flow.
    const viewParam = Array.isArray(req.query.view) ? req.query.view[0] : req.query.view;
    if (status === 'live' && !owns && viewParam !== '0') {
      waitUntil(recordCommunityView(redis, id, clientIP));
    }
  } catch (error) {
    logger.error('Community design fetch error', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to fetch design');
  }
}
