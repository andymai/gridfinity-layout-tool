import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Redis } from 'ioredis';
import {
  BIN_FILES_APP_VERSION,
  TooManyColorsError,
  designForFiles,
  layoutExportForFiles,
  layoutForFiles,
  makeBaseplateFile,
  makeBinFile,
  makeLayoutFile,
} from '../_lib/binFiles/index.js';
import type { BinFile } from '../_lib/binFiles/index.js';
import {
  BIN_FILES_DEFAULT_DAILY_CAP,
  BIN_FILES_LINK_TTL_SECONDS,
  binFilesFolder,
  isBinFilesLinkId,
  parseBinFilesLinkRecord,
} from '../_lib/binFilesLink.js';
import type { BinFilesLinkRecord } from '../_lib/binFilesLink.js';
import { firstBlobUrlUnder, putContentAddressed } from '../_lib/blobStore.js';
import { capFromEnv, countToday } from '../_lib/dailyCount.js';
import { logger } from '../_lib/logger.js';
import { checkRateLimit, getClientIP, getRedis } from '../_lib/rateLimit.js';
import {
  binFilesLinkKey,
  binFilesMadeKey,
  binFilesMakingKey,
  binFilesTooManyColorsKey,
} from '../_lib/redisKeys.js';
import {
  ErrorCode,
  methodNotAllowed,
  rateLimited,
  sendError,
  serviceUnavailable,
} from '../_lib/shared.js';

/** Outlives the function's 300-second limit, so a crashed maker's claim still lapses. */
const BIN_FILES_CLAIM_SECONDS = 310;
const BIN_FILES_CLAIM_WAIT_MS = 240_000;
const BIN_FILES_CLAIM_POLL_MS = 1_000;

/** Compare-and-delete, so a maker that outran its claim cannot drop a newer one. */
async function releaseClaim(redis: Redis, key: string, token: string): Promise<void> {
  await redis
    .eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      key,
      token
    )
    .catch(() => {
      // The claim lapses with its TTL.
    });
}

/** The file's maker, or why the app would refuse the file behind the link. */
function makerOf(
  record: BinFilesLinkRecord
): { readonly make: () => Promise<BinFile>; readonly files: number } | { readonly reason: string } {
  if (record.kind === 'layout') {
    const source = layoutExportForFiles(record.design);
    if (!source.ok) return { reason: source.error.reason };
    // The daily cap counts files: each bin file of the ZIP, and its baseplate.
    return {
      make: () => makeLayoutFile(source.value, record.format),
      files: source.value.binFiles + 1,
    };
  }
  if (record.kind === 'baseplate') {
    const layout = layoutForFiles(record.design);
    return layout.ok
      ? { make: () => makeBaseplateFile(layout.value, record.format), files: 1 }
      : { reason: layout.error.reason };
  }
  const design = designForFiles(record.design);
  return design.ok
    ? { make: () => makeBinFile(design.value, record.format), files: 1 }
    : { reason: design.error.reason };
}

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

    const maker = makerOf(record);
    if ('reason' in maker) {
      return sendError(res, 422, ErrorCode.VALIDATION_ERROR, maker.reason);
    }

    const folder = binFilesFolder(record, BIN_FILES_APP_VERSION);
    const existing = await firstBlobUrlUnder(folder);
    if (existing !== null) return res.redirect(302, existing);

    // One request makes a folder's file; the others wait for its blob, so
    // simultaneous GETs neither repeat the work nor charge the limits twice.
    const claimKey = binFilesMakingKey(folder);
    const tooManyColorsKey = binFilesTooManyColorsKey(folder);
    const tooManyColors = (): VercelResponse =>
      sendError(
        res,
        422,
        ErrorCode.VALIDATION_ERROR,
        'A 3MF file holds up to 16 colors. Use fewer colors, or ask for STL.'
      );
    const token = randomUUID();
    const deadline = Date.now() + BIN_FILES_CLAIM_WAIT_MS;
    for (;;) {
      const claimed = await redis.set(claimKey, token, 'EX', BIN_FILES_CLAIM_SECONDS, 'NX');
      const made = await firstBlobUrlUnder(folder);
      if (made !== null) {
        if (claimed !== null) await releaseClaim(redis, claimKey, token);
        return res.redirect(302, made);
      }
      if (claimed !== null) break;
      if (Date.now() >= deadline) {
        return serviceUnavailable(res, 'The print file is still being made. Try again shortly.');
      }
      await new Promise((resolve) => setTimeout(resolve, BIN_FILES_CLAIM_POLL_MS));
    }

    try {
      if ((await redis.get(tooManyColorsKey)) !== null) return tooManyColors();
      const limit = await checkRateLimit(
        getClientIP(req),
        record.kind === 'layout' ? 'binFiles.makeLayout' : 'binFiles.make'
      );
      if (!limit.allowed) {
        return rateLimited(res, limit.retryAfterSeconds, 'Too many print files. Try again later.');
      }
      const made = await countToday(binFilesMadeKey, 'Bin files', maker.files);
      if (made > capFromEnv(process.env.BIN_FILES_DAILY_CAP, BIN_FILES_DEFAULT_DAILY_CAP)) {
        return rateLimited(res, undefined, 'Print files have reached their daily limit.');
      }

      const started = Date.now();
      const file = await maker.make();
      if (file.trap !== undefined) {
        logger.warn('Bin file needed a second try', {
          kind: record.kind,
          format: record.format,
          trap: file.trap,
        });
      }
      const url = await putContentAddressed(
        `${folder}${file.fileName}`,
        file.data,
        file.contentType
      );
      logger.info('Bin file made', {
        kind: record.kind,
        format: record.format,
        bytes: file.data.byteLength,
        ms: Date.now() - started,
      });
      return res.redirect(302, url);
    } catch (error) {
      if (!(error instanceof TooManyColorsError)) throw error;
      await redis.set(tooManyColorsKey, '1', 'EX', BIN_FILES_LINK_TTL_SECONDS).catch(() => {
        // The next request builds the file again and gets the same answer.
      });
      return tooManyColors();
    } finally {
      await releaseClaim(redis, claimKey, token);
    }
  } catch (error) {
    logger.error('Bin file failed', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return sendError(res, 500, ErrorCode.SERVER_ERROR, 'The print file could not be made.');
  }
}
