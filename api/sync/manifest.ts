import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serverError } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { SYNC_ITEM_KINDS, type SyncItemKind } from '../_lib/redisKeys.js';
import { getIndexes, getIndexUpdatedAt } from '../_lib/userIndex.js';
import { versionsWithDesign } from '../_lib/designVersionIndex.js';
import { cutoutLibrarySyncEnabled } from '../_lib/cutoutLibraryValidation.js';
import { settingsSyncEnabled } from '../_lib/settingsSyncValidation.js';
import { requireSyncContext } from './_lib/requireSyncContext.js';

/**
 * GET /api/sync/manifest
 *
 * Returns the user's full per-kind index plus an `indexUpdatedAt`
 * timestamp the client uses for `If-Modified-Since` polling.
 *
 *   200  → { [kind]: { [id]: IndexEntry }, indexUpdatedAt }, without the kinds whose switch is off
 *   304  → empty body when the client's `If-Modified-Since` >= the
 *          server's `users:{uid}:indexUpdatedAt` (no scan needed).
 *
 * The 304 path is the hot poll path — every authenticated tab pings
 * this every 45s when visible, so it must be cheap. We compare against
 * a single Redis GET of the `indexUpdatedAt` key, never reading the
 * hashes themselves.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const context = await requireSyncContext(req, res, ['GET'], 'sync.read');
  if (!context) return;
  const { session, redis } = context;

  try {
    const indexUpdatedAt = await getIndexUpdatedAt(redis, session.userId);

    const servedGated = GATED_KINDS.filter((kind) => GATES[kind]());
    const ifModifiedSince = parseIfModifiedSinceHeader(req);
    if (
      ifModifiedSince !== null &&
      indexUpdatedAt > 0 &&
      ifModifiedSince >= indexUpdatedAt &&
      sameGatedKinds(req, servedGated)
    ) {
      res.status(304).end();
      return;
    }

    // A kind is absent while its kill switch is off: the client pushes only the kinds listed here.
    const served = SYNC_ITEM_KINDS.filter((kind) => !isGated(kind) || GATES[kind]());
    const indexes = await getIndexes(redis, session.userId, served);

    const designVersions = versionsWithDesign(indexes.designVersions, indexes.designs);
    res.status(200).json({ ...indexes, designVersions, indexUpdatedAt });
  } catch (error) {
    logger.error('sync/manifest failed', {
      userId: session.userId,
      error: error instanceof Error ? error.message : String(error),
    });
    serverError(res);
  }
}

const GATES = {
  cutoutItems: cutoutLibrarySyncEnabled,
  cutoutFolders: cutoutLibrarySyncEnabled,
  settings: settingsSyncEnabled,
} satisfies Partial<Record<SyncItemKind, () => boolean>>;
type GatedKind = keyof typeof GATES;
const isGated = (kind: SyncItemKind): kind is GatedKind => Object.hasOwn(GATES, kind);
const GATED_KINDS = SYNC_ITEM_KINDS.filter(isGated);

/**
 * Whether the client reads the same gated kinds as served (`X-Sync-Served`,
 * mirroring `servedGatedKinds` in src/core/sync/servedKinds.ts). Flipping a
 * kill switch changes no index, so without this a client would get 304s and
 * never see a kind appear or go. A client that sends no header predates gated
 * kinds and keeps the plain timestamp check.
 */
function sameGatedKinds(req: VercelRequest, served: readonly string[]): boolean {
  const raw: unknown = req.headers['x-sync-served'];
  if (typeof raw !== 'string') return true;
  const seen = new Set(raw.split(',').filter(Boolean));
  return seen.size === served.length && served.every((kind) => seen.has(kind));
}

/**
 * Read a numeric millisecond timestamp from `If-Modified-Since` (custom
 * convention — we send a number, not RFC 1123, because our cache key is
 * `users:{uid}:indexUpdatedAt` already in ms). Returns null if absent or
 * malformed; the handler then serves a fresh 200.
 */
function parseIfModifiedSinceHeader(req: VercelRequest): number | null {
  const raw: unknown = req.headers['if-modified-since'];
  const value = typeof raw === 'string' ? raw : Array.isArray(raw) ? String(raw[0]) : null;
  if (!value) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}
