import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { logger } from './logger.js';
import { deriveDonorId } from './supporters.js';
import { deriveAuthorPublicId } from './communityIds.js';
import {
  supportersAuthorsKey,
  supportersDonorsKey,
  supportersLinkKey,
  supportersUserKey,
  userProfileKey,
} from './redisKeys.js';

/**
 * Links a signed-in account to the Ko-fi donor record it paid from, so
 * supporting can be recognized in the app without ever showing an amount or a
 * tier.
 *
 * The match runs on SALTED HASHES of provider-VERIFIED email addresses, never
 * on a raw address and never on one the user typed. That is the whole security
 * model, and it is doing two jobs at once:
 *
 *   - No oracle. A free-text "which email did you use?" field would let anyone
 *     probe `supporters:donors` for arbitrary addresses and enumerate who
 *     supports this project.
 *   - No takeover. A linked supporter can rewrite the name and message on their
 *     own bin (see `api/supporters/me.ts`), so claiming a stranger's donor
 *     record would mean editing their public presence on the wall. Restricting
 *     candidates to addresses the OAuth provider has verified for THIS account
 *     means a successful claim is, by construction, the person who owns that
 *     mailbox.
 *
 * The cost is coverage: someone who paid Ko-fi from an address that is on
 * neither their Google nor their GitHub account cannot be matched automatically
 * and has to ask. That trade is deliberate.
 */

/**
 * Cap on how many verified addresses one sign-in may probe.
 *
 * A GitHub account can carry an unbounded number of verified emails, and each
 * candidate costs an HEXISTS on the sign-in path. Ten covers a realistic
 * multi-address account with room to spare.
 */
export const MAX_DONOR_CANDIDATES = 10;

/** Bound the per-address work before hashing; an email far past this is not one. */
const MAX_EMAIL_LENGTH = 320;

/**
 * A user's supporter link: which donor record they own, and whether their
 * badge is public.
 *
 * `badgePublic` lives here rather than as bare membership in
 * `supporters:authors` because the set is rewritten on every sign-in — without
 * a persisted preference, re-linking would silently re-publish a badge the
 * supporter had turned off.
 */
export interface SupporterLink {
  donorId: string;
  badgePublic: boolean;
}

interface StoredLink {
  d: string;
  /** 0/1 rather than a boolean to keep the record byte-small; absent = public. */
  b?: number;
}

/**
 * Reduce verified addresses to the donor ids they would have been stored under.
 *
 * Returns an empty list without TOKEN_SALT (`deriveDonorId` refuses to produce
 * a reversible digest), which correctly degrades to "nobody is a supporter"
 * rather than to a wrong match.
 */
export function deriveDonorCandidates(emails: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const email of emails) {
    if (typeof email !== 'string') continue;
    const trimmed = email.trim();
    if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) continue;
    const donorId = deriveDonorId(trimmed);
    if (donorId) seen.add(donorId);
    if (seen.size >= MAX_DONOR_CANDIDATES) break;
  }
  return [...seen];
}

const DONOR_ID = /^[0-9a-f]{32}$/;

/**
 * The donor ids that the sign-in stored in a profile. `verified`: only a list
 * with the mark that a provider verified every address. A list with no mark
 * can name the account on the wall, and it pays nothing. Empty for a profile
 * that is none, or whose list is not one of donor ids.
 */
export function storedDonorCandidates(profile: string | null, only?: 'verified'): string[] {
  if (profile === null) return [];
  let stored: unknown;
  try {
    stored = JSON.parse(profile);
  } catch {
    // A profile that is no JSON names no donor.
    return [];
  }
  if (typeof stored !== 'object' || stored === null) return [];
  const { donorCandidates: ids, donorCandidatesVerified: mark } = stored as {
    readonly donorCandidates?: unknown;
    readonly donorCandidatesVerified?: unknown;
  };
  const listed = (id: unknown): id is string => typeof id === 'string' && DONOR_ID.test(id);
  if (!Array.isArray(ids) || !ids.every(listed)) return [];
  if (only === 'verified' && mark !== true) return [];
  return ids.slice(0, MAX_DONOR_CANDIDATES);
}

