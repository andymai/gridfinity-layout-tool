import { randomUUID } from 'node:crypto';
import { err, ok } from '../agent/index.js';
import type { Result } from '../agent/index.js';
import {
  resource as designs,
  SCHEMA_VERSION as DESIGN_SCHEMA_VERSION,
} from '../../sync/designs/[id].js';
import { resource as layouts, SCHEMA_VERSION } from '../../sync/layouts/[id].js';
import type { SyncEnvelope, SyncResourceConfig } from '../../sync/lib/resourceHandler.js';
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
  addDesign(userId: string, design: { name: string; params: unknown }): Promise<SaveResult>;
}

const refused = (reason: SaveRefusal, message: string): SaveResult => err({ reason, message });

async function add<T extends SyncEnvelope>(
  resource: SyncResourceConfig<T>,
  schemaVersion: number,
  what: string,
  userId: string,
  payload: unknown
): Promise<SaveResult> {
  const redis = getRedis();
  if (redis === null) return refused('unavailable', 'The account is not available at this time.');
  const rate = await checkRateLimit(userId, 'sync.write');
  if (!rate.allowed) {
    return refused('rate', `Too many saves. Try again in ${rate.retryAfterSeconds} seconds.`);
  }
  const id = randomUUID();
  const modifiedAt = Date.now();
  const built = resource.buildPut(payload, modifiedAt, id, { schemaVersion });
  if (!built.ok) return refused('invalid', built.error);
  // A mesh file belongs to the account that uploaded it, and no tool here uploads one.
  if ((built.meshHashes?.length ?? 0) > 0) {
    return refused('invalid', `A ${what} with an imported model cannot be saved here.`);
  }
  const quota = await checkQuota(redis, userId, resource.kind, {
    op: 'put',
    sizeBytes: built.sizeBytes,
  });
  if (!quota.ok) {
    return refused(
      'quota',
      `The account is full (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}. The maker must delete a ${what} first.`
    );
  }
  await putJson(`users/${userId}/${resource.kind}/${id}.json`, built.envelope);
  await upsertEntry(redis, userId, resource.kind, id, { modifiedAt, sizeBytes: built.sizeBytes });
  recordSyncCommit(resource.kind, 'put');
  return ok({ id, modifiedAt });
}

export const syncStore: AccountStore = {
  addLayout: (userId, layout) => add(layouts, SCHEMA_VERSION, 'layout', userId, layout),
  addDesign: (userId, design) =>
    add(designs, DESIGN_SCHEMA_VERSION, 'design', userId, { ...design, tags: [] }),
};
