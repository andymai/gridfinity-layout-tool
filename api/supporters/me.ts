import type { Redis } from 'ioredis';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from '../_lib/method.js';
import { logger } from '../_lib/logger.js';
import { rateLimited, serviceUnavailable, ErrorCode, sendError } from '../_lib/shared.js';
import { checkRateLimit, getRedis } from '../_lib/rateLimit.js';
import { checkCsrfDefense, readSession, requireSession } from '../_lib/session.js';
import { readSessionCookie } from '../_lib/cookies.js';
import { supportersDonorsKey, userProfileKey } from '../_lib/redisKeys.js';
import {
  filterMessage,
  normalizeDisplayName,
  parseDonorRecord,
  serializeDonorRecord,
  withDepartment,
  type SupporterRecord,
} from '../_lib/supporters.js';
import {
  accountDonorId,
  isAccountDonor,
  leaveWall,
  writeAccountWallRecord,
  writeKofiWallRecord,
  linkSupporterAccount,
  readSupporterLink,
  setSupporterBadgePublic,
  storedDonorCandidates,
  type SupporterLink,
} from '../_lib/supporterLink.js';
import { economy } from '../_lib/credits/economy.js';
import { supporterOf } from '../_lib/credits/ledger.js';

/**
 * The caller's own supporter record: whether they are recognized, and what the
 * wall currently shows about them.
 *
 * `name: null` is the anonymous bin — indistinguishable on the wall from an
 * opted-out Ko-fi supporter, which is the point. `joinedAt` is absent on a
 * record with no date.
 */
interface SupporterMeResponse {
  supporter: boolean;
  badgePublic: boolean;
  name: string | null;
  message: string | null;
  joinedAt?: string;
  department?: number;
  /** No bin yet, and the account may make one by sending a name. */
  canJoin?: true;
  /** The account made this bin, so an empty name takes it off the wall. */
  removable?: true;
}

const NOT_A_SUPPORTER: SupporterMeResponse = {
  supporter: false,
  badgePublic: false,
  name: null,
  message: null,
};

/**
 * GET/PATCH /api/supporters/me
 *
 * The signed-in half of the supporters page: read your own status, and rewrite
 * the name, message, and anonymity of your own bin.
 *
 * GET answers 200 for anonymous callers rather than 401, matching
 * `/api/auth/me` — this is fetched on page load, and the browser logs every 4xx
 * as a console error, which trips the post-promote smoke check. PATCH is a
 * deliberate action, so it 401s normally.
 *
 * Never edge-cached: the response is per-account, unlike the public list at
 * `/api/supporters`, which is exactly why this lives at its own path.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['GET', 'PATCH'])) return;
  if (req.method === 'PATCH') {
    await handlePatch(req, res);
    return;
  }
  await handleGet(req, res);
}

async function handleGet(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!checkCsrfDefense(req, res)) return;

  const token = readSessionCookie(req);
  if (!token) {
    res.status(200).json(NOT_A_SUPPORTER);
    return;
  }

  const redis = getRedis();
  if (!redis) {
    if (process.env.VERCEL_ENV === 'production') {
      logger.error('Supporter status failed: Redis unavailable');
      serviceUnavailable(res);
      return;
    }
    res.status(200).json(NOT_A_SUPPORTER);
    return;
  }

  const session = await readSession(redis, token);
  if (!session) {
    res.status(200).json(NOT_A_SUPPORTER);
    return;
  }

  const rate = await checkRateLimit(session.userId, 'supporters.me');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds);
    return;
  }

  try {
    const link = await resolveLink(redis, session.userId);
    if (!link) {
      const canJoin = await mayJoin(redis, session.userId).catch((error: unknown) => {
        logger.warn('Supporter time read failed', { error: String(error) });
        return false;
      });
      res.status(200).json(withoutBin(canJoin));
      return;
    }
    res.status(200).json(await buildResponse(redis, link));
  } catch (error) {
    logger.error('Supporter status read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to read supporter status.');
  }
}

/**
 * The user's link, retrying the match from their stored candidates if they
 * have none yet.
 *
 * Sign-in already attempts this, but the most common ordering is the other way
 * round — sign in first, support later — and a session in use lasts up to a
 * year. Retrying here costs two more reads and one script over the stored
 * candidates, and only for users who are not yet linked.
 */
