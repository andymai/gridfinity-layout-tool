import type { Redis } from 'ioredis';
import { deleteBlob, getJson } from './blobStore.js';
import { logger } from './logger.js';
import { checkQuota, type QuotaCheck, type QuotaIntent } from './quota.js';
import { syncItemBlobPath, userVersionsSettlingKey } from './redisKeys.js';
import { acquireLock } from './redisLock.js';
import { getEntry, getIndexes, upsertEntryIf, type IndexEntry } from './userIndex.js';

type Index = Record<string, IndexEntry>;

export const HIDDEN_VERSION_KEEP_MS = 31 * 24 * 60 * 60 * 1_000;

const READS_AT_ONCE = 25;
const SETTLE_LOCK_MS = 60_000;

function designDeletedAt(designId: string | undefined, designs: Index): number | undefined {
  return designId !== undefined && Object.hasOwn(designs, designId)
    ? designs[designId].deletedAt
    : undefined;
}

export function versionsWithDesign(versions: Index, designs: Index): Index {
  const listed: Index = {};
  for (const [id, { designId, ...entry }] of Object.entries(versions)) {
    const deletedAt = designDeletedAt(designId, designs);
    if (entry.deletedAt !== undefined || deletedAt === undefined) {
      listed[id] = entry;
    } else if (entry.modifiedAt <= deletedAt) {
      listed[id] = { modifiedAt: deletedAt, sizeBytes: 0, deletedAt };
    }
  }
  return listed;
}

export async function checkVersionQuota(
  redis: Redis,
  userId: string,
  designId: string,
  intent: QuotaIntent
): Promise<QuotaCheck> {
  const check = async (): Promise<QuotaCheck> => {
    const { designs, designVersions } = await getIndexes(redis, userId, [
      'designs',
      'designVersions',
    ]);
    const isHidden = (id?: string): boolean => designDeletedAt(id, designs) !== undefined;
    const sameGroup = Object.entries(designVersions).filter(
      ([, entry]) => isHidden(entry.designId) === isHidden(designId)
    );
    return checkQuota(redis, userId, 'designVersions', intent, Object.fromEntries(sameGroup));
  };
  const first = await check();
  if (first.ok) return first;
  await settleVersions(redis, userId);
  return check();
}

export async function deletedDesignOf(
  redis: Redis,
  userId: string,
  entry: IndexEntry
): Promise<IndexEntry | null> {
  if (entry.designId === undefined) return null;
  const design = await getEntry(redis, userId, 'designs', entry.designId);
  return design?.deletedAt === undefined ? null : design;
}

export async function settleAfterDesignDelete(redis: Redis, userId: string): Promise<void> {
  try {
    const release = await acquireLock(redis, userVersionsSettlingKey(userId), SETTLE_LOCK_MS);
    if (release === null) return;
    try {
      await settleVersions(redis, userId);
    } finally {
      await release();
    }
  } catch (error) {
    logger.warn('Settling the versions after a design delete failed', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function settleVersions(redis: Redis, userId: string): Promise<void> {
  const { designs, designVersions } = await getIndexes(redis, userId, [
    'designs',
    'designVersions',
  ]);
  const live = Object.entries(designVersions).filter(([, entry]) => entry.deletedAt === undefined);
  for (let start = 0; start < live.length; start += READS_AT_ONCE) {
    await Promise.all(
      live
        .slice(start, start + READS_AT_ONCE)
        .map(([id, entry]) => settleVersion(redis, userId, id, entry, designs))
    );
  }
}

async function settleVersion(
  redis: Redis,
  userId: string,
  id: string,
  entry: IndexEntry,
  designs: Index
): Promise<void> {
  const path = syncItemBlobPath(userId, 'designVersions', id);
  const designId = entry.designId ?? (await readDesignId(path));
  if (designId === undefined) return;
  const remove = async (deletedAt: number): Promise<void> => {
    const gone = { modifiedAt: deletedAt, sizeBytes: 0, deletedAt };
    if (await upsertEntryIf(redis, userId, 'designVersions', id, entry, gone)) {
      await deleteBlob(path);
    }
  };
  const isNamed = entry.designId !== undefined;
  if (!isNamed && (await getEntry(redis, userId, 'designs', designId)) === null) {
    const stillUploadableAt = entry.modifiedAt - 1;
    await remove(stillUploadableAt);
    return;
  }
  const deletedAt = designDeletedAt(designId, designs);
  if (deletedAt !== undefined && Date.now() - deletedAt > HIDDEN_VERSION_KEEP_MS) {
    await remove(deletedAt);
    return;
  }
  if (!isNamed) {
    await upsertEntryIf(redis, userId, 'designVersions', id, entry, { ...entry, designId });
  }
}

async function readDesignId(path: string): Promise<string | undefined> {
  try {
    const stored = await getJson<{ designVersion?: { designId?: unknown } }>(path);
    const designId = stored?.designVersion?.designId;
    return typeof designId === 'string' ? designId : undefined;
  } catch {
    return undefined;
  }
}
