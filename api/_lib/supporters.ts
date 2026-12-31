import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';
import { filterDisplayName } from './contentFilter.js';
import { supportersDonorsKey, supportersPaymentsKey, supportersTotalsKey } from './redisKeys.js';

/**
 * One supporter as served to the page. `name` is null for anyone shown
 * anonymously (opted out, blank, or filter-rejected). `message` only ever
 * accompanies a name: Ko-fi's `is_public` gates the whole shout-out, so an
 * opted-out supporter surfaces neither their name nor their words.
 */
export interface SupporterRecord {
  name: string | null;
  /** ISO timestamp of when they first supported. Absent on legacy entries. */
  joinedAt?: string;
  message?: string;
  /** Credits-roll department, only alongside a name. Derived on read, never stored. */
  department?: number;
}

/** Public shape served by `/api/supporters` and mirrored by the bundled JSON fallback. */
export interface SupportersPayload {
  supporters: SupporterRecord[];
}

/** The subset of Ko-fi's webhook `data` payload we act on. Everything else is discarded. */
export interface KofiPayload {
  verification_token: string;
  message_id: string;
  from_name?: string | null;
  is_public?: boolean;
  email?: string | null;
  is_subscription_payment?: boolean;
  is_first_subscription_payment?: boolean;
  timestamp?: string | null;
  amount?: string | null;
  currency?: string | null;
  message?: string | null;
  /** `Donation`, `Subscription`, `Commission` or `Shop Order`. */
  type?: string | null;
  kofi_transaction_id?: string | null;
}

/** Ko-fi allows long names; the tape texture wraps but can't absorb an essay. */
export const MAX_DISPLAY_NAME_LENGTH = 32;

/** Ko-fi messages stop at 280 characters, so a supporter's words arrive whole. */
export const MAX_MESSAGE_LENGTH = 280;

/**
 * Characters that must never reach a rendered supporter name:
 *   C0/C1 controls (incl. NUL)  - junk that can break the tape texture and the
 *                                 sr-only list, and has no place in a name.
 *   zero-width + BOM            - invisible padding used to smuggle text past
 *                                 eyeballs.
 *   bidi overrides/isolates     - U+202E and friends re-order rendered text, so
 *                                 a name can display as something it isn't.
 *
 * `contentFilter` folds these for *matching* but hands back the original
 * string, so stripping is on us.
 *
 * A code-point scan rather than a regex: a character class covering C0 trips
 * `no-control-regex`, and the rule is right that control characters in a regex
 * are usually a mistake. Same loop shape as `normalizeForBlocklist` in
 * `contentFilter.ts`.
 */
function isUnsafeNameCodePoint(cp: number): boolean {
  return (
    cp <= 0x1f || // C0 controls, incl. NUL
    (cp >= 0x7f && cp <= 0x9f) || // DEL + C1 controls
    (cp >= 0x200b && cp <= 0x200d) || // zero-width space/non-joiner/joiner
    cp === 0xfeff || // BOM / zero-width no-break space
    (cp >= 0x202a && cp <= 0x202e) || // bidi embeddings + overrides
    (cp >= 0x2066 && cp <= 0x2069) // bidi isolates
  );
}

function stripUnsafeNameChars(text: string): string {
  let out = '';
  for (const ch of text) {
    if (!isUnsafeNameCodePoint(ch.codePointAt(0) ?? 0)) out += ch;
  }
  return out;
}

/**
 * KEEP IN LOCKSTEP with `SUPPORTER_DEPARTMENT_COUNT` in
 * `src/features/supporters/constants.ts`. Effectively permanent: changing it
 * moves almost every supporter to a different department.
 */
export const SUPPORTER_DEPARTMENT_COUNT = 8;

/**
 * Keyed by the `supporters:donors` hash field rather than the name so a
 * department survives a rename and is independent of whether two people share
 * a name. Only the index leaves the server, never the field itself.
 */
export function supporterDepartment(donorKey: string): number {
  const digest = createHash('sha256').update(`department:${donorKey}`).digest();
  return digest.readUInt32BE(0) % SUPPORTER_DEPARTMENT_COUNT;
}

/** Attach the department to a named record; anonymous records share one on the client. */
export function withDepartment(donorKey: string, record: SupporterRecord): SupporterRecord {
  return record.name ? { ...record, department: supporterDepartment(donorKey) } : record;
}