/**
 * The giver of a Ko-fi payment, for the wall and for the reward, so the two
 * cannot name one giver by two ids. The token proves the sender, not the
 * types: an address that is no text counts as none, as does one that
 * `deriveDonorCandidates` drops.
 */
export function kofiDonorId({ email }: { readonly email?: unknown }): string | null {
  return typeof email === 'string' ? (deriveDonorCandidates([email]).at(0) ?? null) : null;
}

function parseStoredLink(raw: string | null): SupporterLink | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const record = value as StoredLink;
    if (typeof record.d !== 'string' || !record.d) return null;
    return { donorId: record.d, badgePublic: record.b !== 0 };
  } catch {
    return null;
  }
}

function serializeLink(link: SupporterLink): string {
  const payload: StoredLink = { d: link.donorId };
  if (!link.badgePublic) payload.b = 0;
  return JSON.stringify(payload);
}

export async function readSupporterLink(
  redis: Redis,
  userId: string
): Promise<SupporterLink | null> {
  return parseStoredLink(await redis.get(supportersUserKey(userId)));
}

/**
 * Publish or retract a supporter's badge.
 *
 * The `supporters:authors` set is keyed by `authorPublicId`, so a user whose id
 * can't be derived (no TOKEN_SALT) simply gets no badge — the preference is
 * still persisted, and the next successful derivation honours it.
 */
async function applyBadgeVisibility(
  redis: Redis,
  userId: string,
  badgePublic: boolean
): Promise<void> {
  const authorPublicId = deriveAuthorPublicId(userId);
  if (!authorPublicId) return;
  if (badgePublic) {
    await redis.sadd(supportersAuthorsKey(), authorPublicId);
  } else {
    await redis.srem(supportersAuthorsKey(), authorPublicId);
  }
}

// One script, because the deletion of an account runs beside it: the claim, the
// link and the badge are written only while the profile exists, and the
// deletion releases them again after it removed the profile. The first account
// keeps a contested record, and the script goes on to the next candidate. The
// link has the form of `serializeLink` with the badge on. A link that is there
// gets its badge again: the first release of a deletion that failed took it.
const LINK = `
if redis.call('EXISTS', KEYS[1]) == 0 then return false end
local existing = redis.call('GET', KEYS[2])
if existing then
  local ok, link = pcall(cjson.decode, existing)
  if ok and type(link) == 'table' and link.b ~= 0 and ARGV[2] ~= '' then
    redis.call('SADD', KEYS[3], ARGV[2])
  end
  return existing
end
for i = 3, #ARGV do
  local claim = KEYS[i + 2]
  local owner = redis.call('GET', claim)
  if redis.call('HEXISTS', KEYS[4], ARGV[i]) == 1 and (not owner or owner == ARGV[1]) then
    local link = cjson.encode({ d = ARGV[i] })
    redis.call('SET', claim, ARGV[1])
    redis.call('SET', KEYS[2], link)
    if ARGV[2] ~= '' then redis.call('SADD', KEYS[3], ARGV[2]) end
    return link
  end
end
return false`;

/**
 * Match an account against the donor hash and bind the first candidate that
 * hits, returning the resulting link (or the existing one). Null also for an
 * account whose profile is gone.
 *
 * Idempotent, and safe to call on every sign-in: an already-linked user keeps
 * their stored record, so a badge they turned off is never silently
 * re-published, and one that is on is shown again.
 *
 * Losing a contested donor record to another account is not an error — it
 * means that mailbox is verified on two accounts and one of them claimed it
 * first — so the next candidate is tried rather than failing the sign-in.
 */
export async function linkSupporterAccount(
  redis: Redis,
  userId: string,
  candidates: readonly string[]
): Promise<SupporterLink | null> {
  const existing = await readSupporterLink(redis, userId);
  if (existing && !existing.badgePublic) return existing;
  if (!existing && candidates.length === 0) return null;
  const keys = [
    userProfileKey(userId),
    supportersUserKey(userId),
    supportersAuthorsKey(),
    supportersDonorsKey(),
    ...candidates.map(supportersLinkKey),
  ];
  const badge = deriveAuthorPublicId(userId) ?? '';
  const linked = await redis.eval(LINK, keys.length, ...keys, userId, badge, ...candidates);
  return parseStoredLink(typeof linked === 'string' ? linked : null);
}

