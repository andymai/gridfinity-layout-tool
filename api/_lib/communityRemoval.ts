import type { Redis } from 'ioredis';
import {
  communityAuthorKey,
  communityChildrenKey,
  communityDesignKey,
  communityLikedKey,
  communityLikesKey,
  communityPublishedKey,
  communityReportedKey,
  communityReportReasonKey,
  communityReportsKey,
} from './redisKeys.js';
import {
  adjustRemixCredit,
  removeFromCommunityIndexes,
  type CommunityDesignRecord,
} from './communityStore.js';
import { logger } from './logger.js';

/**
 * Remove a design from Redis: its card, its sets, every other account's
 * reference to it, and its credit on the designs it remixes.
 *
 * `record` is null when an earlier try already deleted the blob; the card then
 * stands in for it. Run one removal at a time: crediting a parent whose own
 * removal is in flight can bring its card back.
 *
 * `ownerUserId` is null for an admin. The record holds only the one-way
 * `authorPublicId`, so the owner's quota slot then stays taken.
 */
export async function removeCommunityDesignState(
  redis: Redis,
  id: string,
  record: CommunityDesignRecord | null,
  ownerUserId: string | null
): Promise<void> {
  const card: Partial<Record<string, string>> = record
    ? {}
    : await redis.hgetall(communityDesignKey(id));
  const authorPublicId = record?.authorPublicId || card.authorPublicId;
  const parentId = record?.lineage?.parentId || card.parentId;

  const likers = await redis.smembers(communityLikesKey(id));
  const reporters = await redis.smembers(communityReportsKey(id));
  await removeFromCommunityIndexes(redis, id);

  const pipeline = redis.pipeline();
  pipeline.del(
    communityDesignKey(id),
    communityLikesKey(id),
    communityReportsKey(id),
    communityReportReasonKey(id),
    communityChildrenKey(id)
  );
  if (authorPublicId) pipeline.srem(communityAuthorKey(authorPublicId), id);
  if (ownerUserId !== null) pipeline.srem(communityPublishedKey(ownerUserId), id);
  // Designs that remix this one keep their lineage snapshots.
  if (parentId) pipeline.srem(communityChildrenKey(parentId), id);
  for (const liker of likers) pipeline.srem(communityLikedKey(liker), id);
  for (const reporter of reporters) pipeline.srem(communityReportedKey(reporter), id);
  const results = await pipeline.exec();
  if (results === null) {
    throw new Error('Community design removal failed: redis connection lost');
  }
  for (const [pipelineError] of results) {
    if (pipelineError) throw pipelineError;
  }

  if (!parentId) return;
  // The card has no root id, so a removal without the record credits the parent only.
  const rootId = record?.lineage?.rootId ?? parentId;
  await adjustRemixCredit(redis, parentId, rootId, -1).catch((error: unknown) => {
    logger.warn('Community design removal: remix credit decrement failed', {
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  });
}