async function resolveLink(redis: Redis, userId: string): Promise<SupporterLink | null> {
  const existing = await readSupporterLink(redis, userId);
  if (existing) return existing;

  // Also a list with no verified mark: the wall takes it, as the sign-in does.
  const candidates = storedDonorCandidates(await redis.get(userProfileKey(userId)));
  return candidates.length === 0 ? null : linkSupporterAccount(redis, userId, candidates);
}

/** Whether an account with no Ko-fi record may put a name on the wall: a Supporter may. */
async function mayJoin(redis: Redis, userId: string): Promise<boolean> {
  return economy() === 'v2' && (await supporterOf(redis, userId)) !== null;
}

const withoutBin = (canJoin: boolean): SupporterMeResponse =>
  canJoin ? { ...NOT_A_SUPPORTER, canJoin: true } : NOT_A_SUPPORTER;

async function buildResponse(redis: Redis, link: SupporterLink): Promise<SupporterMeResponse> {
  const raw = await redis.hget(supportersDonorsKey(), link.donorId);
  const record: SupporterRecord = withDepartment(
    link.donorId,
    raw ? parseDonorRecord(raw) : { name: null }
  );
  return {
    supporter: true,
    badgePublic: link.badgePublic,
    name: record.name,
    message: record.message ?? null,
    ...(record.joinedAt ? { joinedAt: record.joinedAt } : {}),
    ...(record.department !== undefined ? { department: record.department } : {}),
    ...(isAccountDonor(link.donorId) ? { removable: true } : {}),
  };
}

/** A Ko-fi record takes its day from the payment. A record that an account makes begins now. */
const firstDay = (raw: string | null, donorId: string): string | undefined =>
  raw === null && isAccountDonor(donorId) ? new Date().toISOString() : undefined;

/** `reason` null: the account or its binding went away, so there is no record to write. */
type Written = { readonly ok: true } | { readonly ok: false; readonly reason: string | null };

function refuse(res: VercelResponse, reason: string | null): void {
  if (reason === null) sendError(res, 403, ErrorCode.UNAUTHORIZED, 'No linked supporter record.');
  else sendError(res, 400, ErrorCode.CONTENT_BLOCKED, reason);
}

/** An absent field stays as it is. */
interface Patch {
  /** Empty or null makes a Ko-fi bin anonymous, and takes a bin that the account made off the wall. */
  readonly name?: string | null;
  readonly message?: string | null;
  readonly badgePublic?: boolean;
}

const isTextField = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || typeof value === 'string';

/** Text: what is wrong with the body. */
function readPatch(body: unknown): Patch | string {
  const { name, message, badgePublic } = (
    typeof body === 'object' && body !== null ? body : {}
  ) as Partial<Record<keyof Patch, unknown>>;
  if (!isTextField(name)) return 'name must be a string or null.';
  if (!isTextField(message)) return 'message must be a string or null.';
  if (badgePublic !== undefined && typeof badgePublic !== 'boolean') {
    return 'badgePublic must be a boolean.';
  }
  return { name, message, badgePublic };
}

async function handlePatch(req: VercelRequest, res: VercelResponse): Promise<void> {
  const session = await requireSession(req, res);
  if (!session) return;

  const rate = await checkRateLimit(session.userId, 'supporters.edit');
  if (!rate.allowed) {
    rateLimited(res, rate.retryAfterSeconds, 'Too many changes. Try again later.');
    return;
  }

  const redis = getRedis();
  if (!redis) {
    serviceUnavailable(res, 'Supporter store unavailable.');
    return;
  }

  const patch = readPatch(req.body);
  if (typeof patch === 'string') {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, patch);
    return;
  }

  try {
    const link = await resolveLink(redis, session.userId);
    if (link) await changeBin(redis, res, session.userId, link, patch);
    else await joinWall(redis, res, session.userId, patch);
  } catch (error) {
    logger.error('Supporter self-service edit failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to update supporter record.');
  }
}

