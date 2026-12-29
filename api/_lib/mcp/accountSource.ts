import type { AuthInfo } from '@modelcontextprotocol/server';
import { resource as folderResource } from '../../sync/folders/[id].js';
import type { StoredDesign, StoredFolder, StoredLayout } from '../agent/index.js';
import { getJson } from '../blobStore.js';
import { getRedis } from '../rateLimit.js';
import { isValidDesignId, isValidShareId } from '../shared.js';
import { syncItemBlobPath } from '../redisKeys.js';
import { getEntry, getIndex } from '../userIndex.js';

export interface McpAccount {
  readonly userId: string;
  readonly scopes: readonly string[];
  /** The name of the assistant, as the maker saw it at consent. */
  readonly client: string;
}

export function accountOf(authInfo: AuthInfo | undefined): McpAccount | null {
  const userId = authInfo?.extra?.userId;
  const client = authInfo?.extra?.clientName;
  return authInfo && typeof userId === 'string'
    ? { userId, scopes: authInfo.scopes, client: typeof client === 'string' ? client : '' }
    : null;
}

type Listed<T> = Promise<{ total: number; stored: T[] } | null>;
type One<T> = Promise<T | null | 'unavailable'>;

/** The saved items of one account. Null when the store cannot answer. */
export interface AccountSource {
  layouts(userId: string, most: number): Listed<StoredLayout>;
  layout(userId: string, id: string): One<StoredLayout>;
  designs(userId: string, most: number): Listed<StoredDesign>;
  design(userId: string, id: string): One<StoredDesign>;
  /**
   * Each folder of the account. With `of`, only those folders and the folders
   * above them, which is all that a path needs.
   */
  folders(userId: string, of?: readonly string[]): Listed<StoredFolder>;
}

// The index holds no names, so a list reads each item's blob. A list reads
// this many of the newest items, a few at a time.
export const LISTED_LAYOUTS_MAX = 25;
export const LISTED_DESIGNS_MAX = 25;
export const BLOB_READS_AT_ONCE = 5;
// A folder is tens of bytes, and an account can hold 200 of them.
const FOLDER_READS_AT_ONCE = 20;

type Kind = 'layouts' | 'designs' | 'folders';
const VALID_ID: Record<Kind, (id: string) => boolean> = {
  layouts: isValidShareId,
  designs: isValidDesignId,
  folders: folderResource.isValidId,
};
type Make<T> = (id: string, modifiedAt: number, envelope: Record<string, unknown>) => T;

async function stored<T>(
  kind: Kind,
  userId: string,
  id: string,
  modifiedAt: number,
  make: Make<T>
): Promise<T | null> {
  const envelope = await getJson<Record<string, unknown>>(syncItemBlobPath(userId, kind, id));
  return envelope === null ? null : make(id, modifiedAt, envelope);
}

async function newest<T>(kind: Kind, userId: string, most: number, make: Make<T>): Listed<T> {
  const redis = getRedis();
  if (redis === null) return null;
  const live = Object.entries(await getIndex(redis, userId, kind))
    .filter(([id, entry]) => entry.deletedAt === undefined && VALID_ID[kind](id))
    .sort(([, a], [, b]) => b.modifiedAt - a.modifiedAt);
  const first = live.slice(0, most);
  const read: T[] = [];
  for (let at = 0; at < first.length; at += BLOB_READS_AT_ONCE) {
    const group = await Promise.all(
      first
        .slice(at, at + BLOB_READS_AT_ONCE)
        .map(([id, entry]) => stored(kind, userId, id, entry.modifiedAt, make))
    );
    read.push(...group.filter((one) => one !== null));
  }
  return { total: live.length, stored: read };
}

async function one<T>(kind: Kind, userId: string, id: string, make: Make<T>): One<T> {
  const redis = getRedis();
  if (redis === null) return 'unavailable';
  if (!VALID_ID[kind](id)) return null;
  const entry = await getEntry(redis, userId, kind, id);
  if (entry === null || entry.deletedAt !== undefined) return null;
  return stored(kind, userId, id, entry.modifiedAt, make);
}

async function folders(userId: string, of?: readonly string[]): Listed<StoredFolder> {
  const redis = getRedis();
  if (redis === null) return null;
  const live = new Map(
    Object.entries(await getIndex(redis, userId, 'folders')).filter(
      ([id, entry]) => entry.deletedAt === undefined && VALID_ID.folders(id)
    )
  );
  const read: StoredFolder[] = [];
  const seen = new Set<string>();
  let next = [...(of ?? live.keys())];
  // Each round reads the parents that the round before it named, and no folder two times.
  while (next.length > 0) {
    const ids = [...new Set(next)].filter((id) => live.has(id) && !seen.has(id));
    ids.forEach((id) => seen.add(id));
    next = [];
    for (let at = 0; at < ids.length; at += FOLDER_READS_AT_ONCE) {
      const group = await Promise.all(
        ids
          .slice(at, at + FOLDER_READS_AT_ONCE)
          .map((id) => stored('folders', userId, id, live.get(id)?.modifiedAt ?? 0, folder))
      );
      for (const one of group) {
        if (one === null) continue;
        read.push(one);
        const parentId = (one.folder as { parentId?: unknown } | null)?.parentId;
        if (of !== undefined && typeof parentId === 'string') next.push(parentId);
      }
    }
  }
  return { total: live.size, stored: read };
}

const layout: Make<StoredLayout> = (id, modifiedAt, envelope) => ({
  id,
  modifiedAt,
  layout: envelope.layout,
});
const design: Make<StoredDesign> = (id, modifiedAt, envelope) => ({
  id,
  modifiedAt,
  design: envelope.design,
});

const folder: Make<StoredFolder> = (id, modifiedAt, envelope) => ({
  id,
  modifiedAt,
  folder: envelope.folder,
});

export const syncSource: AccountSource = {
  folders,
  layouts: (userId, most) => newest('layouts', userId, most, layout),
  layout: (userId, id) => one('layouts', userId, id, layout),
  designs: (userId, most) => newest('designs', userId, most, design),
  design: (userId, id) => one('designs', userId, id, design),
};
