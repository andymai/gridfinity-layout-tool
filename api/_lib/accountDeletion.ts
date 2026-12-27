import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import { deleteBlob } from './blobStore.js';
import { readSessionCookie } from './cookies.js';
import {
  accountDeletionKey,
  sessionKey,
  syncItemBlobPath,
  userIndexKey,
  userIndexUpdatedAtKey,
  userSessionsKey,
} from './redisKeys.js';
import type { SyncItemKind } from './redisKeys.js';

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

/** What lets a request write to an account. */
export interface AccountAccess {
  readonly userId: string;
  /** The Redis key that a deletion ends: of the session, or of the assistant's grant. */
  readonly key: string | null;
}

export function sessionAccessKey(req: VercelRequest): string | null {
  const token = readSessionCookie(req);
  return token === null ? null : sessionKey(token);
}

/**
 * Whether the account was deleted while this request ran. Ask after the last
 * write: a deletion ends the access before it looks for what to delete, so it
 * finds each write that a live session or grant made. Access that ended with no
 * deletion is a sign-out, and what it wrote stays.
 */
export async function isAccountDeletedMeanwhile(
  redis: Redis,
  { userId, key }: AccountAccess
): Promise<boolean> {
  if ((await redis.exists(accountDeletionKey(userId))) === 0) return false;
  return key === null || (await redis.exists(key)) === 0;
}

/** True when the account went while this request wrote the item, which is then gone too. */
export async function takeBackItem(
  redis: Redis,
  access: AccountAccess,
  kind: SyncItemKind,
  id: string
): Promise<boolean> {
  if (!(await isAccountDeletedMeanwhile(redis, access))) return false;
  await redis.hdel(userIndexKey(access.userId, kind), id);
  // The write set it again. Without it, the manifest answers in full instead of 304, so
  // no device that signed in since keeps the entry.
  await redis.del(userIndexUpdatedAtKey(access.userId));
  await deleteBlob(syncItemBlobPath(access.userId, kind, id));
  return true;
}
