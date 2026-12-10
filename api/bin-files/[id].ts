import type { VercelRequest, VercelResponse } from '@vercel/node';
import { designForFiles, makeBinFile } from '../_lib/binFiles/index.js';
import {
  BIN_FILES_DEFAULT_DAILY_CAP,
  binFilesFolder,
  isBinFilesLinkId,
  parseBinFilesLinkRecord,
} from '../_lib/binFilesLink.js';
import { firstBlobUrlUnder, putContentAddressed } from '../_lib/blobStore.js';
import { capFromEnv, countToday } from '../_lib/dailyCount.js';
import { logger } from '../_lib/logger.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import { binFilesLinkKey, binFilesMadeKey } from '../_lib/redisKeys.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from '../_lib/shared.js';

/**
 * GET /api/bin-files/:id — the print file of the design behind a link from
 * `createBinFilesLink`, as a 302 to its Blob URL. The first GET makes the
 * file; later ones, from any link to the same design and format, find it.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, 'GET');
  if (process.env.BIN_FILES_ENABLED !== 'true') {
    return serviceUnavailable(res, 'Print files are not available.');
  }

  const raw = req.query.id;
  const id = Array.isArray(raw) ? raw[0] : raw;
  const gone = (): VercelResponse =>
    sendError(res, 410, ErrorCode.EXPIRED, 'This print file link is unknown or has expired.');
  if (!isBinFilesLinkId(id)) return gone();

  const redis = getRedis();
  if (!redis) return serviceUnavailable(res, 'Print files are not available.');

  try {
    const stored = await redis.get(binFilesLinkKey(id));
    const record = stored === null ? null : parseBinFilesLinkRecord(stored);
    if (record === null) return gone();

    const design = designForFiles(record.design);
    if (!design.ok) {
      return sendError(res, 422, ErrorCode.VALIDATION_ERROR, design.error.reason);
    }

    const folder = binFilesFolder(record);
    const existing = await firstBlobUrlUnder(folder);
    if (existing !== null) return res.redirect(302, existing);

    const limit = await checkRateLimit(getClientIP(req), 'binFiles.make');
    if (!limit.allowed) {
      return rateLimited(res, limit.retryAfterSeconds, 'Too many print files. Try again later.');
    }
    const made = await countToday(binFilesMadeKey, 'Bin files');
    if (made > capFromEnv(process.env.BIN_FILES_DAILY_CAP, BIN_FILES_DEFAULT_DAILY_CAP)) {
      return rateLimited(res, undefined, 'Print files have reached their daily limit.');
    }

    const started = Date.now();
    const file = await makeBinFile(design.value, record.format);
    const url = await putContentAddressed(`${folder}${file.fileName}`, file.data, file.contentType);
    logger.info('Bin file made', {
      format: record.format,
      bytes: file.data.byteLength,
      ms: Date.now() - started,
    });
    return res.redirect(302, url);
  } catch (error) {
    logger.error('Bin file failed', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'The print file could not be made.');
  }
}
