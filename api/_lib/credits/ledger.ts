import type { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { ALLOWANCE, DAY_MS, GIFT_SUPPORTER_DAYS, USE_MICRO_USD } from './economy.js';

/**
 * Longer than a function can run. A credit hold that nobody settled by then
 * goes back to the account. An allowance hold does not: only `addAllowance`
 * gives its unused part back. After this time its marks (`giftHeld`,
 * `boughtHeld`) stop counting.
 */
export const HOLD_MS = 15 * 60 * 1000;

/** Under the cost of the cheapest call, an allowance pays for nothing more. */
const MIN_USE_MICRO_USD = Math.min(...Object.values(USE_MICRO_USD));

/** The start of the id that `kofiPaymentId` gives a Ko-fi payment. */
export const KOFI_PAYMENT = 'kofi-';

/** The start of the id of a grant that a person makes by hand. */
export const MANUAL_PAYMENT = 'manual-';

// Value: `<credits> <end in ms>`, then ` used` once the credits are spent.
// Five scripts and `readCredits` parse this form.
const HOLD = 'hold:';
const ANSWER = 'answer:';

/** Each key counts one day. */
const FREE_ENDS_SECONDS = 2 * 24 * 60 * 60;

/** How long the credits of an answer can still go back. */
export const ANSWER_MS = DAY_MS;

/** Each key counts one month. */
const BACK_SECONDS = 32 * 24 * 60 * 60;

/** How long a refund waits for its payment. Stripe sends an event again for three days. */
const EARLY_REFUND_SECONDS = 30 * 24 * 60 * 60;

// Moves the balance to what the payment gives after its refunds. The buyer can
// have used some of the credits already, so the balance ends at zero. A question
// that still runs holds credits outside the balance, and would give them back
// after the refund, so the rest comes from there. Then from the questions that
// wait and the answers of the last day: theirs are used, so they do not count,
// but a failure or a bad answer can give them back too.
//
// The account keeps a mark of each payment in it: a person who deletes the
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

/** One payment for days counts as this many units of `passUnits`, so a part of one is a whole number. */
const PASS_UNIT = 1_000_000;

// The account holds two kinds of money, and `allowance` is their sum.
//
// Bought money is what bought days give: the start with each payment, and the
// refill of each day up to the cap. It can be used only while bought days run,
// and what is left of it after them stays with no one. `passUnits` counts the
// payments for the days that run and that are not refunded, a part for a part:
// under one, the bought money stops at that part of the start, also for a hold
// that comes back after a refund. See PASS_LUA for what a refund takes.
//
// Given money (`givenLeft`) is what gifts, membership payments and grants by
// hand add, up to the most that an account holds. It has no refill, and no
// refund takes it. `giftLeft` is the part of it that gifts of one time paid:
// that part has no end, and the rest can be used while bought days or a
// membership run. Bought money pays first, then a membership's, then a gift's.
//
// Each write counts the refill up to `now` first, before it changes the pass
// or an amount. `supporterOf` has the same rules for a read.
//
// `giftHeld` is the money of gifts in holds that are open, until
// `giftHeldUntil`: with no time running it keeps the account a Supporter while
// a call holds the last of the gift.
const ALLOWANCE_LUA = `
local now = tonumber(ARGV[1])
local function num(account, field)
  return tonumber(redis.call('HGET', account, field) or '0')
end
local function units(account)
  local stored = redis.call('HGET', account, 'passUnits')
  if stored then return math.max(0, tonumber(stored)) end
  -- An account of a version that did not count them has one payment for its days.
  return redis.call('HEXISTS', account, 'passUntil') == 1 and ${PASS_UNIT} or 0
end
local function startOf(count)
  return math.floor(${ALLOWANCE.startMicroUsd} * count / ${PASS_UNIT})
end
local function room(account)
  return math.min(${ALLOWANCE.capMicroUsd}, startOf(math.min(${PASS_UNIT}, units(account))))
end
local function putIn(account)
  -- An account of a version that did not count it got the start of each payment.
  return tonumber(redis.call('HGET', account, 'boughtIn') or '') or startOf(units(account))
end
local function heldBought(account)
  return num(account, 'boughtHeldUntil') > now and num(account, 'boughtHeld') or 0
end
local function load(account)
  local total = num(account, 'allowance')
  local gift = num(account, 'giftLeft')
  -- An account of a version that kept one amount, and in \`allowanceCap\` what gifts added
  -- above the cap of bought days. With no days ever bought, none of the amount is bought.
  local added = num(account, 'allowanceCap') - ${ALLOWANCE.capMicroUsd}
  -- While its days run, the amount can be the refill, so only what is above their cap is given.
  if num(account, 'passUntil') > now then added = math.min(added, total - ${ALLOWANCE.capMicroUsd}) end
  local old = redis.call('HEXISTS', account, 'passUntil') == 1 and math.max(gift, added) or total
  local given = math.min(total, tonumber(redis.call('HGET', account, 'givenLeft') or old))
  gift = math.min(given, gift)
  local from = tonumber(redis.call('HGET', account, 'allowanceAt') or now)
  local to = math.min(now, num(account, 'passUntil'))
  local refill = math.floor(math.max(0, to - from) * ${ALLOWANCE.refillADayMicroUsd} / ${DAY_MS})
  return math.min(room(account), total - given + refill), given - gift, gift
end
local function keep(account, bought, member, gift)
  local over = math.max(0, member + gift - ${ALLOWANCE.mostMicroUsd})
  local cut = math.min(member, over)
  member = member - cut
  gift = gift - (over - cut)
  redis.call('HSET', account, 'allowance', bought + member + gift, 'allowanceAt', now,
    'givenLeft', member + gift, 'giftLeft', gift)
end
local function runs(account)
  local pass = num(account, 'passUntil') > now
  return pass, pass or num(account, 'giftUntil') > now
end
local function heldGift(account)
  return num(account, 'giftHeldUntil') > now and num(account, 'giftHeld') or 0
end
local function usable(account, bought, member, gift)
  local pass, any = runs(account)
  return (pass and bought or 0) + (any and member or 0) + gift
end
`;

// A monthly gift adds no days: its end is a time after the gift, and the latest
// one counts. A gift of one time gives no time: its amount is money of a gift.
const GIFT_LUA = `${ALLOWANCE_LUA}
local amount = tonumber(redis.call('HGET', KEYS[1], 'giftMicroUsd') or '')
if not amount then return 0 end
local monthly = ARGV[5] == '1'
local bought, member, gift = load(KEYS[2])
if monthly then member = member + amount else gift = gift + amount end
keep(KEYS[2], bought, member, gift)
-- The time of a member runs from the payment, which can land later: then it can be over already.
local stop = math.min(now, tonumber(ARGV[6]) or now) + ${GIFT_SUPPORTER_DAYS * DAY_MS}
-- An account can hold \`member\` with no \`memberUntil\`: its end is then \`giftUntil\`.
-- Copy it before the mark goes, or \`supporterOf\` reads no membership.
if redis.call('HGET', KEYS[2], 'member') == '1' and redis.call('HEXISTS', KEYS[2], 'memberUntil') == 0 then
  redis.call('HSET', KEYS[2], 'memberUntil', redis.call('HGET', KEYS[2], 'giftUntil') or '0')
end
redis.call('HDEL', KEYS[2], 'member')
if monthly then
  if stop > num(KEYS[2], 'giftUntil') then redis.call('HSET', KEYS[2], 'giftUntil', stop) end
  if stop > num(KEYS[2], 'memberUntil') then redis.call('HSET', KEYS[2], 'memberUntil', stop) end
end
return 1
`;

// Moves the end of the pass to what the payment gives after its refunds, and
// never to before now. A pass that is over stays as it ended.
//
// `boughtIn` is what the starts of the payments put into the bought money, and
// a refund takes back what is above the start for each unit that still counts:
// its own part, whichever payment it is for, and not the start of a payment
// that stays. What a call holds cannot go back at once: it is owed up to the
// bought money in open holds (`boughtHeld`), and a hold from before the refund
// or the new days (`boughtStamp`) pays it when it returns. What was used is
// owed by no later refill, by no later hold and by no new payment for days.
// Days that are bought after the last ones ended begin a new count
// (`passEpoch`), so a payment whose days are over gives room for no money.
const PASS_LUA = `${ALLOWANCE_LUA}
local paidMs = tonumber(redis.call('HGET', KEYS[1], 'passMs') or '')
if not paidMs then return 0 end
local refunded = tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0')
local givenMs = paidMs - math.floor(paidMs * refunded + 0.5)
local beforeMs = num(KEYS[1], 'given')
redis.call('HSET', KEYS[1], 'given', givenMs)
local changeMs = givenMs - beforeMs
if changeMs == 0 or redis.call('HEXISTS', KEYS[2], KEYS[1]) == 0 then return 0 end
local unit = ${PASS_UNIT} - math.floor(${PASS_UNIT} * refunded + 0.5)
-- A record of a version that did not count units counted for the part that it gave.
local counted = tonumber(redis.call('HGET', KEYS[1], 'unit') or '')
  or math.floor(${PASS_UNIT} * beforeMs / paidMs + 0.5)
redis.call('HSET', KEYS[1], 'unit', unit)
local bought, member, gift = load(KEYS[2])
local ends = num(KEYS[2], 'passUntil')
local epoch = num(KEYS[2], 'passEpoch')
local count = units(KEYS[2])
local put = putIn(KEYS[2])
local held = heldBought(KEYS[2])
local back = 0
if changeMs > 0 then
  if ends <= now then
    -- What the days before left over belonged to no one, so this start is all of the money.
    epoch = epoch + 1
    count = 0
    bought = 0
  end
  put = math.min(put, startOf(count) + held) + ${ALLOWANCE.startMicroUsd} - bought
  bought = ${ALLOWANCE.startMicroUsd}
  count = count + unit
  redis.call('HSET', KEYS[1], 'epoch', epoch)
  redis.call('HSET', KEYS[2], 'passUntil', math.max(now, ends) + changeMs)
elseif num(KEYS[1], 'epoch') == epoch then
  count = math.max(0, count + unit - counted)
  if ends > now then redis.call('HSET', KEYS[2], 'passUntil', math.max(now, ends + changeMs)) end
  back = math.max(0, math.min(bought, put - startOf(count)))
  put = math.min(put - back, startOf(count) + held)
end
redis.call('HSET', KEYS[2], 'passUnits', count, 'passEpoch', epoch, 'boughtIn', put)
redis.call('HINCRBY', KEYS[2], 'boughtStamp', 1)
keep(KEYS[2], math.min(bought - back, room(KEYS[2])), member, gift)
return changeMs
`;

// A payment of no account keeps its record with an empty user, so that Stripe's
// next try of the same event does not count as a new payment. A Ko-fi reward
// keeps none: it waits for the next account with its address, and a record
// would tell that account that the reward has landed. A grant by hand keeps
// none, so that its key can be used again. `supporterPayments` counts Stripe's
// payments for days, in the step that takes each one once: collect-only, for a
// later view of the wall. The wall counts Ko-fi's, and a grant by hand stands
// for a payment that is counted there.
//
// The kind of a payment is read from its key: `creditPaymentKey` ends in `:`
// and the id, and no Stripe id holds `:kofi-` or `:manual-`.
const grantLua = (applyLua: string): string => `
if redis.call('HEXISTS', KEYS[1], 'user') == 1 then return 0 end
local open = redis.call('EXISTS', KEYS[3]) == 1
local stripe = not string.find(KEYS[1], ':${KOFI_PAYMENT}', 1, true)
  and not string.find(KEYS[1], ':${MANUAL_PAYMENT}', 1, true)
if not open and not stripe then return -1 end
redis.call('HSET', KEYS[1], 'user', open and ARGV[2] or '', ARGV[3], ARGV[4])
-- An early refund put an expiry on this record (REFUND_LUA). The record of a payment that arrived stays.
redis.call('PERSIST', KEYS[1])
if not open then return -1 end
redis.call('HSET', KEYS[2], KEYS[1], 1)
-- A payment that arrives with all of it refunded gives nothing, and is none to count.
if ARGV[3] == 'passMs' and stripe and tonumber(redis.call('HGET', KEYS[1], 'refunded') or '0') < 1 then
  redis.call('HINCRBY', KEYS[2], 'supporterPayments', 1)
end
${applyLua}`;

// Takes from what can be used now first, and then from the rest: a call can
// end after the days that paid for it.
const SPEND_LUA = `${ALLOWANCE_LUA}
-- No \`allowance\`: the account was deleted while the call ran, and a write here would bring its hash back.
if redis.call('HEXISTS', KEYS[1], 'allowance') == 0 then return 0 end
local bought, member, gift = load(KEYS[1])
local pass, any = runs(KEYS[1])
local cost = tonumber(ARGV[2])
local function take(have)
  local taken = math.min(have, cost)
  cost = cost - taken
  return have - taken
end
if pass then bought = take(bought) end
if any then member = take(member) end
gift = take(gift)
member = take(member)
bought = take(bought)
keep(KEYS[1], bought, member, gift)
return usable(KEYS[1], bought, member, gift)
`;

// Gives the parts of the hold that are given money and the money of a gift,
// which the caller hands back with what the call did not use. -1: what can be
// used now holds less.
const HOLD_ALLOWANCE_LUA = `${ALLOWANCE_LUA}
local bought, member, gift = load(KEYS[1])
local pass, any = runs(KEYS[1])
local hold = tonumber(ARGV[2])
local ofBought = math.min(hold, pass and bought or 0)
local ofMember = math.min(hold - ofBought, any and member or 0)
local ofGift = hold - ofBought - ofMember
if ofGift > gift then return -1 end
keep(KEYS[1], bought - ofBought, member - ofMember, gift - ofGift)
if ofGift > 0 then
  redis.call('HSET', KEYS[1], 'giftHeld', heldGift(KEYS[1]) + ofGift, 'giftHeldUntil', now + ${HOLD_MS})
end
if ofBought > 0 then
  redis.call('HSET', KEYS[1], 'boughtHeld', heldBought(KEYS[1]) + ofBought, 'boughtHeldUntil', now + ${HOLD_MS})
end
return { ofMember + ofGift, ofGift, ofBought, num(KEYS[1], 'boughtStamp') }
`;

// Ends a hold, and gives back what its call did not use: to the gift first,
// which paid last, then to the membership, then to the bought money.
const ADD_LUA = `${ALLOWANCE_LUA}
if redis.call('EXISTS', KEYS[2]) == 0 then return 0 end
local bought, member, gift = load(KEYS[1])
local back = tonumber(ARGV[2])
local heldGiven, held = tonumber(ARGV[3]), tonumber(ARGV[4])
local toGift = math.min(back, held)
local toMember = math.min(back - toGift, heldGiven - held)
local put = putIn(KEYS[1])
local returned = back - toGift - toMember
-- What a refund or new days could not take from a hold of before them, they take when it returns.
local owed = 0
if ARGV[6] == '' or tonumber(ARGV[6]) ~= num(KEYS[1], 'boughtStamp') then
  owed = math.max(0, math.min(returned, put - startOf(units(KEYS[1]))))
end
put = put - owed
if ARGV[5] ~= '' then
  local open = math.max(0, heldBought(KEYS[1]) - tonumber(ARGV[5]))
  redis.call('HSET', KEYS[1], 'boughtHeld', open)
  -- The part that the call used is owed no more.
  put = math.min(put, startOf(units(KEYS[1])) + open)
end
bought = math.min(room(KEYS[1]), bought + returned - owed)
redis.call('HSET', KEYS[1], 'boughtIn', put)
keep(KEYS[1], bought, member + toMember, gift + toGift)
if held > 0 then redis.call('HSET', KEYS[1], 'giftHeld', math.max(0, heldGift(KEYS[1]) - held)) end
return usable(KEYS[1], bought, member + toMember, gift + toGift)
`;

// Writes payment keys that are not in KEYS: correct on one Redis node, not on a cluster.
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

/**
 * `no-account`: the account has no profile. A Stripe buyer then gets nothing
 * for the money, a Ko-fi reward keeps waiting, and a grant by hand writes nothing.
 */
export type Grant = 'added' | 'known' | 'no-account';

/** `applyLua` must return more than 0 when it added: 0 reads as `known`. */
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
 * The bought money is at its start again, and the given money stays as it is.
 */
export const grantDays = (
  redis: Redis,
  payment: { readonly id: string; readonly userId: string; readonly days: number },
  now = Date.now()
): Promise<Grant> => grant(redis, PASS_LUA, payment, ['passMs', payment.days * DAY_MS], now);

/**
 * Adds the whole gift to the given money, once for each payment, up to
 * `ALLOWANCE.mostMicroUsd` of it in the account. `monthly`: the payment of a member,
 * which comes again, and makes a Supporter for `GIFT_SUPPORTER_DAYS` from `paidAt`,
 * or from now with none.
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
    readonly paidAt?: number;
  },
  now = Date.now()
): Promise<Grant> => {
  const microUsd = Math.max(0, Math.floor(gift.microUsd));
  const member = [gift.monthly ? '1' : '0', String(gift.paidAt ?? now)];
  return grant(redis, GIFT_LUA, gift, ['giftMicroUsd', microUsd, ...member], now);
};

export interface Supporter {
  /** When the account stops being a Supporter, in ms. Infinity with `noEnd`. */
  readonly until: number;
  /** No time runs: the money of a gift makes the Supporter, until it pays for nothing more. */
  readonly noEnd?: true;
  /** What a call can take now. */
  readonly allowanceMicroUsd: number;
  /** What counts as full: the usual amount, or what the account can use above it. */
  readonly capMicroUsd: number;
  /** The time of a monthly payment still runs, and bought days do not end later. */
  readonly member?: true;
  /** The end of the bought days, while they run. The refill stops there. */
  readonly boughtUntil?: number;
  /** With `boughtUntil`: what the refill can still add before the bought money is full. */
  readonly refillRoomMicroUsd?: number;
  /** When a Ko-fi reward that the app thanks for last landed, in ms. A renewal of a running membership does not move it. */
  readonly kofiAt?: number;
}

