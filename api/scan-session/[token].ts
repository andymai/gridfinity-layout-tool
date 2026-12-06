import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP, getRedis } from '../lib/rateLimit.js';
import { logger } from '../lib/logger.js';
import {
  rateLimited,
  serviceUnavailable,
  ErrorCode,
  methodNotAllowed,
  sendError,
} from '../lib/shared.js';
import { scanSessionKey, scanSessionStepKey } from '../lib/redisKeys.js';
import {
  SCAN_SESSION_TTL_SECONDS,
  isScanPhoneStep,
  isValidScanToken,
  shownScanStep,
  validateScanSvg,
  type ScanSessionRecord,
  type ScanStepRecord,
} from '../lib/scanSession.js';

/**
 * Phone-scan handoff endpoint, keyed by session token.
 *
 *   POST  /api/scan-session/:token  — phone uploads a traced outline SVG
 *                                     (`{ svg }`), or reports where it is
 *                                     (`{ step }`)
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
      if (!isScanPhoneStep(body.step)) {
        return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid scan step.');
      }
      // The step lives as long as its session, and never past it.
      const ttl = await redis.ttl(key);
      if (ttl === -2) {
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session expired.');
      }
      const step: ScanStepRecord = { step: body.step, at: new Date().toISOString() };
      await redis.set(
        scanSessionStepKey(token),
        JSON.stringify(step),
        'EX',
        // -1 is a session with no expiry, which the create handler never writes.
        ttl === -1 ? SCAN_SESSION_TTL_SECONDS : Math.max(1, Math.min(ttl, SCAN_SESSION_TTL_SECONDS))
      );
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'POST') {
      const rateLimit = await checkRateLimit(getClientIP(req), 'scan.upload');
      if (!rateLimit.allowed) {
        return rateLimited(res, rateLimit.retryAfterSeconds, 'Too many uploads. Try again later.');
      }

      // The session must still exist (not expired / already consumed).
      if (!(await redis.exists(key))) {
        return sendError(res, 404, ErrorCode.EXPIRED, 'Scan session expired.');
      }

      const validation = validateScanSvg(body.svg);
      if (!validation.valid) {
        const status = validation.code === ErrorCode.SIZE_LIMIT ? 413 : 400;
        return res.status(status).json({ error: validation.error, code: validation.code });
      }

      const record: ScanSessionRecord = {
        status: 'ready',
        svg: validation.svg,
        createdAt: new Date().toISOString(),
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

      // Two reads, not one MGET: a sharded Redis refuses a command over keys in two slots.
      const [stored, storedStep] = await Promise.all([
        redis.get(key),
        redis.get(scanSessionStepKey(token)),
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
          step: shownScanStep(record.createdAt, storedStep),
        });
      }
      return res.status(200).json({ status: 'pending', step: shownScanStep(null, storedStep) });
    }

    return methodNotAllowed(res, 'GET, POST');
  } catch (error) {
    logger.error('Scan session handoff error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'Scan handoff failed.');
  }
}
