import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import { readSessionCookie } from './cookies.js';
import { accountDeletionKey, sessionKey, userSessionsKey } from './redisKeys.js';

/** Longer than any request that can still run when a deletion starts. */
const MARK_SECONDS = 5 * 60;

/** Has to come before the sessions end, or a late write takes the deletion for a sign-out. */
export async function markAccountDeletion(redis: Redis, userId: string): Promise<void> {
  await redis.set(accountDeletionKey(userId), '1', 'EX', MARK_SECONDS);
}

/**
 * Ends each session of the account, and `own`, which the list can lack. A session
 * that starts meanwhile stays in the list, so the next call finds it.
 */
export async function endAccountSessions(
  redis: Redis,
  userId: string,
  own: string | null
): Promise<void> {
  const listed = await redis.smembers(userSessionsKey(userId));
  const tokens = own === null ? listed : [...new Set([...listed, own])];
  if (tokens.length === 0) return;
  await redis.del(...tokens.map((token) => sessionKey(token)));
  await redis.srem(userSessionsKey(userId), ...tokens);
}

/**
 * Whether the account was deleted while this request ran. Ask after the last
 * write: a deletion ends the sessions before it looks for what to delete, so it
 * finds each write that a live session made. A session that ended with no
 * deletion is a sign-out, and what it wrote stays.
 */
export async function isAccountDeletedMeanwhile(
  redis: Redis,
  req: VercelRequest,
  userId: string
): Promise<boolean> {
  if ((await redis.exists(accountDeletionKey(userId))) === 0) return false;
  const token = readSessionCookie(req);
  return token === null || (await redis.exists(sessionKey(token))) === 0;
}
