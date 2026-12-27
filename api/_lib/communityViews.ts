import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { communityDesignKey, communityViewedKey } from './redisKeys.js';
import { COMMUNITY_DEDUPE_TTL_SECONDS, communityDedupeBucket } from './communityStore.js';
import { COMMUNITY_DEDUPE_MAX_MEMBERS } from './communityDesignShared.js';
import { logger } from './logger.js';

/**
 * The design can be deleted after the reply and before the count. HINCRBY
 * alone would then bring the card back with nothing but `views` in it.
 */
const COUNT_VIEW_LUA = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
return redis.call('HINCRBY', KEYS[1], 'views', 1)`;

/**
 * Owner-only "views" counter, bumped on public detail GETs of live designs.
 * Dedupes on the hashed caller IP per weekly bucket (GET has no request body,
 * so there is no clientId to pair it with the way open/export do) and shares
 * their cardinality ceiling. Runs after the reply, so it never rejects.
 */
export async function recordCommunityView(
  redis: Redis,
  id: string,
  clientIP: string
): Promise<void> {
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
    pipeline.eval(COUNT_VIEW_LUA, 1, communityDesignKey(id));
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
