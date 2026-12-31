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
  linkSupporterAccount,
  readSupporterLink,
  setSupporterBadgePublic,
  type SupporterLink,
} from '../_lib/supporterLink.js';
import { economy } from '../_lib/credits/economy.js';
import { supporterOf } from '../_lib/credits/ledger.js';

/**
 * The caller's own supporter record: whether they are recognized, and what the
 * wall currently shows about them.
 *
 * `name: null` is the anonymous bin — indistinguishable on the wall from an
 * opted-out Ko-fi supporter, which is the point. `joinedAt` is absent on legacy
 * records that predate the dated writes.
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
 * year. Retrying here is two reads and one script over the stored candidates,
 * and only for users who are not yet linked.
 */
async function resolveLink(redis: Redis, userId: string): Promise<SupporterLink | null> {
  const existing = await readSupporterLink(redis, userId);
  if (existing) return existing;

  const raw = await redis.get(userProfileKey(userId));
  if (!raw) return null;
  let candidates: unknown;
  try {
    candidates = (JSON.parse(raw) as { donorCandidates?: unknown }).donorCandidates;
  } catch {
    return null;
  }
  if (!Array.isArray(candidates)) return null;
  return linkSupporterAccount(
    redis,
    userId,
    candidates.filter((value): value is string => typeof value === 'string')
  );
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
interface Refusal {
  readonly ok: false;
  readonly reason: string | null;
}

function refuse(res: VercelResponse, { reason }: Refusal): void {
  if (reason === null) sendError(res, 403, ErrorCode.UNAUTHORIZED, 'No linked supporter record.');
  else sendError(res, 400, ErrorCode.CONTENT_BLOCKED, reason);
}

interface PatchBody {
  /** Empty or null makes a Ko-fi bin anonymous, and takes a bin that the account made off the wall. */
  name?: unknown;
  message?: unknown;
  badgePublic?: unknown;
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

  const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as PatchBody;
  if (body.name !== undefined && body.name !== null && typeof body.name !== 'string') {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'name must be a string or null.');
    return;
  }
  if (body.message !== undefined && body.message !== null && typeof body.message !== 'string') {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'message must be a string or null.');
    return;
  }
  if (body.badgePublic !== undefined && typeof body.badgePublic !== 'boolean') {
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'badgePublic must be a boolean.');
    return;
  }

  try {
    let link = await resolveLink(redis, session.userId);
    const named = typeof body.name === 'string' && body.name.trim() !== '';
    if (!link) {
      const donorId = named ? accountDonorId(session.userId) : null;
      if (donorId === null || !(await mayJoin(redis, session.userId))) {
        sendError(res, 403, ErrorCode.UNAUTHORIZED, 'No linked supporter record.');
        return;
      }
      const joined = await writeDonorRecord(redis, donorId, body, {
        userId: session.userId,
        join: true,
      });
      if (!joined.ok) {
        // A Ko-fi link of this account came between the read above and the write.
        if (joined.reason === null && (await readSupporterLink(redis, session.userId)) !== null) {
          sendError(res, 409, ErrorCode.VALIDATION_ERROR, 'This account has a bin now. Reload.');
          return;
        }
        refuse(res, joined);
        return;
      }
      res.status(200).json(await buildResponse(redis, { donorId, badgePublic: false }));
      return;
    }

    if (isAccountDonor(link.donorId)) {
      if (body.badgePublic === true) {
        sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'This bin has no badge.');
        return;
      }
      if (body.name !== undefined && !named) {
        await leaveWall(redis, session.userId, link.donorId);
        res.status(200).json(withoutBin(await mayJoin(redis, session.userId)));
        return;
      }
    }

    if (body.badgePublic !== undefined && body.badgePublic !== link.badgePublic) {
      link = await setSupporterBadgePublic(redis, session.userId, link, body.badgePublic);
    }

    if (body.name !== undefined || body.message !== undefined) {
      const own = isAccountDonor(link.donorId) ? { userId: session.userId, join: false } : null;
      const written = await writeDonorRecord(redis, link.donorId, body, own);
      if (!written.ok) {
        refuse(res, written);
        return;
      }
    }

    res.status(200).json(await buildResponse(redis, link));
  } catch (error) {
    logger.error('Supporter self-service edit failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    sendError(res, 500, ErrorCode.SERVER_ERROR, 'Failed to update supporter record.');
  }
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
  donorId: string,
  body: PatchBody,
  /** The account that made this record. Null: a Ko-fi payment made it. */
  own: { readonly userId: string; readonly join: boolean } | null = null
): Promise<{ ok: true } | Refusal> {
  const raw = await redis.hget(supportersDonorsKey(), donorId);
  const current: SupporterRecord = raw ? parseDonorRecord(raw) : { name: null };

  let name = current.name;
  if (body.name !== undefined) {
    const requested = typeof body.name === 'string' ? body.name.trim() : '';
    if (!requested) {
      name = null;
    } else {
      name = normalizeDisplayName(requested, true);
      if (!name) return { ok: false, reason: "That name can't be shown on the wall." };
    }
  }

  let message = current.message;
  if (body.message !== undefined) {
    const requested = typeof body.message === 'string' ? body.message.trim() : '';
    if (!requested) {
      message = undefined;
    } else {
      const filtered = filterMessage(requested);
      if (!filtered) return { ok: false, reason: "That message can't be shown on the wall." };
      message = filtered;
    }
  }

  const record = serializeDonorRecord({
    name,
    joinedAt: current.joinedAt ?? firstDay(raw, donorId),
    message,
  });
  if (own === null) {
    await redis.hset(supportersDonorsKey(), donorId, record);
    return { ok: true };
  }
  const written = await writeAccountWallRecord(redis, own.userId, donorId, record, own.join);
  return written ? { ok: true } : { ok: false, reason: null };
}
