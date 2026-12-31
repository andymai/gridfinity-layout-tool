import type { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { ALLOWANCE, GIFT_SUPPORTER_DAYS, USE_MICRO_USD } from './economy.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Longer than a function can run. A hold that nobody settled by then goes back to the account. */
export const HOLD_MS = 15 * 60 * 1000;

/** Under the cost of the cheapest call, an allowance pays for nothing more. */
const MIN_USE_MICRO_USD = Math.min(...Object.values(USE_MICRO_USD));

/** The start of the id that `kofiPaymentId` gives a Ko-fi payment. */
export const KOFI_PAYMENT = 'kofi-';

/** The start of the id of a grant that a person makes by hand. */
export const MANUAL_PAYMENT = 'manual-';

const HOLD = 'hold:';
const ANSWER = 'answer:';

/** Each key counts one day. */
const FREE_ENDS_SECONDS = 2 * 24 * 60 * 60;

/** How long the credits of an answer can still go back. */
export const ANSWER_MS = 24 * 60 * 60 * 1000;

/** Each key counts one month. */
const BACK_SECONDS = 32 * 24 * 60 * 60;

/** How long a refund waits for its payment. Stripe sends an event again for three days. */
const EARLY_REFUND_SECONDS = 30 * 24 * 60 * 60;

// Moves the balance to what the payment gives after its refunds. The buyer can
// have used some of the credits already, so the balance ends at zero. A question
// that still runs holds credits outside the balance, and would give them back
// after the refund, so the rest comes from there. Then from the questions that
// wait and the answers of the last day: theirs are used, so they do not count,
// but a failure or a bad answer can give them back too. The account keeps a mark of each payment in it: a person who deletes the
// account and signs in again gets the same id, and an old refund must not take
// from the new balance.
const BALANCE_LUA = `
local bought = tonumber(redis.call('HGET', KEYS[1], 'credits') or '')
if not bought then return 0 end
local refunded = tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0')
local given = bought - math.floor(bought * refunded + 0.5)
local change = given - tonumber(redis.call('HGET', KEYS[1], 'given') or '0')
redis.call('HSET', KEYS[1], 'given', given)
if redis.call('HEXISTS', KEYS[2], KEYS[1]) == 0 then return 0 end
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

// The refill runs only while the pass does, so an allowance from a gift has none.
// It stops at the usual amount, and takes nothing from what a gift put above
// that. `allowanceCap` is the most that the account may hold: a gift raises it.
// Each write counts the refill up to `now` first, before it changes the pass or
// the amount. `supporterOf` has the same rule for a read. `giftUntil` makes a
// Supporter too, with no refill.
//
// `giftLeft` is the part of the allowance that a gift of one time paid for and
// that is not used yet. It has no end: with no time running it is all that can
// be used, so what bought days or a membership left over stays with no one, and
// their refill never becomes money of a gift. While a time runs, the rest of
// the allowance pays first.
const ALLOWANCE_LUA = `
local now = tonumber(ARGV[1])
local function refilled(account)
  local cap = tonumber(redis.call('HGET', account, 'allowanceCap') or '${ALLOWANCE.capMicroUsd}')
  local left = tonumber(redis.call('HGET', account, 'allowance') or '0')
  local from = tonumber(redis.call('HGET', account, 'allowanceAt') or now)
  local to = math.min(now, tonumber(redis.call('HGET', account, 'passUntil') or '0'))
  local refill = math.floor(math.max(0, to - from) * ${ALLOWANCE.refillADayMicroUsd} / ${DAY_MS})
  return math.max(left, math.min(${ALLOWANCE.capMicroUsd}, left + refill)), cap
end
local function giftOf(account, left)
  return math.min(left, tonumber(redis.call('HGET', account, 'giftLeft') or '0'))
end
local function keep(account, left, gift)
  gift = math.max(0, math.min(left, gift))
  redis.call('HSET', account, 'allowance', left, 'allowanceAt', now, 'giftLeft', gift)
end
local function timed(account, left, gift)
  local pass = tonumber(redis.call('HGET', account, 'passUntil') or '0')
  local runs = math.max(pass, tonumber(redis.call('HGET', account, 'giftUntil') or '0')) > now
  return runs and left - gift or 0
end
`;

// A monthly gift adds no days: its end is a time after the gift, and the latest
// one counts. A gift of one time gives no time: its amount is money of a gift.
// A gift adds all of its amount, up to the most that an account holds. The cap
// rises by the gift and not to the new amount: a hold that is open now is not
// in the amount, and must fit when it comes back.
const GIFT_LUA = `${ALLOWANCE_LUA}
local gift = tonumber(redis.call('HGET', KEYS[1], 'giftMicroUsd') or '')
if not gift then return 0 end
local left, cap = refilled(KEYS[2])
local own = giftOf(KEYS[2], left)
left = math.min(${ALLOWANCE.mostMicroUsd}, left + gift)
redis.call('HSET', KEYS[2], 'allowanceCap', math.min(${ALLOWANCE.mostMicroUsd}, cap + gift))
keep(KEYS[2], left, ARGV[5] == '1' and own or own + gift)
local stop = now + ${GIFT_SUPPORTER_DAYS * DAY_MS}
-- A record of a version with one end for both kinds: the membership gets its own before this gift moves the other.
if redis.call('HGET', KEYS[2], 'member') == '1' and redis.call('HEXISTS', KEYS[2], 'memberUntil') == 0 then
  redis.call('HSET', KEYS[2], 'memberUntil', redis.call('HGET', KEYS[2], 'giftUntil') or '0')
end
redis.call('HDEL', KEYS[2], 'member')
if ARGV[5] == '1' and stop > tonumber(redis.call('HGET', KEYS[2], 'giftUntil') or '0') then
  redis.call('HSET', KEYS[2], 'giftUntil', stop)
end
if ARGV[5] == '1' and stop > tonumber(redis.call('HGET', KEYS[2], 'memberUntil') or '0') then
  redis.call('HSET', KEYS[2], 'memberUntil', stop)
end
return 1
`;

// Moves the end of the pass to what the payment gives after its refunds, and
// never to before now. A pass that is over stays as it ended. The payment
// keeps what it added to the allowance, and a refund takes its part of that
// back, down to the money of a gift: a membership or a later payment would
// make it usable again without the days.
const PASS_LUA = `${ALLOWANCE_LUA}
local bought = tonumber(redis.call('HGET', KEYS[1], 'passMs') or '')
if not bought then return 0 end
local refunded = tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0')
local given = bought - math.floor(bought * refunded + 0.5)
local change = given - tonumber(redis.call('HGET', KEYS[1], 'given') or '0')
redis.call('HSET', KEYS[1], 'given', given)
if change == 0 or redis.call('HEXISTS', KEYS[2], KEYS[1]) == 0 then return 0 end
local left = refilled(KEYS[2])
local own = giftOf(KEYS[2], left)
local ends = tonumber(redis.call('HGET', KEYS[2], 'passUntil') or '0')
if change > 0 then
  redis.call('HSET', KEYS[2], 'passUntil', math.max(now, ends) + change)
  redis.call('HINCRBY', KEYS[1], 'allowanceGiven', math.max(0, ${ALLOWANCE.startMicroUsd} - left))
  left = math.max(left, ${ALLOWANCE.startMicroUsd})
elseif ends > now then
  redis.call('HSET', KEYS[2], 'passUntil', math.max(now, ends + change))
end
-- After a grant too: its refund can arrive first.
local added = tonumber(redis.call('HGET', KEYS[1], 'allowanceGiven') or '0')
local back = math.floor(added * refunded + 0.5)
local before = tonumber(redis.call('HGET', KEYS[1], 'allowanceBack') or '0')
redis.call('HSET', KEYS[1], 'allowanceBack', back)
keep(KEYS[2], math.max(own, left - (back - before)), own)
return change
`;

// A payment of no account keeps its record with an empty user, so that Stripe's
// next try of the same event does not count as a new payment. A Ko-fi reward
// keeps none: it waits for the next account with its address, and a record
// would tell that account that the reward has landed. A grant by hand keeps
// none, so that its key can be used again. `supporterPayments` counts Stripe's
// payments for days, in the step that takes each one once: collect-only, for a
// later view of the wall. The wall counts Ko-fi's, and a grant by hand stands
// for a payment that is counted there.
const grantLua = (applyLua: string): string => `
if redis.call('HEXISTS', KEYS[1], 'user') == 1 then return 0 end
local open = redis.call('EXISTS', KEYS[3]) == 1
local stripe = not string.find(KEYS[1], ':${KOFI_PAYMENT}', 1, true)
  and not string.find(KEYS[1], ':${MANUAL_PAYMENT}', 1, true)
if not open and not stripe then return -1 end
redis.call('HSET', KEYS[1], 'user', open and ARGV[2] or '', ARGV[3], ARGV[4])
redis.call('PERSIST', KEYS[1])
if not open then return -1 end
redis.call('HSET', KEYS[2], KEYS[1], 1)
if ARGV[3] == 'passMs' and stripe then
  redis.call('HINCRBY', KEYS[2], 'supporterPayments', 1)
end
${applyLua}`;

const SPEND_LUA = `${ALLOWANCE_LUA}
if redis.call('HEXISTS', KEYS[1], 'allowance') == 0 then return 0 end
local before = refilled(KEYS[1])
local own = giftOf(KEYS[1], before)
local cost = tonumber(ARGV[2])
local left = math.max(0, before - cost)
keep(KEYS[1], left, own - math.max(0, cost - timed(KEYS[1], before, own)))
return left
`;

// Gives the part of the hold that is money of a gift, which the caller hands
// back with what the call did not use. -1: what can be used now holds less.
const HOLD_ALLOWANCE_LUA = `${ALLOWANCE_LUA}
local left = refilled(KEYS[1])
local own = giftOf(KEYS[1], left)
local hold = tonumber(ARGV[2])
local other = timed(KEYS[1], left, own)
if other + own < hold then return -1 end
local taken = math.max(0, hold - other)
keep(KEYS[1], left - hold, own - taken)
return taken
`;

const ADD_LUA = `${ALLOWANCE_LUA}
if redis.call('EXISTS', KEYS[2]) == 0 then return 0 end
local left, cap = refilled(KEYS[1])
local own = giftOf(KEYS[1], left)
if tonumber(ARGV[3]) > cap then
  cap = tonumber(ARGV[3])
  redis.call('HSET', KEYS[1], 'allowanceCap', cap)
end
left = math.min(cap, left + tonumber(ARGV[2]))
keep(KEYS[1], left, own + tonumber(ARGV[4]))
return left
`;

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
local used = math.min(tonumber(ARGV[2]), held)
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

/** `no-account`: the account was deleted before its payment arrived, so the buyer gets nothing for the money. */
export type Grant = 'added' | 'known' | 'no-account';

async function grant(
  redis: Redis,
  applyLua: string,
  payment: { readonly id: string; readonly userId: string },
  bought: readonly [field: 'credits' | 'passMs' | 'giftMicroUsd', amount: number, ...string[]],
  now: number
): Promise<Grant> {
  const { id, userId } = payment;
  const keys = [creditPaymentKey(id), userCreditsKey(userId), userProfileKey(userId)];
  const added = Number(await redis.eval(grantLua(applyLua), 3, ...keys, now, userId, ...bought));
  if (added < 0) return 'no-account';
  return added > 0 ? 'added' : 'known';
}

/** Adds the credits of a payment, once. */
export const grantCredits = (
  redis: Redis,
  payment: { readonly id: string; readonly userId: string; readonly credits: number }
): Promise<Grant> => grant(redis, BALANCE_LUA, payment, ['credits', payment.credits], Date.now());

/**
 * Adds the days of a payment to the pass, once: after the ones that still run.
 * The allowance goes up to its start again, and keeps what it has above that.
 */
export const grantPass = (
  redis: Redis,
  payment: { readonly id: string; readonly userId: string; readonly days: number },
  now = Date.now()
): Promise<Grant> => grant(redis, PASS_LUA, payment, ['passMs', payment.days * DAY_MS], now);

/**
 * Adds the whole gift to the allowance, once for each payment, up to
 * `ALLOWANCE.mostMicroUsd` in the account. `monthly`: the payment of a member,
 * which comes again, and makes a Supporter for `GIFT_SUPPORTER_DAYS` from now.
 * A gift of one time gives no time: the account is a Supporter with no end
 * while that allowance pays for something.
 */
export const grantGift = (
  redis: Redis,
  gift: {
    readonly id: string;
    readonly userId: string;
    readonly microUsd: number;
    readonly monthly: boolean;
  },
  now = Date.now()
): Promise<Grant> => {
  const bought = ['giftMicroUsd', Math.max(0, Math.floor(gift.microUsd))] as const;
  return grant(redis, GIFT_LUA, gift, [...bought, gift.monthly ? '1' : '0'], now);
};

export interface Supporter {
  /** When the account stops being a Supporter, in ms. Infinity with `noEnd`. */
  readonly until: number;
  /** No time runs: the money of a gift makes the Supporter, until it pays for nothing more. */
  readonly noEnd?: true;
  readonly allowanceMicroUsd: number;
  /** What counts as full: the usual amount, or what the account holds above it. */
  readonly capMicroUsd: number;
  /** The time of a monthly payment still runs, and bought days do not end later. */
  readonly member?: true;
  /** Only when a gift gives the time up to `until`: the end of the bought days, where the refill stops. 0: none were bought. */
  readonly refillUntil?: number;
  /** When a Ko-fi reward last landed on the account, in ms. */
  readonly kofiAt?: number;
}

/** The account as a Supporter now. Null: it is none, or its time ended. */
export async function supporterOf(
  redis: Redis,
  userId: string,
  now = Date.now()
): Promise<Supporter | null> {
  // `member` is the mark of a version that kept no end for the membership: its end was `giftUntil`.
  const fields = ['passUntil', 'allowance', 'allowanceAt', 'giftUntil', 'memberUntil', 'member'];
  const [pass, left, from, gift, memberEnd, old, own, kofiAt] = await redis.hmget(
    userCreditsKey(userId),
    ...fields,
    'giftLeft',
    'kofiAt'
  );
  const passUntil = Number(pass);
  const giftUntil = Number(gift);
  const timed = Math.max(passUntil, giftUntil);
  const ofGift = Math.min(Number(left), Number(own));
  const noEnd = timed <= now && ofGift >= MIN_USE_MICRO_USD;
  if (timed <= now && !noEnd) return null;
  const until = noEnd ? Infinity : timed;
  const passed = Math.max(0, Math.min(now, passUntil) - Number(from ?? now));
  const refill = Math.floor((passed * ALLOWANCE.refillADayMicroUsd) / DAY_MS);
  const byGift = noEnd || giftUntil > passUntil;
  const held = Number(left);
  const allowanceMicroUsd = noEnd
    ? ofGift
    : Math.max(held, Math.min(ALLOWANCE.capMicroUsd, held + refill));
  return {
    until,
    ...(noEnd ? { noEnd: true as const } : {}),
    allowanceMicroUsd,
    capMicroUsd: Math.max(ALLOWANCE.capMicroUsd, allowanceMicroUsd),
    ...(byGift && !noEnd && Number(memberEnd ?? (old === '1' ? giftUntil : 0)) > now
      ? { member: true }
      : {}),
    ...(byGift ? { refillUntil: passUntil } : {}),
    ...(kofiAt ? { kofiAt: Number(kofiAt) } : {}),
  };
}

/**
 * Takes the usual cost of a call before it starts, so that calls at the same
 * time cannot all start on one reading of the allowance. Null: what the
 * account can use now holds less. The number is the part that is money of a
 * gift: `addAllowance` gives an unused part back, and that much of it `toGift`.
 */
export async function takeAllowance(
  redis: Redis,
  userId: string,
  microUsd: number,
  now = Date.now()
): Promise<number | null> {
  const args = [now, microUsd];
  const gift = Number(await redis.eval(HOLD_ALLOWANCE_LUA, 1, userCreditsKey(userId), ...args));
  return gift < 0 ? null : gift;
}

/** Whether the account could take the cost of a call. */
export const holdAllowance = async (...hold: Parameters<typeof takeAllowance>): Promise<boolean> =>
  (await takeAllowance(...hold)) !== null;

/**
 * Takes what a model call cost from the allowance, down to zero, and gives what
 * is left. It takes it after the end of the pass too, because a call can end later.
 */
export async function spendAllowance(
  redis: Redis,
  userId: string,
  microUsd: number,
  now = Date.now()
): Promise<number> {
  const args = [now, Math.ceil(microUsd)];
  return Number(await redis.eval(SPEND_LUA, 1, userCreditsKey(userId), ...args));
}

/**
 * Adds to the allowance, up to its cap, and gives what it holds then.
 * `raiseCapTo` makes the cap larger for good, and never smaller. It keeps no
 * record of the payment, so the caller makes sure that each one adds once.
 */
export async function addAllowance(
  redis: Redis,
  userId: string,
  microUsd: number,
  { raiseCapTo = 0, toGift = 0 }: { readonly raiseCapTo?: number; readonly toGift?: number } = {},
  now = Date.now()
): Promise<number> {
  const keys = [userCreditsKey(userId), userProfileKey(userId)];
  const args = [now, Math.floor(microUsd), Math.floor(raiseCapTo), Math.floor(toGift)];
  return Number(await redis.eval(ADD_LUA, 2, ...keys, ...args));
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
 * Writes the refunded share of a payment, and gives its account. `share` is the
 * part of the price that went back in all refunds together. Null: nothing to
 * take back.
 *
 * Stripe can tell of a refund before its payment, and this account also sells
 * other things. So the share of an unknown payment waits for a while, and
 * the grant counts it.
 */
async function refund(redis: Redis, key: string, share: number): Promise<string | null> {
  const userId = await redis.eval(REFUND_LUA, 1, key, share, EARLY_REFUND_SECONDS);
  return typeof userId === 'string' && userId !== '' ? userId : null;
}

/** Takes back the credits of a payment that was refunded, and gives their number. */
export async function takeBackCredits(
  redis: Redis,
  paymentId: string,
  share: number
): Promise<number> {
  const key = creditPaymentKey(paymentId);
  const userId = await refund(redis, key, share);
  if (userId === null) return 0;
  return 0 - Number(await redis.eval(BALANCE_LUA, 2, key, userCreditsKey(userId)));
}

/** Takes back the days of a pass that was refunded. Null: this refund changes no pass. */
export async function takeBackPass(
  redis: Redis,
  paymentId: string,
  share: number,
  now = Date.now()
): Promise<{ readonly boughtDays: number; readonly days: number } | null> {
  const key = creditPaymentKey(paymentId);
  const userId = await refund(redis, key, share);
  if (userId === null) return null;
  const change = Number(await redis.eval(PASS_LUA, 2, key, userCreditsKey(userId), now));
  if (change === 0) return null;
  const bought = Number(await redis.hget(key, 'passMs'));
  return { boughtDays: bought / DAY_MS, days: Math.round(-change / DAY_MS) };
}