const FIELDS = [
  'passUntil',
  'allowance',
  'allowanceAt',
  'giftUntil',
  'memberUntil',
  // An account can hold `member` with no `memberUntil`: its end is then `giftUntil`.
  'member',
  'givenLeft',
  'giftLeft',
  // Of a version that kept one amount: the cap of bought days and what gifts added.
  'allowanceCap',
  'passUnits',
  'giftHeld',
  'giftHeldUntil',
  'kofiAt',
] as const;

/** The account as a Supporter now. Null: it is none, or its time ended. */
export async function supporterOf(
  redis: Redis,
  userId: string,
  now = Date.now()
): Promise<Supporter | null> {
  const values = await redis.hmget(userCreditsKey(userId), ...FIELDS);
  const read = Object.fromEntries(FIELDS.map((field, at) => [field, values[at] ?? null])) as Record<
    (typeof FIELDS)[number],
    string | null
  >;
  const passUntil = Number(read.passUntil);
  const giftUntil = Number(read.giftUntil);
  const timed = Math.max(passUntil, giftUntil);
  const passRuns = passUntil > now;
  const timeRuns = timed > now;
  const total = Number(read.allowance);
  const overCap = Number(read.allowanceCap) - ALLOWANCE.capMicroUsd;
  const added = passRuns ? Math.min(overCap, total - ALLOWANCE.capMicroUsd) : overCap;
  const given = Math.min(
    total,
    Number(
      read.givenLeft ?? (read.passUntil === null ? total : Math.max(Number(read.giftLeft), added))
    )
  );
  const gift = Math.min(given, Number(read.giftLeft));
  const units = Math.max(0, Number(read.passUnits ?? (read.passUntil === null ? 0 : PASS_UNIT)));
  const room = Math.min(
    ALLOWANCE.capMicroUsd,
    Math.floor((ALLOWANCE.startMicroUsd * Math.min(PASS_UNIT, units)) / PASS_UNIT)
  );
  const passed = Math.max(0, Math.min(now, passUntil) - Number(read.allowanceAt ?? now));
  const refill = Math.floor((passed * ALLOWANCE.refillADayMicroUsd) / DAY_MS);
  const bought = Math.min(room, total - given + refill);
  const heldGift = Number(read.giftHeldUntil) > now ? Number(read.giftHeld) : 0;
  const giftPays = gift + heldGift >= MIN_USE_MICRO_USD;
  if (!timeRuns && !giftPays) return null;
  const allowanceMicroUsd = (passRuns ? bought : 0) + (timeRuns ? given - gift : 0) + gift;
  const memberUntil = Number(read.memberUntil ?? (read.member === '1' ? giftUntil : 0));
  const byMember = timeRuns && giftUntil > passUntil && memberUntil > now;
  return {
    until: timeRuns ? timed : Infinity,
    ...(timeRuns ? {} : { noEnd: true }),
    allowanceMicroUsd,
    capMicroUsd: Math.max(ALLOWANCE.capMicroUsd, allowanceMicroUsd),
    ...(byMember ? { member: true } : {}),
    ...(passRuns ? { boughtUntil: passUntil, refillRoomMicroUsd: room - bought } : {}),
    ...(read.kofiAt ? { kofiAt: Number(read.kofiAt) } : {}),
  };
}