const ACCOUNT_DONOR = /^acct-[0-9a-f]{27}$/;

/**
 * The wall record of an account that supports in the app, where no Ko-fi
 * address names a donor. The prefix keeps it apart from every address hash,
 * which is 32 hex characters. Null without TOKEN_SALT.
 */
export function accountDonorId(userId: string): string | null {
  const salt = process.env.TOKEN_SALT;
  if (!salt) return null;
  const digest = createHash('sha256').update(`${salt}:wall:${userId}`).digest('hex');
  return `acct-${digest.slice(0, 27)}`;
}

export const isAccountDonor = (donorId: string): boolean => ACCOUNT_DONOR.test(donorId);

// One script, because the deletion of an account runs beside it: the record is
// written only while the profile exists, and the deletion takes the record off
// after it removed the profile. A change also needs the binding, which the
// deletion releases first. A join leaves another link of the account alone: a
// Ko-fi link can come between the read of the request and this write.
const WALL_WRITE = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
if ARGV[4] == '' then
  if redis.call('GET', KEYS[3]) ~= ARGV[1] then return 0 end
else
  local bound = redis.call('GET', KEYS[4])
  if bound and bound ~= ARGV[4] then return 0 end
  redis.call('SET', KEYS[3], ARGV[1])
  redis.call('SET', KEYS[4], ARGV[4])
end
redis.call('HSET', KEYS[2], ARGV[2], ARGV[3])
return 1`;

/**
 * Writes the wall record that an account made for itself, and with `join` binds
 * the account to it. The badge stays off: it names Ko-fi, where this account
 * did not give. Null: the account is gone, a change found no binding, or a
 * join found another link of the account.
 */
export async function writeAccountWallRecord(
  redis: Redis,
  userId: string,
  /** Of the binding for a change: a new TOKEN_SALT gives the account another id. */
  donorId: string,
  record: string,
  join: boolean
): Promise<SupporterLink | null> {
  const link: SupporterLink = { donorId, badgePublic: false };
  const keys = [
    userProfileKey(userId),
    supportersDonorsKey(),
    supportersLinkKey(donorId),
    supportersUserKey(userId),
  ];
  const bind = join ? serializeLink(link) : '';
  const written = await redis.eval(WALL_WRITE, keys.length, ...keys, userId, donorId, record, bind);
  return Number(written) === 1 ? link : null;
}

/**
 * Takes what an account put on the wall off, bound or not. The deletion of an
 * account calls it after the profile is gone, so no write can come behind it.
 */
export async function dropAccountWallRecord(redis: Redis, userId: string): Promise<void> {
  const donorId = accountDonorId(userId);
  if (donorId === null) return;
  await redis.hdel(supportersDonorsKey(), donorId);
  await redis.del(supportersLinkKey(donorId));
  const link = await readSupporterLink(redis, userId);
  if (link && isAccountDonor(link.donorId)) await redis.del(supportersUserKey(userId));
}

// One script: a change from another tab needs the binding, so it cannot write
// the record back between the two removals.
const WALL_LEAVE = `
redis.call('HDEL', KEYS[1], ARGV[1])
return redis.call('DEL', KEYS[2], KEYS[3])`;

/** Takes an account's own record off the wall, and the binding with it. */
export async function leaveWall(redis: Redis, userId: string, donorId: string): Promise<void> {
  const keys = [supportersDonorsKey(), supportersLinkKey(donorId), supportersUserKey(userId)];
  await redis.eval(WALL_LEAVE, keys.length, ...keys, donorId);
}

// One script, because the deletion of an account runs beside it: a request that
// read the link before the deletion would else write the link and the badge
// back, with the claim released, and a second account could take the same
// record. A link to another record by now is left alone too.
const BADGE_WRITE = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
local stored = redis.call('GET', KEYS[2])
local ok, link = pcall(cjson.decode, stored or '')
if not ok or type(link) ~= 'table' or link.d ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[2], ARGV[2])
if ARGV[3] ~= '' then redis.call(ARGV[4], KEYS[3], ARGV[3]) end
return 1`;

