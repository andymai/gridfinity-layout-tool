import type { Redis } from 'ioredis';
import { kofiPayerKey, userKofiPayersKey, userProfileKey } from '../redisKeys.js';

/*
 * A Ko-fi address that the maintainer linked to an account by hand, for a
 * supporter who pays from an address that their sign-in does not have. The
 * link is apart from the profile because each sign-in writes the profile anew.
 *
 * It moves payments only. The wall and the badge stay with the addresses that
 * a provider verified (see `supporterLink.ts`), because whoever has the record
 * there can change the public name on it.
 */

// The profile is read in the script, because the deletion of an account runs
// beside it: the deletion releases the links after it removed the profile, so
// no link can come behind it.
const LINK_LUA = `
if redis.call('EXISTS', KEYS[1]) == 0 then return { 'no-account' } end
local owner = redis.call('GET', KEYS[2])
if owner and owner ~= ARGV[1] then return { 'taken', owner } end
redis.call('SET', KEYS[2], ARGV[1])
redis.call('SADD', KEYS[3], ARGV[2])
return { owner and 'known' or 'linked' }`;

export type PayerLink =
  | { readonly outcome: 'linked' | 'known' | 'no-account' }
  | { readonly outcome: 'taken'; readonly owner: string };

/** Sends the payments of a donor to an account. The first account keeps a donor until it is unlinked. */
export async function linkKofiPayer(
  redis: Redis,
  userId: string,
  donorId: string
): Promise<PayerLink> {
  const keys = [userProfileKey(userId), kofiPayerKey(donorId), userKofiPayersKey(userId)];
  const [outcome, owner] = (await redis.eval(
    LINK_LUA,
    keys.length,
    ...keys,
    userId,
    donorId
  )) as string[];
  if (outcome === 'taken') return { outcome, owner };
  return { outcome: outcome as 'linked' | 'known' | 'no-account' };
}

/** The account that a donor is linked to by hand. */
export async function kofiPayerOf(redis: Redis, donorId: string): Promise<string | null> {
  return redis.get(kofiPayerKey(donorId));
}

/** The same for more donors, with no entry for one that is linked to no account. */
export async function kofiPayersOf(
  redis: Redis,
  donorIds: readonly string[]
): Promise<ReadonlyMap<string, string>> {
  const owners = await redis.mget(donorIds.map(kofiPayerKey));
  return new Map(
    donorIds.flatMap((donorId, i) => {
      const owner = owners[i];
      return owner === null ? [] : [[donorId, owner] as const];
    })
  );
}

/** The donors that are linked to an account by hand. */
export async function linkedKofiDonors(redis: Redis, userId: string): Promise<string[]> {
  return redis.smembers(userKofiPayersKey(userId));
}

/**
 * Ends every link of an account. The deletion of an account calls it after the
 * profile is gone, so no link can come behind it.
 */
export async function releaseKofiPayers(redis: Redis, userId: string): Promise<void> {
  for (const donorId of await linkedKofiDonors(redis, userId)) {
    // No script: a donor goes to no other account before this, so the owner stays the same.
    if ((await kofiPayerOf(redis, donorId)) === userId) await redis.del(kofiPayerKey(donorId));
    await redis.srem(userKofiPayersKey(userId), donorId);
  }
}
