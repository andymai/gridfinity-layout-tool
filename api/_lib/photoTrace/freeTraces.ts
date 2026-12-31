import type { VercelRequest } from '@vercel/node';
import type { FreeTraces } from '../agent/index.js';
import { FREE } from '../credits/economy.js';
import { isStaff } from '../docsAsk/access.js';
import { addressGroup } from '../docsAsk/address.js';
import { ADDRESS_ACCOUNTS, personTag } from '../docsAsk/dayLimits.js';
import { backAt, spendDay } from '../docsAsk/spend.js';
import { logger } from '../logger.js';
import { getClientIP, getRedis } from '../rateLimit.js';
import { photoTraceFreeKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { readOptionalSession } from '../session.js';

/** From the last trace, because an address gets another owner in time. */
const ADDRESS_SECONDS = 90 * 24 * 60 * 60;

// The starting traces need room in every count, so an account has none on an
// address that used its own. After them a trace of the day is there while none
// was used that day. A starting trace counts as the trace of its day too, so
// the daily one begins the day after the last starting trace. `ARGV[1]` is a
// UTC date. Gives what was left before, whether it took a starting one, and
// whether it left the account out.
//
// The third key is the profile of an account. With none, the account was
// deleted while the request ran, and a write would bring its ledger hash back:
// the trace then counts for the address alone, with the limit of a signed-out asker.
const TAKE_LUA = `
local first, address, gone = 1, math.min(#KEYS, 2), 0
if #KEYS == 3 and redis.call('EXISTS', KEYS[3]) == 0 then first, gone = 2, 1 end
local starts, today, uses = ${FREE.startTraces}, math.huge, {}
for i = first, address do
  local used, day, n = unpack(redis.call('HMGET', KEYS[i], 'traces', 'traceDay', 'traceUses'))
  uses[i] = day == ARGV[1] and tonumber(n) or 0
  starts = math.min(starts, ${FREE.startTraces} - tonumber(used or '0'))
  today = math.min(today, (gone == 1 and ${FREE.tracesADay} or tonumber(ARGV[i + 2])) - uses[i])
end
local left = starts > 0 and starts or math.max(0, today)
if ARGV[2] == 'read' or left == 0 then return { left, 0, gone } end
for i = first, address do
  if starts > 0 then redis.call('HINCRBY', KEYS[i], 'traces', 1) end
  redis.call('HSET', KEYS[i], 'traceDay', ARGV[1], 'traceUses', uses[i] + 1)
end
redis.call('EXPIRE', KEYS[address], ${ADDRESS_SECONDS})
return { left, starts > 0 and 1 or 0, gone }
`;

// An account that was deleted since then stays gone.
const GIVE_BACK_LUA = `
for _, key in ipairs(KEYS) do
  if redis.call('HEXISTS', key, 'traceDay') == 1 then
    redis.call('HINCRBY', key, 'traces', -tonumber(ARGV[2]))
    if redis.call('HGET', key, 'traceDay') == ARGV[1] then redis.call('HINCRBY', key, 'traceUses', -1) end
  end
end
`;

/** The counts that a trace enters, the one of the address last, each with its limit for a day. */
interface Counts {
  readonly keys: readonly string[];
  readonly limits: readonly number[];
  /** Of the account whose count is the first key. */
  readonly profile?: string;
}

/** Null for a staff account, which has no limit. */
async function countsOf(req: VercelRequest): Promise<Counts | null> {
  const session = await readOptionalSession(req);
  if (session && isStaff(session.userId)) return null;
  const address = photoTraceFreeKey(
    personTag('photoTrace', `ip:${addressGroup(getClientIP(req))}`)
  );
  if (!session) return { keys: [address], limits: [FREE.tracesADay] };
  return {
    keys: [userCreditsKey(session.userId), address],
    limits: [FREE.tracesADay, FREE.tracesADay * ADDRESS_ACCOUNTS],
    profile: userProfileKey(session.userId),
  };
}

async function count(
  { keys, limits, profile }: Counts,
  mode: 'take' | 'read',
  day: string
): Promise<{ left: number; start: number; counted: readonly string[] }> {
  const redis = getRedis();
  if (!redis) {
    if (process.env.VERCEL_ENV === 'production') throw new Error('The trace count failed');
    return { left: FREE.startTraces, start: 0, counted: keys };
  }
  const all = profile === undefined ? keys : [...keys, profile];
  const reply = await redis.eval(TAKE_LUA, all.length, ...all, day, mode, ...limits);
  const [left = 0, start = 0, gone = 0] = reply as number[];
  return { left, start, counted: gone === 1 ? keys.slice(-1) : keys };
}

/**
 * Counts one free trace of the asker. Null: none is left today. Else a
 * function that gives it back, for a trace that failed or found no tool.
 */
export async function takeTrace(req: VercelRequest): Promise<(() => Promise<void>) | null> {
  const counts = await countsOf(req);
  if (counts === null) return () => Promise.resolve();
  const day = spendDay();
  const { left, start, counted } = await count(counts, 'take', day);
  if (left === 0) return null;
  return async () => {
    // A give-back that fails must not fail the answer that is on its way.
    await getRedis()
      ?.eval(GIVE_BACK_LUA, counted.length, ...counted, day, start)
      .catch((caught: unknown) => {
        logger.error('Free trace give-back failed', { error: String(caught) });
      });
  };
}

/** What the asker has left. Null for a staff account. */
export async function freeTracesLeft(req: VercelRequest): Promise<FreeTraces | null> {
  const counts = await countsOf(req);
  if (counts === null) return null;
  const { left } = await count(counts, 'read', spendDay());
  return { left, backAt: left > 0 ? null : backAt() };
}