/**
 * Publishes or retracts the badge of a supporter, and keeps the choice. Null:
 * the account is gone, or its link no longer names the record of `link`.
 *
 * An account whose author id cannot be derived (no TOKEN_SALT) gets no badge.
 * The choice is kept all the same.
 */
export async function setSupporterBadgePublic(
  redis: Redis,
  userId: string,
  link: SupporterLink,
  badgePublic: boolean
): Promise<SupporterLink | null> {
  const next: SupporterLink = { ...link, badgePublic };
  const keys = [userProfileKey(userId), supportersUserKey(userId), supportersAuthorsKey()];
  const written = await redis.eval(
    BADGE_WRITE,
    keys.length,
    ...keys,
    link.donorId,
    serializeLink(next),
    deriveAuthorPublicId(userId) ?? '',
    badgePublic ? 'SADD' : 'SREM'
  );
  return Number(written) === 1 ? next : null;
}

// A change that was on its way through the deletion of its account writes
// nothing: the claim is still there for a moment after the profile, so the
// script needs both.
const KOFI_RECORD_WRITE = `
if redis.call('EXISTS', KEYS[3]) == 0 then return 0 end
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
return 1`;

/**
 * Writes the record of a Ko-fi payment for the account that is linked to it.
 * False: the account is gone or does not hold the record, and nothing was written.
 */
export async function writeKofiWallRecord(
  redis: Redis,
  userId: string,
  donorId: string,
  record: string
): Promise<boolean> {
  const keys = [supportersDonorsKey(), supportersLinkKey(donorId), userProfileKey(userId)];
  const written = await redis.eval(
    KOFI_RECORD_WRITE,
    keys.length,
    ...keys,
    userId,
    donorId,
    record
  );
  return Number(written) === 1;
}

/**
 * Which of these community authors are badged supporters.
 *
 * One SMISMEMBER for a whole gallery page. The ids passed in are
 * `authorPublicId`s, which already appear on every public card, so this reads
 * nothing the caller did not already have.
 *
 * Fails SOFT, and that asymmetry is deliberate: this decorates the gallery and
 * the design detail, which are core browsing surfaces, so a Redis hiccup here
 * must cost a badge rather than the page. Degrading to "nobody is badged" is
 * also the safe direction — the failure mode is a missing badge, never a
 * wrongly granted one.
 */
export async function resolveSupporterAuthors(
  redis: Redis,
  authorPublicIds: readonly string[]
): Promise<Set<string>> {
  const unique = [...new Set(authorPublicIds.filter(Boolean))];
  if (unique.length === 0) return new Set();
  let flags: (number | null)[];
  try {
    flags = await redis.smismember(supportersAuthorsKey(), ...unique);
  } catch (error) {
    logger.warn('Supporter badge lookup failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return new Set();
  }
  const badged = new Set<string>();
  for (const [index, flag] of flags.entries()) {
    if (flag === 1) badged.add(unique[index]);
  }
  return badged;
}

/**
 * Release a user's supporter link on account deletion.
 *
 * The donor record itself survives — it is the wall, and it carries no user
 * identifier — but the binding and the badge must go, or a deleted account
 * would keep a public badge and permanently lock a donor record that its owner
 * could otherwise re-claim by signing in again.
 *
 * While the profile is there, only the badge and what the account made go. A
 * Ko-fi link stays, with the badge choice in it, until the call after the profile.
 */
export async function unlinkSupporterAccount(redis: Redis, userId: string): Promise<void> {
  const link = await readSupporterLink(redis, userId);
  await applyBadgeVisibility(redis, userId, false);
  // A record that the account made is the account's own text, so it goes with
  // the binding, in one step: a change that is on its way then finds no binding.
  if (link && isAccountDonor(link.donorId)) {
    await leaveWall(redis, userId, link.donorId);
    return;
  }
  // A deletion that fails in a later step leaves an account that signs in again.
  // A link made anew then would publish a badge that the supporter had turned off.
  if ((await redis.exists(userProfileKey(userId))) === 1) return;
  await redis.del(supportersUserKey(userId));
  if (link) {
    // Only clear the claim if it is still ours.
    const owner = await redis.get(supportersLinkKey(link.donorId));
    if (owner === userId) await redis.del(supportersLinkKey(link.donorId));
  }
}
