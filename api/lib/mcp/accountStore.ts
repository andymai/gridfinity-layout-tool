import { randomUUID } from 'node:crypto';
import { err, ok } from '../agent/index.js';
import type { Result } from '../agent/index.js';
import { resource as layouts, SCHEMA_VERSION } from '../../sync/layouts/[id].js';
import { putJson } from '../blobStore.js';
import { checkQuota } from '../quota.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { recordSyncCommit } from '../serverEvents.js';
import { upsertEntry } from '../userIndex.js';

export type SaveRefusal = 'unavailable' | 'rate' | 'invalid' | 'quota';

export interface Saved {
  readonly id: string;
  readonly modifiedAt: number;
}
export interface SaveError {
  readonly reason: SaveRefusal;
  readonly message: string;
}
export type SaveResult = Result<Saved, SaveError>;

/** The writes to one account. Each save makes a new item, so no save meets an item that a device edits. */
export interface AccountStore {
  addLayout(userId: string, layout: unknown): Promise<SaveResult>;
}

const refused = (reason: SaveRefusal, message: string): SaveResult => err({ reason, message });

export const syncStore: AccountStore = {
  async addLayout(userId, layout) {
    const redis = getRedis();
    if (redis === null) return refused('unavailable', 'The account is not available at this time.');
    const rate = await checkRateLimit(userId, 'sync.write');
    if (!rate.allowed) {
      return refused('rate', `Too many saves. Try again in ${rate.retryAfterSeconds} seconds.`);
    }
    const id = randomUUID();
    const modifiedAt = Date.now();
    const built = layouts.buildPut(layout, modifiedAt, id, { schemaVersion: SCHEMA_VERSION });
    if (!built.ok) return refused('invalid', built.error);
    const quota = await checkQuota(redis, userId, 'layouts', {
      op: 'put',
      sizeBytes: built.sizeBytes,
    });
    if (!quota.ok) {
      return refused(
        'quota',
        `The account is full (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}. The maker must delete a layout first.`
      );
    }
    await putJson(`users/${userId}/layouts/${id}.json`, built.envelope);
    await upsertEntry(redis, userId, 'layouts', id, { modifiedAt, sizeBytes: built.sizeBytes });
    recordSyncCommit('layouts', 'put');
    return ok({ id, modifiedAt });
  },
};
