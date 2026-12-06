import { randomUUID } from 'node:crypto';
import { PROPOSAL_LIMITS, err, ok, storedProposal } from '../agent/index.js';
import type { Result, StoredProposal } from '../agent/index.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { userProposalsKey } from '../redisKeys.js';
import type { SaveError } from './accountStore.js';

export type ProposalDraft = Pick<StoredProposal, 'kind' | 'name' | 'changeSet'>;

/** The proposals of one account. A proposal changes nothing until the maker applies it in the app. */
export interface ProposalStore {
  add(userId: string, draft: ProposalDraft): Promise<Result<StoredProposal, SaveError>>;
  /** Newest first. Null when the store cannot answer. */
  list(userId: string): Promise<StoredProposal[] | null>;
}

const KEPT_MS = PROPOSAL_LIMITS.KEPT_DAYS * 24 * 60 * 60 * 1000;
export const PROPOSAL_BYTES_MAX = 64_000;

function parsed(json: string): StoredProposal | null {
  try {
    const read = storedProposal.safeParse(JSON.parse(json));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

type Redis = NonNullable<ReturnType<typeof getRedis>>;

async function kept(redis: Redis, userId: string, now: number): Promise<StoredProposal[]> {
  const key = userProposalsKey(userId);
  const live: StoredProposal[] = [];
  const dead: string[] = [];
  for (const [id, json] of Object.entries(await redis.hgetall(key))) {
    const proposal = parsed(json);
    if (proposal === null || now - proposal.createdAt > KEPT_MS) dead.push(id);
    else live.push(proposal);
  }
  if (dead.length > 0) await redis.hdel(key, ...dead);
  return live.sort((a, b) => b.createdAt - a.createdAt);
}

export const redisProposals: ProposalStore = {
  async add(userId, draft) {
    const redis = getRedis();
    if (redis === null) {
      return err({ reason: 'unavailable', message: 'The account is not available at this time.' });
    }
    const rate = await checkRateLimit(userId, 'sync.write');
    if (!rate.allowed) {
      return err({
        reason: 'rate',
        message: `Too many writes. Try again in ${rate.retryAfterSeconds} seconds.`,
      });
    }
    const now = Date.now();
    const proposal: StoredProposal = {
      ...draft,
      id: randomUUID(),
      createdAt: now,
      status: 'pending',
    };
    const json = JSON.stringify(proposal);
    if (Buffer.byteLength(json, 'utf8') > PROPOSAL_BYTES_MAX) {
      return err({ reason: 'invalid', message: 'The changes are too large for one proposal.' });
    }
    const pending = (await kept(redis, userId, now)).filter((one) => one.status === 'pending');
    if (pending.length >= PROPOSAL_LIMITS.PENDING_MAX) {
      return err({
        reason: 'quota',
        message: `The account has ${pending.length} pending proposals, the most that it keeps. The maker must apply or decline one in the app first.`,
      });
    }
    const key = userProposalsKey(userId);
    await redis.hset(key, proposal.id, json);
    await redis.expire(key, Math.ceil(KEPT_MS / 1000));
    return ok(proposal);
  },

  async list(userId) {
    const redis = getRedis();
    return redis === null ? null : kept(redis, userId, Date.now());
  },
};
