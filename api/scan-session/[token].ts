import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { logger } from '../_lib/logger.js';
import {
  rateLimited,
  serviceUnavailable,
  ErrorCode,
  methodNotAllowed,
  sendError,
} from '../_lib/shared.js';
import { scanSessionKey, scanSessionStepKey } from '../_lib/redisKeys.js';
import { appendAssistantScanPhoto } from '../_lib/assistantScan.js';
import { relaySigned } from '../_lib/traceToken.js';
import {
  ASSISTANT_SCAN_PHOTOS,
  SCAN_SESSION_TTL_SECONDS,
  isAssistantScan,
  isScanPhoneStep,
  isScanSeq,
  scanStepMember,
  isValidScanToken,
  shownScanStep,
  validateScanSvg,
  type ScanSessionRecord,
} from '../_lib/scanSession.js';

/**
 * Phone-scan handoff endpoint, keyed by session token.
 *
 *   POST  /api/scan-session/:token  — phone uploads a traced outline SVG
 *                                     (`{ svg, seq }`), which a scan for an
 *                                     assistant adds to its photos, or reports
 *                                     where it is (`{ step, seq }`)
 *   GET   /api/scan-session/:token  — desktop polls; a `ready` result is
 *                                     delivered idempotently until the TTL expires,
 *                                     with the phone's step beside it
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  const raw = req.query.token;
  const token = Array.isArray(raw) ? raw[0] : raw;
  if (!isValidScanToken(token)) {
    return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid scan token.');
  }

  const redis = getRedis();
  if (!redis) {
    return serviceUnavailable(res, 'Scan handoff is unavailable.');
  }

  const key = scanSessionKey(token);

  try {
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (req.method === 'POST' && body.svg === undefined && body.step !== undefined) {
      const rateLimit = await checkRateLimit(getClientIP(req), 'scan.step');
      if (!rateLimit.allowed) {
        return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many requests.');
      }
      if (!isScanPhoneStep(body.step) || !isScanSeq(body.seq)) {
        return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid scan step.');
      }
      // The reports live as long as their session, and never past it.
      const ttl = await redis.ttl(key);
      if (ttl === -2) {
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session expired.');
      }
      const stepKey = scanSessionStepKey(token);
      await redis
        .multi()
        .zadd(stepKey, body.seq, scanStepMember(body.step, body.seq))
        // The poll reads the newest report only, so the set stays a few members long.
        .zremrangebyrank(stepKey, 0, -4)
        .expire(
          stepKey,
          // -1 is a session with no expiry, which the create handler never writes.
          ttl === -1
            ? SCAN_SESSION_TTL_SECONDS
            : Math.max(1, Math.min(ttl, SCAN_SESSION_TTL_SECONDS))
        )
        .exec();
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST') {
      if (!relayed(req, token, body.svg)) {
        const rateLimit = await checkRateLimit(getClientIP(req), 'scan.upload');
        if (!rateLimit.allowed) {
          return rateLimited(
            res,
            rateLimit.retryAfterSeconds,
            'Too many uploads. Try again later.'
          );
        }
      }

      // The session must still exist (not expired / already consumed).
      const current = await redis.get(key);
      if (current === null) {
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session expired.');
      }

      const validation = validateScanSvg(body.svg);
      if (!validation.valid) {
        const status = validation.code === ErrorCode.SIZE_LIMIT ? 413 : 400;
        return res.status(status).json({ error: validation.error, code: validation.code });
      }

      if (isAssistantScan(current)) {
        const appended = await appendAssistantScanPhoto(redis, token, {
          svg: validation.svg,
          ...(isScanSeq(body.seq) ? { seq: body.seq } : {}),
        });
        if (appended === 'expired') {
          return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session expired.');
        }
        if (appended === 'full') {
          return sendError(
            res,
            409,
            ErrorCode.SIZE_LIMIT,
            `This scan holds ${ASSISTANT_SCAN_PHOTOS} photos, the most that it takes.`
          );
        }
        return res.status(200).json({ ok: true, photo: appended.photo });
      }

      const record: ScanSessionRecord = {
        status: 'ready',
        svg: validation.svg,
        createdAt: new Date().toISOString(),
        ...(isScanSeq(body.seq) ? { seq: body.seq } : {}),
      };
      // KEEPTTL: keep the original expiry so an upload (or retry) near expiry
      // can't extend the session past its advertised lifetime.
      await redis.set(key, JSON.stringify(record), 'KEEPTTL');
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'GET') {
      const rateLimit = await checkRateLimit(getClientIP(req), 'scan.poll');
      if (!rateLimit.allowed) {
        return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many requests.');
      }

      // Two reads, not one multi-key command: a sharded Redis refuses a command over keys in two slots.
      const [stored, [newestReport]] = await Promise.all([
        redis.get(key),
        redis.zrevrange(scanSessionStepKey(token), 0, 0),
      ]);
      if (!stored) {
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session not found or expired.');
      }

      let record: ScanSessionRecord;
      try {
        record = JSON.parse(stored) as ScanSessionRecord;
      } catch {
        // Corrupt record — treat as gone rather than 500.
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session not found or expired.');
      }
      if (record.status === 'ready' && record.svg) {
        // Idempotent delivery: the outline stays available until the session's
        // TTL expires. Consuming it here would lose the scan if the desktop hit
        // a transient error ingesting it, with no way to retry.
        return res.status(200).json({
          status: 'ready',
          svg: record.svg,
          createdAt: record.createdAt,
          step: shownScanStep(record, newestReport),
        });
      }
      return res.status(200).json({ status: 'pending', step: shownScanStep(record, newestReport) });
    }

    return methodNotAllowed(res, 'GET, POST');
  } catch (error) {
    logger.error('Scan session handoff error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Scan handoff failed.');
  }
}

/**
 * Whether the trace service sent these outlines, for an assistant's direct
 * upload. Its photos all come from a few addresses, so the limit of one
 * address would hold every assistant to it; each of its photos spent a trace
 * token, which has a daily cap.
 */
function relayed(req: VercelRequest, scan: string, svg: unknown): boolean {
  const secret = process.env.TRACE_TOKEN_SECRET;
  const header = req.headers['x-trace-relay'];
  return (
    !!secret &&
    typeof svg === 'string' &&
    typeof header === 'string' &&
    relaySigned(secret, scan, svg, header, Math.floor(Date.now() / 1000))
  );
}