async function joinWall(
  redis: Redis,
  res: VercelResponse,
  userId: string,
  patch: Patch
): Promise<void> {
  const donorId = patch.name?.trim() ? accountDonorId(userId) : null;
  if (donorId === null || !(await mayJoin(redis, userId))) {
    refuse(res, null);
    return;
  }
  const joined = await writeDonorRecord(redis, userId, donorId, patch, true);
  if (joined.ok) {
    res.status(200).json(await buildResponse(redis, { donorId, badgePublic: false }));
    return;
  }
  // A Ko-fi link of this account came between the read of the link and the write.
  if (joined.reason === null && (await readSupporterLink(redis, userId)) !== null) {
    sendError(res, 409, ErrorCode.VALIDATION_ERROR, 'This account has a bin now. Reload.');
    return;
  }
  refuse(res, joined.reason);
}

async function changeBin(
  redis: Redis,
  res: VercelResponse,
  userId: string,
  link: SupporterLink,
  patch: Patch
): Promise<void> {
  const ownBin = isAccountDonor(link.donorId);
  if (ownBin && patch.badgePublic === true) {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'This bin has no badge.');
    return;
  }
  if (ownBin && patch.name !== undefined && !patch.name?.trim()) {
    await leaveWall(redis, userId, link.donorId);
    res.status(200).json(withoutBin(await mayJoin(redis, userId)));
    return;
  }

  const { badgePublic } = patch;
  // A request for the badge is written also when the link has it on: the first
  // release of a deletion that failed took it out of the public set.
  const settled = badgePublic === undefined || (!badgePublic && !link.badgePublic);
  const changed = settled ? link : await setSupporterBadgePublic(redis, userId, link, badgePublic);
  if (!changed) {
    refuse(res, null);
    return;
  }

  if (patch.name !== undefined || patch.message !== undefined) {
    const written = await writeDonorRecord(
      redis,
      userId,
      link.donorId,
      patch,
      ownBin ? false : null
    );
    if (!written.ok) {
      refuse(res, written.reason);
      return;
    }
  }

  res.status(200).json(await buildResponse(redis, changed));
}

/**
 * Apply a name/message edit to the donor record.
 *
 * Runs the SAME gauntlet the Ko-fi webhook does — `normalizeDisplayName` and
 * `filterMessage` — because this is a second door onto the same public text,
 * and a validator that only lives on the client is not a validator. The one
 * difference is the empty case: the webhook treats "filtered to nothing" and
 * "left blank" alike, but here they are distinguishable intents, so a
 * non-empty string that the filter rejects is reported back rather than
 * silently turning the supporter anonymous.
 *
 * Clearing the name clears the message with it. That invariant lives in
 * `serializeDonorRecord` (a message only ever rides with a name), so it holds
 * whether or not the caller thought to send both.
 */
async function writeDonorRecord(
  redis: Redis,
  userId: string,
  donorId: string,
  patch: Patch,
  /** Null: a Ko-fi payment made this record. Else the account made it, and `true` binds the account to it. */
  join: boolean | null
): Promise<Written> {
  const raw = await redis.hget(supportersDonorsKey(), donorId);
  const current: SupporterRecord = raw ? parseDonorRecord(raw) : { name: null };

  let { name, message } = current;
  if (patch.name !== undefined) {
    const requested = patch.name?.trim();
    name = requested ? normalizeDisplayName(requested, true) : null;
    if (requested && !name) {
      return { ok: false, reason: "That name can't be shown on the wall." };
    }
  }
  if (patch.message !== undefined) {
    const requested = patch.message?.trim();
    message = requested ? (filterMessage(requested) ?? undefined) : undefined;
    if (requested && !message) {
      return { ok: false, reason: "That message can't be shown on the wall." };
    }
  }

  const record = serializeDonorRecord({
    name,
    joinedAt: current.joinedAt ?? firstDay(raw, donorId),
    message,
  });
  const written =
    join === null
      ? await writeKofiWallRecord(redis, userId, donorId, record)
      : await writeAccountWallRecord(redis, userId, donorId, record, join);
  return written ? { ok: true } : { ok: false, reason: null };
}