/** The parts of a hold that are not bought money. */
export interface AllowanceHold {
  /** Given money in it, the money of gifts included. */
  readonly given: number;
  /** The money of gifts of one time in it. */
  readonly gift: number;
  /** The bought money in it. */
  readonly bought?: number;
  /** Names the payments for days and the refunds that the account had seen. */
  readonly stamp?: number;
}

/**
 * Takes the usual cost of a call before it starts, so that calls at the same
 * time cannot all start on one reading of the allowance. Null: what the
 * account can use now holds less. `addAllowance` ends the hold with what it
 * gives, and each hold must end there, also one whose call used all of it.
 * Nothing gives a hold back by itself: a caller that never ends it loses the
 * unused part.
 */
export async function takeAllowance(
  redis: Redis,
  userId: string,
  microUsd: number,
  now = Date.now()
): Promise<AllowanceHold | null> {
  const args = [now, microUsd];
  const parts: unknown = await redis.eval(HOLD_ALLOWANCE_LUA, 1, userCreditsKey(userId), ...args);
  if (!Array.isArray(parts)) return null;
  const [given, gift, bought, stamp] = parts.map(Number);
  return { given, gift, bought, stamp };
}

/**
 * Takes what a model call cost above its hold, down to zero, and gives what the
 * account can use then. It takes it after the end of the days too, because a
 * call can end later.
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
 * Ends a hold: gives back the `microUsd` of it that the call did not use, each
 * part to the money that it came from, and gives what the account can use
 * then. It keeps no record of the hold, so the caller ends each one once.
 * With no profile it writes nothing and gives 0.
 */
export async function addAllowance(
  redis: Redis,
  userId: string,
  microUsd: number,
  hold: AllowanceHold = { given: 0, gift: 0 },
  now = Date.now()
): Promise<number> {
  const keys = [userCreditsKey(userId), userProfileKey(userId)];
  const args = [
    now,
    Math.floor(microUsd),
    hold.given,
    hold.gift,
    hold.bought ?? '',
    hold.stamp ?? '',
  ];
  return Number(await redis.eval(ADD_LUA, 2, ...keys, ...args));
}

/**
 * Deletes the whole ledger of an account: its credits, its Supporter time and
 * allowance, and the free traces that it used. Takes the account out of its
 * payment records. Call it after the profile is gone: a payment adds to the
 * ledger only while there is one.
 */
export async function forgetLedger(redis: Redis, userId: string): Promise<void> {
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
export async function takeBackDays(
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
