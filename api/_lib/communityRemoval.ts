import type { Redis } from 'ioredis';
import {
  COMMUNITY_INDEX_SORTS,
  communityAuthorKey,
  communityChildrenKey,
  communityDesignKey,
  communityIndexKey,
  communityLikedKey,
  communityLikesKey,
  communityPublishedKey,
  communityReportedKey,
  communityReportReasonKey,
  communityReportsKey,
} from './redisKeys.js';
import { CREDIT_REMIX_LUA, creditedByRemix, type CommunityDesignRecord } from './communityStore.js';

// One script: a removal that stops part way would lose the sets that name the
// reverse entries. The card decides the credit, so a second run credits nobody.
const REMOVE_DESIGN_LUA = `${CREDIT_REMIX_LUA}
local id = ARGV[1]
local existed = redis.call('EXISTS', KEYS[1])
for _, user in ipairs(redis.call('SMEMBERS', KEYS[2])) do
  redis.call('SREM', ARGV[2] .. user, id)
end
for _, user in ipairs(redis.call('SMEMBERS', KEYS[3])) do
  redis.call('SREM', ARGV[3] .. user, id)
end
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5])
for i = 7, 6 + ${COMMUNITY_INDEX_SORTS.length} do redis.call('ZREM', KEYS[i], id) end
for i = 7 + ${COMMUNITY_INDEX_SORTS.length}, #KEYS do redis.call('SREM', KEYS[i], id) end
if existed == 1 then
  for i = 5, #ARGV do creditRemix(ARGV[4] .. ARGV[i], KEYS[6], ARGV[i], -1) end
end
return existed`;

// One script: a card that a removal deleted must not come back with only a status.
const WITHDRAW_DESIGN_LUA = `
if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('HSET', KEYS[1], 'status', 'removed') end
for i = 2, #KEYS do redis.call('ZREM', KEYS[i], ARGV[1]) end`;

interface RemovalRedis extends Redis {
  communityDesignRemove(numberOfKeys: number, ...keysAndArgs: string[]): Promise<number>;
  communityDesignWithdraw(numberOfKeys: number, ...keysAndArgs: string[]): Promise<null>;
}

/** Ends the public view of a design, and keeps all that its removal still needs. */
export async function withdrawCommunityDesign(redis: Redis, id: string): Promise<void> {
  const client = redis as RemovalRedis;
  if (typeof client.communityDesignWithdraw !== 'function') {
    client.defineCommand('communityDesignWithdraw', { lua: WITHDRAW_DESIGN_LUA });
  }
  const keys = [communityDesignKey(id), ...COMMUNITY_INDEX_SORTS.map(communityIndexKey)];
  await client.communityDesignWithdraw(keys.length, ...keys, id);
}

/**
 * Remove a design from Redis: its card, its sets, every other account's
 * reference to it, and its credit on the designs it remixes.
 *
 * `record` is null when an earlier try already deleted the blob; the card then
 * stands in for it.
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
  const client = redis as RemovalRedis;
  if (typeof client.communityDesignRemove !== 'function') {
    client.defineCommand('communityDesignRemove', { lua: REMOVE_DESIGN_LUA });
  }

  const card: Partial<Record<string, string>> = record
    ? {}
    : await redis.hgetall(communityDesignKey(id));
  const authorPublicId = record?.authorPublicId || card.authorPublicId;
  const parentId = record?.lineage?.parentId || card.parentId;
  const rootId = record?.lineage?.rootId || card.rootId || parentId;

  const keys = [
    communityDesignKey(id),
    communityLikesKey(id),
    communityReportsKey(id),
    communityReportReasonKey(id),
    communityChildrenKey(id),
    communityIndexKey('remixes'),
    ...COMMUNITY_INDEX_SORTS.map(communityIndexKey),
    ...(authorPublicId ? [communityAuthorKey(authorPublicId)] : []),
    ...(ownerUserId !== null ? [communityPublishedKey(ownerUserId)] : []),
    // Designs that remix this one keep their lineage snapshots.
    ...(parentId ? [communityChildrenKey(parentId)] : []),
  ];
  await client.communityDesignRemove(
    keys.length,
    ...keys,
    id,
    communityLikedKey(''),
    communityReportedKey(''),
    communityDesignKey(''),
    ...(parentId && rootId ? creditedByRemix(parentId, rootId) : [])
  );
}
