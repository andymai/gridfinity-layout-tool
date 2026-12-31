import type { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { economy } from './economy.js';

/** Longer than a function can run. A hold that nobody settled by then goes back to the account. */
export const HOLD_MS = 15 * 60 * 1000;

const HOLD = 'hold:';
const ANSWER = 'answer:';

/** Each key counts one day. */
const FREE_ENDS_SECONDS = 2 * 24 * 60 * 60;

/** How long the credits of an answer can still go back. */
export const ANSWER_MS = 24 * 60 * 60 * 1000;

/** Each key counts one month. */
const BACK_SECONDS = 32 * 24 * 60 * 60;

/** The credits of `v2` that one credit of the old pack is worth: it was sold for 20 cents. */
const OLD_CREDIT_WORTH = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a refund waits for its payment. Stripe sends an event again for three days. */
const EARLY_REFUND_SECONDS = 30 * 24 * 60 * 60;

// Moves an account to the credits of `v2`, once: `economy` stays as its mark, also
// while the switch is off again. The payments, holds and answers move too, because
// a refund, a failure or a bad answer can still change the balance by them. The
// mark names the holds, because their questions end with the old number. Each
// payment before the mark is one of the old pack, since a new sale moves its
// account first.
const MOVE_LUA = `
local function move(account)
  if redis.call('HEXISTS', account, 'economy') == 1 then return end
  local mark = 'v2'
  local fields = redis.call('HGETALL', account)
  for i = 1, #fields, 2 do
    local name, value = fields[i], fields[i + 1]
    local kind = string.match(name, '^%a+')
    if kind == 'balance' then
      redis.call('HSET', account, name, tonumber(value) * ${OLD_CREDIT_WORTH})
    elseif kind == 'credits' then
      local given = tonumber(redis.call('HGET', name, 'given') or '0')
      redis.call('HSET', name, 'worth', ${OLD_CREDIT_WORTH}, 'given', given * ${OLD_CREDIT_WORTH})
    elseif kind == 'hold' or kind == 'answer' then
      local held, rest = string.match(value, '^(%d+)(.*)$')
      redis.call('HSET', account, name, tonumber(held) * ${OLD_CREDIT_WORTH} .. rest)
      if kind == 'hold' then mark = mark .. ' ' .. name end
    end
  end
  redis.call('HSET', account, 'economy', mark)
end
`;

const MOVE_ACCOUNT_LUA = `${MOVE_LUA}
if redis.call('EXISTS', KEYS[1]) == 1 then move(KEYS[1]) end
`;

// Moves the balance to what the payment gives after its refunds. The buyer can
// have used some of the credits already, so the balance ends at zero. A question
// that still runs holds credits outside the balance, and would give them back
// after the refund, so the rest comes from there. Then from the questions that
// wait and the answers of the last day: theirs are used, so they do not count,
// but a failure or a bad answer can give them back too. The account keeps a mark of each payment in it: a person who deletes the
// account and signs in again gets the same id, and an old refund must not take
// from the new balance.
//
// A pass moves its end in the same way, never to before `now`, and answers 0 for
// a refund, because it takes no credits.
const APPLY_LUA = `
local passMs = redis.call('HGET', KEYS[1], 'passMs')
local bought = tonumber(passMs or redis.call('HGET', KEYS[1], 'credits'))
local worth = tonumber(redis.call('HGET', KEYS[1], 'worth') or '1')
local refunded = tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0')
local given = (bought - math.floor(bought * refunded + 0.5)) * worth
local change = given - tonumber(redis.call('HGET', KEYS[1], 'given') or '0')
redis.call('HSET', KEYS[1], 'given', given)
if redis.call('HEXISTS', KEYS[2], KEYS[1]) == 0 then return 0 end
if passMs then
  local ends = tonumber(redis.call('HGET', KEYS[2], 'passUntil') or '0')
  if change > 0 or ends > now then
    redis.call('HSET', KEYS[2], 'passUntil', math.max(now, math.max(now, ends) + change))
  end
  return math.max(change, 0)
end
local moved = math.max(change, -tonumber(redis.call('HGET', KEYS[2], 'balance') or '0'))
if moved ~= 0 then redis.call('HINCRBY', KEYS[2], 'balance', moved) end
local short = moved - change
local fields = short > 0 and redis.call('HGETALL', KEYS[2]) or {}
for _, kind in ipairs({ '', ' used' }) do
  for i = 1, #fields, 2 do
    local held, ends, used = string.match(fields[i + 1], '^(%d+) (%d+)(.*)$')
    if held and used == kind and short > 0 then
      local taken = math.min(tonumber(held), short)
      redis.call('HSET', KEYS[2], fields[i], string.format('%d %s%s', tonumber(held) - taken, ends, used))
      short = short - taken
      if used == '' then moved = moved - taken end
    end
  end
end
return moved
`;

const REFUNDED_LUA = `
local now = tonumber(ARGV[1])
${APPLY_LUA}`;

// A payment of no account keeps its record with an empty user, so that Stripe's
// next try of the same event does not count as a new payment.
const GRANT_LUA = `${MOVE_LUA}
if redis.call('HEXISTS', KEYS[1], 'user') == 1 then return 0 end
local open = redis.call('EXISTS', KEYS[3]) == 1
redis.call('HSET', KEYS[1], 'user', open and ARGV[1] or '', ARGV[2], ARGV[3])
redis.call('PERSIST', KEYS[1])
if not open then return -1 end
local oldPack = ARGV[4] == '1'
if ARGV[5] == '1' or not oldPack then move(KEYS[2]) end
if oldPack and redis.call('HEXISTS', KEYS[2], 'economy') == 1 then
  redis.call('HSET', KEYS[1], 'worth', ${OLD_CREDIT_WORTH})
end
redis.call('HSET', KEYS[2], KEYS[1], 1)
local now = tonumber(ARGV[6])
${APPLY_LUA}`;

const FORGET_LUA = `
for _, field in ipairs(redis.call('HKEYS', KEYS[1])) do
  if string.sub(field, 1, #ARGV[1]) == ARGV[1] then redis.call('HSET', field, 'user', '') end
end
redis.call('DEL', KEYS[1])
`;

const REFUND_LUA = `
local before = tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0')
if tonumber(ARGV[1]) > before then redis.call('HSET', KEYS[1], 'refunded', ARGV[1]) end
local user = redis.call('HGET', KEYS[1], 'user')
if not user then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return user
`;

const HOLD_LUA = `
local fields = redis.call('HGETALL', KEYS[1])
for i = 1, #fields, 2 do
  local held, ends, used = string.match(fields[i + 1], '^(%d+) (%d+)(.*)$')
  if held and tonumber(ends) <= tonumber(ARGV[3]) then
    redis.call('HDEL', KEYS[1], fields[i])
    if used == '' then redis.call('HINCRBY', KEYS[1], 'balance', held) end
  end
end
local balance = tonumber(redis.call('HGET', KEYS[1], 'balance') or '0')
if balance < tonumber(ARGV[2]) then return 0 end
if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2] .. ' ' .. ARGV[4]) == 0 then return 0 end
redis.call('HINCRBY', KEYS[1], 'balance', -tonumber(ARGV[2]))
return 1
`;

const SETTLE_LUA = `
local hold = redis.call('HGET', KEYS[1], ARGV[1])
if not hold then return 0 end
redis.call('HDEL', KEYS[1], ARGV[1])
local held = tonumber(string.match(hold, '^%d+'))
local old = string.find(redis.call('HGET', KEYS[1], 'economy') or '', ARGV[1], 1, true)
local used = math.min(tonumber(ARGV[2]) * (old and ${OLD_CREDIT_WORTH} or 1), held)
if KEYS[2] then
  local ends = redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], ARGV[6])
  if ends <= tonumber(ARGV[5]) then used = 0 end
end
if held > used then redis.call('HINCRBY', KEYS[1], 'balance', held - used) end
if used > 0 then redis.call('HSET', KEYS[1], ARGV[3], used .. ' ' .. ARGV[4] .. ' used') end
return used
`;

const WAIT_LUA = `
local hold = redis.call('HGET', KEYS[1], ARGV[1])
if hold then
  redis.call('HSET', KEYS[1], ARGV[1], string.match(hold, '^%d+') .. ' ' .. ARGV[2] .. ' used')
end
`;

const BACK_LUA = `
local held, ends = string.match(redis.call('HGET', KEYS[1], ARGV[1]) or '', '^(%d+) (%d+)')
if not held or tonumber(held) == 0 or tonumber(ends) <= tonumber(ARGV[2]) then return -1 end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[3]) then return 0 end
redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], ARGV[4])
redis.call('HDEL', KEYS[1], ARGV[1])
redis.call('HINCRBY', KEYS[1], 'balance', held)
return tonumber(held)
`;

// `<id> <end>` while the free question runs, then `<id> used`.
const BEGIN_TRIAL_LUA = `
local trial = redis.call('HGET', KEYS[1], 'trial')
if trial and (tonumber(string.match(trial, ' (%d+)$')) or math.huge) > tonumber(ARGV[1]) then return 0 end
redis.call('HSET', KEYS[1], 'trial', ARGV[2] .. ' ' .. ARGV[3])
return 1
`;

const END_TRIAL_LUA = `
local trial = redis.call('HGET', KEYS[1], 'trial')
if not trial or string.match(trial, '^%S+') ~= ARGV[1] then return 0 end
local back = ARGV[2] == '0'
if KEYS[2] then
  local ends = redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], ARGV[4])
  back = ends <= tonumber(ARGV[3])
end
if back then return redis.call('HDEL', KEYS[1], 'trial') end
redis.call('HSET', KEYS[1], 'trial', ARGV[1] .. ' used')
return 0
`;

/** Call it before each read or write of a number of credits. */
async function moveToEconomy(redis: Redis, userId: string): Promise<void> {
  if (economy() === 'v2') await redis.eval(MOVE_ACCOUNT_LUA, 1, userCreditsKey(userId));
}

/** `no-account`: the account was deleted before its payment arrived, so the buyer gets nothing for the money. */
type Grant = 'added' | 'known' | 'no-account';

async function grant(
  redis: Redis,
  payment: { readonly id: string; readonly userId: string },
  bought: readonly [field: 'credits' | 'passMs', amount: number],
  oldPack: boolean,
  now = Date.now()
): Promise<Grant> {
  const { id, userId } = payment;
  const keys = [creditPaymentKey(id), userCreditsKey(userId), userProfileKey(userId)];
  const args = [userId, ...bought, oldPack ? 1 : 0, economy() === 'v2' ? 1 : 0, now];
  const added = Number(await redis.eval(GRANT_LUA, 3, ...keys, ...args));
  if (added < 0) return 'no-account';
  return added > 0 ? 'added' : 'known';
}

/** Adds the credits of a payment, once. */
export function grantCredits(
  redis: Redis,
  payment: {
    readonly id: string;
    readonly userId: string;
    readonly credits: number;
    /** Absent for the old pack, whose credits are worth more in `v2`. */
    readonly product?: string;
  }
): Promise<Grant> {
  return grant(redis, payment, ['credits', payment.credits], payment.product === undefined);
}

/** Adds the days of a payment to the pass of the account, once: after the ones that still run. */
export function grantPass(
  redis: Redis,
  payment: { readonly id: string; readonly userId: string; readonly days: number },
  now = Date.now()
): Promise<Grant> {
  return grant(redis, payment, ['passMs', payment.days * DAY_MS], false, now);
}

/** A pass that runs, and when it ends, in ms. */
export interface Pass {
  readonly until: number;
}

/** The pass of the account. Null: it has none, or it ended. */
export async function passOf(redis: Redis, userId: string, now = Date.now()): Promise<Pass | null> {
  const until = Number(await redis.hget(userCreditsKey(userId), 'passUntil'));
  return until > now ? { until } : null;
}

/**
 * Deletes the credits of an account, and takes the account out of its payment records.
 * Call it after the profile is gone: a payment adds credits only while there is one.
 */
export async function forgetCredits(redis: Redis, userId: string): Promise<void> {
  await redis.eval(FORGET_LUA, 1, userCreditsKey(userId), creditPaymentKey(''));
}

/** The credits that a question can use now. */
export async function readCredits(redis: Redis, userId: string, now = Date.now()): Promise<number> {
  await moveToEconomy(redis, userId);
  const key = userCreditsKey(userId);
  const fields = Object.entries(await redis.hgetall(key));
  const old = fields.filter(
    ([name, value]) => name.startsWith(ANSWER) && Number(value.split(' ')[1]) <= now
  );
  if (old.length > 0) await redis.hdel(key, ...old.map(([name]) => name));
  return fields.reduce((sum, [name, value]) => {
    if (name === 'balance') return sum + Number(value);
    const [held = 0, ends = Infinity] = value.split(' ').map(Number);
    const back = name.startsWith(HOLD) && !value.endsWith(' used') && ends <= now;
    return back ? sum + held : sum;
  }, 0);
}

/** Takes credits for a question while it runs. False when the account has too few. */
export async function holdCredits(
  redis: Redis,
  userId: string,
  hold: { readonly id: string; readonly credits: number },
  now = Date.now()
): Promise<boolean> {
  await moveToEconomy(redis, userId);
  const args = [`${HOLD}${hold.id}`, hold.credits, now, now + HOLD_MS];
  return (await redis.eval(HOLD_LUA, 1, userCreditsKey(userId), ...args)) === 1;
}

/** An end that uses no credits the first `limit` times. */
export interface FreeEnds {
  /** The key that counts them. */
  readonly key: string;
  readonly limit: number;
}

/**
 * Ends a hold: `used` of its credits are gone, and the others go back. Gives
 * the number that is gone. The count of `free` is in the same write, so a
 * failure cannot take the credits of a free end.
 */
export async function settleCredits(
  redis: Redis,
  userId: string,
  holdId: string,
  used: number,
  free?: FreeEnds,
  now = Date.now()
): Promise<number> {
  await moveToEconomy(redis, userId);
  const keys = [userCreditsKey(userId), ...(free ? [free.key] : [])];
  // The same form as a hold that waits, so a refund takes its part from the answer too.
  const answer = [`${ANSWER}${holdId}`, now + ANSWER_MS];
  const limit = free ? [free.limit, FREE_ENDS_SECONDS] : [];
  const args = [`${HOLD}${holdId}`, used, ...answer, ...limit];
  return Number(await redis.eval(SETTLE_LUA, keys.length, ...keys, ...args));
}

/**
 * Keeps the hold of a question that waits for its reader, with its credits
 * used: at `until` they are gone. Before that, `settleCredits` can still give
 * them back, one time, and without the part that a refund took.
 */
export async function waitCredits(
  redis: Redis,
  userId: string,
  holdId: string,
  until: number
): Promise<void> {
  await redis.eval(WAIT_LUA, 1, userCreditsKey(userId), `${HOLD}${holdId}`, until);
}

/**
 * Gives back the credits of a bad answer, and gives their number. 0: the
 * account had all of its `times`. Null: this answer has none to give back.
 */
export async function giveBackAnswer(
  redis: Redis,
  userId: string,
  holdId: string,
  times: { readonly key: string; readonly limit: number },
  now = Date.now()
): Promise<number | null> {
  await moveToEconomy(redis, userId);
  const args = [`${ANSWER}${holdId}`, now, times.limit, BACK_SECONDS];
  const back = Number(await redis.eval(BACK_LUA, 2, userCreditsKey(userId), times.key, ...args));
  return back < 0 ? null : back;
}

/** Whether the account still has its one free question on Deep. */
export async function hasTrial(redis: Redis, userId: string, now = Date.now()): Promise<boolean> {
  const trial = await redis.hget(userCreditsKey(userId), 'trial');
  return trial === null || Number(trial.split(' ')[1]) <= now;
}

/** Takes the free question for the question `id`. False: it runs already, or it is used. */
export async function beginTrial(
  redis: Redis,
  userId: string,
  id: string,
  now = Date.now()
): Promise<boolean> {
  const args = [now, id, now + HOLD_MS];
  return (await redis.eval(BEGIN_TRIAL_LUA, 1, userCreditsKey(userId), ...args)) === 1;
}

/** Marks the free question as used, or gives it back when the question `id` took it. True: it went back. */
export async function endTrial(
  redis: Redis,
  userId: string,
  id: string,
  used: boolean,
  free?: FreeEnds
): Promise<boolean> {
  const keys = [userCreditsKey(userId), ...(free ? [free.key] : [])];
  const args = [id, used ? 1 : 0, ...(free ? [free.limit, FREE_ENDS_SECONDS] : [])];
  return (await redis.eval(END_TRIAL_LUA, keys.length, ...keys, ...args)) === 1;
}

/**
 * Takes back what a refunded payment gave: its credits, whose number this
 * gives, or the days of a pass. `share` is the part of the price that went back
 * in all refunds together.
 *
 * Stripe can tell of a refund before its payment, and this account also sells
 * other things. So the share of an unknown payment waits for a while, and
 * the grant counts it.
 */
export async function takeBackCredits(
  redis: Redis,
  paymentId: string,
  share: number,
  now = Date.now()
): Promise<number> {
  const key = creditPaymentKey(paymentId);
  const userId = await redis.eval(REFUND_LUA, 1, key, share, EARLY_REFUND_SECONDS);
  if (typeof userId !== 'string' || userId === '') return 0;
  await moveToEconomy(redis, userId);
  return 0 - Number(await redis.eval(REFUNDED_LUA, 2, key, userCreditsKey(userId), now));
}
