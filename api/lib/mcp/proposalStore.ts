import { randomUUID } from 'node:crypto';
import { PROPOSAL_LIMITS, err, ok, storedProposal } from '../agent/index.js';
import type { Result, StoredProposal } from '../agent/index.js';
import { logger } from '../logger.js';
import { checkRateLimit, getRedis } from '../rateLimit.js';
import { userProfileKey, userProposalsKey } from '../redisKeys.js';
import type { SaveError } from './accountStore.js';

type Draft<T> = T extends unknown ? Omit<T, 'id' | 'createdAt' | 'status' | 'decidedAt'> : never;
export type ProposalDraft = Draft<StoredProposal>;

/** The proposals of one account. A proposal changes nothing until the maker applies it in the app. */
export interface ProposalStore {
  add(userId: string, draft: ProposalDraft): Promise<Result<StoredProposal, SaveError>>;
  /** Newest first. Null when the store cannot answer. */
  list(userId: string): Promise<StoredProposal[] | null>;
  /** Records what the maker did with a pending proposal. A decided proposal stays as it is. */
  decide(
    userId: string,
    id: string,
    status: 'applied' | 'declined'
  ): Promise<Result<null, 'unavailable' | 'notPending'>>;
}

const KEPT_MS = PROPOSAL_LIMITS.KEPT_DAYS * 24 * 60 * 60 * 1000;
export const PROPOSAL_BYTES_MAX = 64_000;
// With the pending limit, this keeps a list under the most that list_proposals gives.
export const DECIDED_KEPT = 100;

function parsed(json: string): StoredProposal | null {
  try {
    const read = storedProposal.safeParse(JSON.parse(json));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

type Redis = NonNullable<ReturnType<typeof getRedis>>;

// One step, so that these hold with requests that overlap: a deleted account
// gets no proposal, and an account does not go over its limit of pending ones.
const ADD_LUA = `
if redis.call('EXISTS', KEYS[2]) == 0 then return -1 end
local pending = 0
local all = redis.call('HGETALL', KEYS[1])
for i = 1, #all, 2 do
  local read, one = pcall(cjson.decode, all[i + 1])
  if not read or type(one) ~= 'table' or type(one.createdAt) ~= 'number'
    or one.createdAt < tonumber(ARGV[5]) then
    redis.call('HDEL', KEYS[1], all[i])
  elseif one.status == 'pending' then
    pending = pending + 1
  end
end
if pending >= tonumber(ARGV[4]) then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1
`;

// The script changes the end of the record as text. A decode and an encode in Lua
// turn an empty list into an object, which the record schema then refuses.
const PENDING_END = ',"status":"pending"}';
const DECIDE_LUA = `
local record = redis.call('HGET', KEYS[1], ARGV[1])
if not record or string.sub(record, -#ARGV[2]) ~= ARGV[2] then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], string.sub(record, 1, -#ARGV[2] - 1) .. ARGV[3])
return 1
`;

interface ProposalCommands extends Redis {
  proposalDecide(
    proposalsKey: string,
    id: string,
    pendingEnd: string,
    decidedEnd: string
  ): Promise<number>;
  proposalAdd(
    proposalsKey: string,
    profileKey: string,
    id: string,
    json: string,
    ttlSeconds: number,
    pendingMax: number,
    oldestKeptAt: number
  ): Promise<number>;
}

function commands(redis: Redis): ProposalCommands {
  const client = redis as ProposalCommands;
  if (typeof client.proposalAdd !== 'function') {
    client.defineCommand('proposalAdd', { numberOfKeys: 2, lua: ADD_LUA });
    client.defineCommand('proposalDecide', { numberOfKeys: 1, lua: DECIDE_LUA });
  }
  return client;
}

async function kept(redis: Redis, userId: string, now: number): Promise<StoredProposal[]> {
  const key = userProposalsKey(userId);
  const live: StoredProposal[] = [];
  const dead: string[] = [];
  for (const [id, json] of Object.entries(await redis.hgetall(key))) {
    const proposal = parsed(json);
    if (proposal === null || now - proposal.createdAt > KEPT_MS) dead.push(id);
    else live.push(proposal);
  }
  live.sort((a, b) => b.createdAt - a.createdAt);
  let decided = 0;
  const shown = live.filter((proposal) => {
    if (proposal.status === 'pending' || decided++ < DECIDED_KEPT) return true;
    dead.push(proposal.id);
    return false;
  });
  if (dead.length > 0) await redis.hdel(key, ...dead);
  return shown;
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
    if (!json.endsWith(PENDING_END)) throw new Error('proposal record: status must be last');
    if (Buffer.byteLength(json, 'utf8') > PROPOSAL_BYTES_MAX) {
      return err({ reason: 'invalid', message: 'The changes are too large for one proposal.' });
    }
    const added = await commands(redis).proposalAdd(
      userProposalsKey(userId),
      userProfileKey(userId),
      proposal.id,
      json,
      Math.ceil(KEPT_MS / 1000),
      PROPOSAL_LIMITS.PENDING_MAX,
      now - KEPT_MS
    );
    if (added === -1) {
      return err({ reason: 'unavailable', message: 'The account is not there.' });
    }
    if (added === 0) {
      return err({
        reason: 'quota',
        message: `The account has ${PROPOSAL_LIMITS.PENDING_MAX} pending proposals, the most that it keeps. The maker must apply or decline one in the app first.`,
      });
    }
    return ok(proposal);
  },

  async decide(userId, id, status) {
    const redis = getRedis();
    if (redis === null) return err('unavailable');
    const decided = await commands(redis).proposalDecide(
      userProposalsKey(userId),
      id,
      PENDING_END,
      `,"status":${JSON.stringify(status)},"decidedAt":${Date.now()}}`
    );
    if (decided !== 1) return err('notPending');
    // The decision is saved, so a failure of the trim does not become the answer.
    try {
      await kept(redis, userId, Date.now());
    } catch (error) {
      logger.warn('proposal history trim failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return ok(null);
  },

  async list(userId) {
    const redis = getRedis();
    return redis === null ? null : kept(redis, userId, Date.now());
  },
};