/**
 * Cap at `max` UTF-16 units without cutting an emoji in half: a lone surrogate
 * left at the end is invalid text, and `encodeURIComponent` throws on it.
 */
export function sliceWhole(text: string, max: number): string {
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** Bound the sanitize pass so it stays linear in a small constant, not the payload. */
const SANITIZE_INPUT_CAP = MAX_DISPLAY_NAME_LENGTH * 8;
const MESSAGE_SANITIZE_INPUT_CAP = MAX_MESSAGE_LENGTH * 2;

/** Webhook dedupe markers only need to outlive Ko-fi's retry window. */
const MESSAGE_DEDUPE_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Derive a stable, pseudonymous donor id from a Ko-fi email.
 *
 * PRIVACY: the raw email is never stored — only this hash, and only as a Redis
 * field name so repeat donations from one person collapse onto one bin instead
 * of minting a new one every subscription renewal.
 *
 * The salt is load-bearing, not decoration: an unsalted SHA-256 of an email is
 * reversible by brute-forcing a wordlist, so it would *be* an email for privacy
 * purposes. Without TOKEN_SALT configured we refuse to derive an id at all
 * (callers fall back to a random id) rather than write a reversible digest.
 */
export function deriveDonorId(email: string): string | null {
  const salt = process.env.TOKEN_SALT;
  if (!salt) return null;
  return createHash('sha256')
    .update(`${salt}:kofi:${email.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Hash `message_id` into the fixed-length, charset-safe half of its Redis key.
 *
 * Once a token leaks, `message_id` is attacker-shaped: it could carry null
 * bytes, newlines, or be arbitrarily long. Redis keys are binary-safe and have
 * no path semantics, so there's no injection here — but hashing keeps the
 * keyspace tidy and bounded regardless of input.
 *
 * Deliberately a hash rather than a validate-and-reject: this feed has no
 * replay, so rejecting an unexpected id shape would lose that supporter for
 * good. Hashing can't false-negative.
 */
export function messageDedupeId(messageId: string): string {
  return createHash('sha256').update(messageId).digest('hex').slice(0, 32);
}

/**
 * Reduce a Ko-fi `from_name` to something safe to render, or null for "show as
 * anonymous".
 *
 * Null covers every case where we can't confidently show a name: the supporter
 * opted out of a public shout-out, left the field blank, or typed something the
 * content filter rejects. All three land on the same equal-looking bin.
 */
export function normalizeDisplayName(
  rawName: string | null | undefined,
  isPublic: boolean | undefined
): string | null {
  if (isPublic === false) return null;

  // Bound the work first: `from_name` is unbounded attacker input once a token
  // leaks, and everything below runs regexes over it. A generous cap keeps the
  // sanitize pass cheap while still leaving room to recover a real name buried
  // in padding.
  const bounded = (rawName ?? '').trim().slice(0, SANITIZE_INPUT_CAP);

  // Strip before capping to the display length, so invisible padding can't eat
  // the budget and push the actual name off the end.
  const cleaned = sliceWhole(stripUnsafeNameChars(bounded).trim(), MAX_DISPLAY_NAME_LENGTH);
  if (!cleaned) return null;

  // Filter last, on exactly the text we will render. This ordering is
  // load-bearing twice over: it keeps the filter's backtracking regexes on a
  // short string (they go quadratic on long input), and it means we judge what
  // is actually shown rather than characters past the cut.
  if (!filterDisplayName(cleaned).passed) return null;
  return cleaned;
}

/**
 * Reduce a Ko-fi `message` to something safe to render, or null to show none.
 *
 * Same gauntlet as a display name (bound, strip invisibles, cap, content
 * filter) since the two share every threat, just at a longer length. Callers
 * pass this only for named/public supporters — an opted-out supporter's words
 * never reach here.
 */
export function filterMessage(rawMessage: string | null | undefined): string | null {
  const bounded = (rawMessage ?? '').trim().slice(0, MESSAGE_SANITIZE_INPUT_CAP);
  const cleaned = sliceWhole(stripUnsafeNameChars(bounded).trim(), MAX_MESSAGE_LENGTH);
  if (!cleaned) return null;
  if (!filterDisplayName(cleaned).passed) return null;
  return cleaned;
}

/**
 * Parse a Ko-fi `amount` string (e.g. `"3.00"`) into integer minor units, or
 * null if it isn't a non-negative number. Integer cents so the collect-only
 * counter uses HINCRBY (exact) rather than HINCRBYFLOAT (drifts).
 */
export function parseAmountMinorUnits(rawAmount: string | null | undefined): number | null {
  if (typeof rawAmount !== 'string') return null;
  const text = rawAmount.trim();
  // `parseFloat` alone reads `21abc` as 21 and `1e9` as a billion.
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const value = Number.parseFloat(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** Normalize a Ko-fi `currency` to a 3-letter ISO code (uppercased), or null. */
export function normalizeCurrency(rawCurrency: string | null | undefined): string | null {
  if (typeof rawCurrency !== 'string') return null;
  const code = rawCurrency.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/**
 * Ko-fi's ISO `timestamp`, re-serialized to canonical ISO, or now if it's
 * missing or unparseable — a supporter with a slightly-off join time beats a
 * supporter with none (which would drop them out of every recency view).
 */
export function normalizeJoinedAt(rawTimestamp: string | null | undefined): string {
  if (typeof rawTimestamp === 'string') {
    const parsed = Date.parse(rawTimestamp);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Serialize a supporter into the `supporters:donors` hash value.
 *
 * Compact keys (`n`/`t`/`m`) because this is a hot hash read on every page
 * load. A message is written only alongside a name — see `SupporterRecord`.
 */
export function serializeDonorRecord(record: SupporterRecord): string {
  const payload: { n: string; t?: string; m?: string } = { n: record.name ?? '' };
  if (record.joinedAt) payload.t = record.joinedAt;
  if (record.name && record.message) payload.m = record.message;
  return JSON.stringify(payload);
}

/**
 * A repeat payment from someone already on the wall. The stored record wins,
 * so a self-service rename or going anonymous survives another tip, and so
 * does the earlier join date. Only a public payment's message replaces the
 * stored one; a blank never wipes it. An undated legacy record stays undated:
 * dating it now would tag a long-time supporter "just joined".
 */
export function mergeDonorRecord(
  stored: SupporterRecord | null,
  incoming: SupporterRecord
): SupporterRecord {
  if (!stored) return incoming;
  const joinedAt =
    stored.joinedAt && incoming.joinedAt && incoming.joinedAt < stored.joinedAt
      ? incoming.joinedAt
      : stored.joinedAt;
  return { name: stored.name, joinedAt, message: incoming.message ?? stored.message };
}

const RECORD_ATTEMPTS = 3;
const DONOR_CHANGED = -1;

// One script, so that a delivery which fails part way has written nothing: a
// retry that merged the same payment again would bring back a message which the
// supporter has cleared since. Redis keeps the writes of a script that stops on
// an error, so HINCRBY, which refuses a total that is not a number, goes first.
const RECORD_PAYMENT = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
if ARGV[1] ~= '' and ARGV[4] ~= '1'
  and (redis.call('HGET', KEYS[2], ARGV[1]) or '') ~= ARGV[2] then
  return ${DONOR_CHANGED}
end
if tonumber(ARGV[7]) > 0 then redis.call('HINCRBY', KEYS[3], ARGV[6], ARGV[7]) end
if ARGV[8] ~= '' then redis.call('HINCRBY', KEYS[4], ARGV[8], 1) end
if ARGV[1] ~= '' then redis.call('HSET', KEYS[2], ARGV[1], ARGV[3]) end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[5])
return 1`;

interface PaymentRedis extends Redis {
  recordKofiPayment(
    messageKey: string,
    donorsKey: string,
    totalsKey: string,
    countsKey: string,
    field: string,
    expected: string,
    value: string,
    overwrite: '0' | '1',
    ttlSeconds: number,
    currency: string,
    amountMinor: number,
    counted: string
  ): Promise<number>;
}

// Registered lazily and per instance, like `ensureMeshScripts` in meshIndex.ts.
function ensurePaymentScript(redis: Redis): PaymentRedis {
  const client = redis as PaymentRedis;
  if (typeof client.recordKofiPayment !== 'function') {
    client.defineCommand('recordKofiPayment', { numberOfKeys: 4, lua: RECORD_PAYMENT });
  }
  return client;
}

export interface KofiPayment {
  /** The donor's hash field and the record this payment gives. Null writes no donor. */
  readonly donor: { readonly field: string; readonly record: SupporterRecord } | null;
  /** Null when the amount or the currency is unknown. */
  readonly paid: { readonly currency: string; readonly amountMinor: number } | null;
  /** The giver whose count of payments goes up, a renewal too. Absent: the payment names none. */
  readonly counted?: string | null;
}

/**
 * Records a payment once: the donor, merged with what is stored, the amount and
 * the mark that the delivery is handled. False when an earlier delivery of the
 * same payment did so.
 *
 * A self-service edit that lands between the read and the write is merged on the
 * next attempt instead of overwritten. The last attempt writes unconditionally:
 * Ko-fi never replays, so losing the payment is worse than losing a concurrent
 * edit.
 */
export async function recordPayment(
  redis: Redis,
  messageKey: string,
  { donor, paid, counted }: KofiPayment
): Promise<boolean> {
  const donorsKey = supportersDonorsKey();
  const client = ensurePaymentScript(redis);
  for (let attempt = 1; ; attempt++) {
    const raw = donor ? await client.hget(donorsKey, donor.field) : null;
    const value = donor
      ? serializeDonorRecord(
          mergeDonorRecord(raw === null ? null : parseDonorRecord(raw), donor.record)
        )
      : '';
    const outcome = await client.recordKofiPayment(
      messageKey,
      donorsKey,
      supportersTotalsKey(),
      supportersPaymentsKey(),
      donor?.field ?? '',
      raw ?? '',
      value,
      attempt === RECORD_ATTEMPTS ? '1' : '0',
      MESSAGE_DEDUPE_TTL_SECONDS,
      paid?.currency ?? '',
      paid?.amountMinor ?? 0,
      counted ?? ''
    );
    if (outcome !== DONOR_CHANGED) return outcome === 1;
  }
}

/**
 * Parse a `supporters:donors` hash value, tolerating both shapes.
 *
 * The value was historically a bare display name (`''` = anonymous). New writes
 * are JSON `{n,t,m}`. `JSON.parse` on a legacy name either throws (most names)
 * or yields a scalar/array (names like `123` or `null`); both fall through to
 * the legacy branch, so a real name is never mistaken for a record.
 */
export function parseDonorRecord(raw: string): SupporterRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { name: raw || null };
  }
  if (typeof parsed === 'object' && parsed !== null && 'n' in parsed) {
    const rec = parsed as { n?: unknown; t?: unknown; m?: unknown };
    const name = typeof rec.n === 'string' && rec.n ? rec.n : null;
    const record: SupporterRecord = { name };
    if (typeof rec.t === 'string' && rec.t) record.joinedAt = rec.t;
    if (name && typeof rec.m === 'string' && rec.m) record.message = rec.m;
    return record;
  }
  return { name: raw || null };
}

/**
 * Parse Ko-fi's form-encoded webhook body.
 *
 * Ko-fi POSTs `application/x-www-form-urlencoded` with a single `data` field
 * holding the JSON. Returns null on anything unparseable so the caller can
 * reject without throwing.
 */
export function parseKofiPayload(body: unknown): KofiPayload | null {
  const raw = typeof body === 'object' && body !== null && 'data' in body ? body.data : null;
  if (typeof raw !== 'string') return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  const candidate = parsed as Partial<KofiPayload>;
  if (typeof candidate.verification_token !== 'string') return null;
  if (typeof candidate.message_id !== 'string' || !candidate.message_id) return null;

  return candidate as KofiPayload;
}

/**
 * Read the supporter list out of Redis.
 *
 * Order is whatever Redis hands back; the page shuffles on render anyway, so no
 * one is permanently first. Legacy bare-string values coexist with the JSON
 * records until the backfill rewrites them — `parseDonorRecord` handles both.
 */
export async function readSupporters(redis: Redis): Promise<SupportersPayload> {
  const donors = await redis.hgetall(supportersDonorsKey());
  const supporters = Object.entries(donors).map(([key, raw]) =>
    withDepartment(key, parseDonorRecord(raw))
  );
  return { supporters };
}
