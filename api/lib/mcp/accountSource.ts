import type { AuthInfo } from '@modelcontextprotocol/server';
import type { StoredLayout } from '../agent/index.js';
import { getJson } from '../blobStore.js';
import { getRedis } from '../rateLimit.js';
import { isValidShareId } from '../shared.js';
import { getEntry, getIndex } from '../userIndex.js';

export interface McpAccount {
  readonly userId: string;
  readonly scopes: readonly string[];
}

export function accountOf(authInfo: AuthInfo | undefined): McpAccount | null {
  const userId = authInfo?.extra?.userId;
  return authInfo && typeof userId === 'string' ? { userId, scopes: authInfo.scopes } : null;
}

/** The saved items of one account. Null when the store cannot answer. */
export interface AccountSource {
  layouts(userId: string, most: number): Promise<{ total: number; stored: StoredLayout[] } | null>;
  layout(userId: string, id: string): Promise<StoredLayout | null | 'unavailable'>;
}

// The index holds no names, so a list reads each layout's blob. A list reads
// this many of the newest layouts, a few at a time.
export const LISTED_LAYOUTS_MAX = 25;
const BLOB_READS_AT_ONCE = 5;

const layoutPath = (userId: string, id: string): string => `users/${userId}/layouts/${id}.json`;

async function stored(
  userId: string,
  id: string,
  modifiedAt: number
): Promise<StoredLayout | null> {
  const envelope = await getJson<{ layout?: unknown }>(layoutPath(userId, id));
  return envelope === null ? null : { id, modifiedAt, layout: envelope.layout };
}

export const syncSource: AccountSource = {
  async layouts(userId, most) {
    const redis = getRedis();
    if (redis === null) return null;
    const live = Object.entries(await getIndex(redis, userId, 'layouts'))
      .filter(([id, entry]) => entry.deletedAt === undefined && isValidShareId(id))
      .sort(([, a], [, b]) => b.modifiedAt - a.modifiedAt);
    const newest = live.slice(0, most);
    const read: StoredLayout[] = [];
    for (let at = 0; at < newest.length; at += BLOB_READS_AT_ONCE) {
      const group = await Promise.all(
        newest
          .slice(at, at + BLOB_READS_AT_ONCE)
          .map(([id, entry]) => stored(userId, id, entry.modifiedAt))
      );
      read.push(...group.filter((one) => one !== null));
    }
    return { total: live.length, stored: read };
  },

  async layout(userId, id) {
    const redis = getRedis();
    if (redis === null) return 'unavailable';
    if (!isValidShareId(id)) return null;
    const entry = await getEntry(redis, userId, 'layouts', id);
    if (entry === null || entry.deletedAt !== undefined) return null;
    return stored(userId, id, entry.modifiedAt);
  },
};
