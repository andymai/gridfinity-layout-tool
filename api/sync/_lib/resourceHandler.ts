/**
 * Shared GET/PUT/DELETE skeleton for the per-item sync resources
 * (layouts/designs/baseplates). The three handlers were ~80% identical; the
 * genuinely per-resource part — parsing and validating the PUT payload and
 * shaping the stored envelope — stays in each resource's `buildPut`.
 *
 * The skeleton owns the LWW semantics: 409 when the remote is newer, the
 * deterministic equal-ms tiebreaker (skipped when the blob is missing or older
 * than its index entry, so the candidate write goes through), tombstone protection
 * (410 when a stale edit would resurrect a newer deletion), quota, and the
 * blob+index write pair. The CDN can still serve the body from before an
 * overwrite, and a reply marks such a body.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from '../../_lib/method.js';
import {
  rateLimited,
  serviceUnavailable,
  serverError,
  singleParam,
  sendError,
  sendJson,
  ErrorCode,
  MESH_MISSING_STATUS,
  SYNC_DELETED_AT_HEADER,
} from '../../_lib/shared.js';
import { logger } from '../../_lib/logger.js';
import { checkRateLimit, getRedis } from '../../_lib/rateLimit.js';
import { sessionAccessKey, takeBackItem } from '../../_lib/accountDeletion.js';
import { requireSession } from '../../_lib/session.js';
import {
  DamagedJsonError,
  deleteBlob,
  deleteBlobIfMatch,
  getTaggedJson,
  headBlob,
  holdsJson,
  putJson,
} from '../../_lib/blobStore.js';
import { syncItemBlobPath, type SyncItemKind } from '../../_lib/redisKeys.js';
import {
  getEntry,
  tombstone,
  upsertEntry,
  upsertEntryIf,
  type IndexEntry,
} from '../../_lib/userIndex.js';
import { checkQuota } from '../../_lib/quota.js';
import { compareForTiebreaker } from '../../_lib/lwwTiebreaker.js';
import { unheldMeshes } from '../../_lib/meshIndex.js';
import { recordSyncCommit, withRequestMetrics } from '../../_lib/serverEvents.js';
import { refuseOtherAccount } from './refuseOtherAccount.js';

type RedisClient = NonNullable<ReturnType<typeof getRedis>>;

/**
 * A body with another tag than its blob is an older one only while the blob is
 * younger than this. A CDN reply can have no tag at all, and a mark on each of
 * those would make every open device read the whole manifest on every poll.
 */
const STALE_BODY_MAX_AGE_MS = 5 * 60_000;

const TIMED_DELETE_ATTEMPTS = 5;
const UNFINISHED_PUT_MAX_AGE_MS = 60_000;

/**
 * The top-level field that a validator message starts with. The message
 * itself stays out of the log: validators echo request keys and map ids into
 * it, so a hand-made request could put any text there. The first segment is
 * always a field name the server wrote.
 *
 * `compartments` is the exception: `validateCompartments` writes only fixed
 * names and integers it has already checked into a message, and it has dozens
 * of rules, so the whole message is kept with its digits collapsed.
 */
function rejectedField(error: string): string {
  const first = /^[^\s.[:]*/.exec(error)?.[0] ?? '';
  if (!/^[A-Za-z]{1,40}$/.test(first)) return '<other>';
  if (first !== 'compartments') return first;
  const rule = error.replace(/\d+/g, '#');
  // Check every character first: a list of allowed values can run long, and
  // the rule that names it comes before the list.
  return /^[\w .,:'|()<>×#[\]-]+$/.test(rule) ? rule.slice(0, 160) : first;
}

export { MESH_MISSING_STATUS };

function namedDeleteTime(req: VercelRequest): number | undefined {
  const named = req.headers[SYNC_DELETED_AT_HEADER.toLowerCase()];
  if (named === undefined) return undefined;
  const text = String(named).trim();
  return text === '' ? Number.NaN : Number(text);
}

export interface SyncEnvelope {
  modifiedAt: number;
  schemaVersion: number;
}

export type BuildPutResult<TEnvelope> =
  | {
      ok: true;
      envelope: TEnvelope;
      /** Stored byte size after sanitization — what quota and the index track. */
      sizeBytes: number;
      /** Candidate for the equal-ms tiebreaker; must mirror `storedComparable`. */
      tiebreakerCandidate: unknown;
      /** Mesh files the payload names by hash, each of which the account must hold. */
      meshHashes?: readonly string[];
    }
  | {
      ok: false;
      status: number;
      error: string;
      code: string;
      /** The validator's own error code, such as `SIZE_EXCEEDED`. A constant, so safe to log. */
      reason?: string;
      /** The rejected part, for an `error` that does not start with its name. Never request text: it is logged. */
      field?: string;
    };

export interface SyncResourceConfig<TEnvelope extends SyncEnvelope> {
  kind: SyncItemKind;
  /** Key carrying the payload in the PUT body (`layout`/`design`/`baseplate`). */
  payloadKey: string;
  isValidId: (id: string) => boolean;
  invalidIdError: string;
  /** 410 message when a stale edit hits a newer tombstone. */
  deletedError: string;
  /**
   * Validate the payload and shape the envelope; everything per-resource.
   * Must stay pure: `scripts/sync-admin` re-runs it on stored payloads
   * through each handler's `resource` export.
   */
  buildPut: (
    payload: unknown,
    modifiedAt: number,
    id: string,
    body: Record<string, unknown>
  ) => BuildPutResult<TEnvelope>;
  /** Stored-side value handed to the equal-ms tiebreaker. */
  storedComparable: (stored: TEnvelope) => unknown;
  /** A kill switch: while it returns false every method answers 503. */
  enabled?: () => boolean;
}

export function createSyncResourceHandler<TEnvelope extends SyncEnvelope>(
  config: SyncResourceConfig<TEnvelope>
): (req: VercelRequest, res: VercelResponse) => Promise<void> {
  const blobPath = (userId: string, id: string): string =>
    syncItemBlobPath(userId, config.kind, id);

  /** `isStale` while the CDN still serves the body from before an overwrite. */
  async function readStored(
    userId: string,
    id: string
  ): Promise<{ envelope: TEnvelope; isStale: boolean } | null> {
    const read = await getTaggedJson<TEnvelope>(blobPath(userId, id));
    if (read === null) return null;
    if (read.tagMatches) return { envelope: read.value, isStale: false };
    const blobAgeMs = Date.now() - read.uploadedAt;
    const isStale = blobAgeMs < STALE_BODY_MAX_AGE_MS;
    if (!isStale) {
      logger.warn(`sync/${config.kind} served a body with another tag`, { userId, blobAgeMs });
    }
    return { envelope: read.value, isStale };
  }

  function markIfStale(res: VercelResponse, read: { isStale: boolean }): void {
    if (read.isStale) res.setHeader('X-Sync-Stale', '1');
  }

  /**
   * The stored copy for a client whose own copy is behind, marked when it is
   * stale. Sent and not withheld: a device that gets nothing keeps a copy that can
   * be far older, and its next edit goes over every save that it did not get.
   */
  async function readForReply(
    res: VercelResponse,
    userId: string,
    id: string
  ): Promise<TEnvelope | null> {
    const read = await readStored(userId, id);
    if (read === null) return null;
    markIfStale(res, read);
    return read.envelope;
  }

  async function handleGet(
    res: VercelResponse,
    redis: RedisClient,
    userId: string,
    id: string
  ): Promise<void> {
    const entry = await getEntry(redis, userId, config.kind, id);
    if (!entry) {
      sendError(res, 404, ErrorCode.NOT_FOUND, 'Not found');
      return;
    }
    if (entry.deletedAt !== undefined) {
      sendJson(res, 410, { error: 'Deleted', code: ErrorCode.NOT_FOUND, indexEntry: entry });
      return;
    }
    const envelope = await readForReply(res, userId, id);
    if (!envelope) {
      // Blob missing but index says it should exist — treat as 404 so the
      // client refreshes its view. Don't 500 since the user can't act on it.
      sendError(res, 404, ErrorCode.NOT_FOUND, 'Not found');
      return;
    }
    res.status(200).json({ envelope, indexEntry: entry });
  }

  /** True, with the answer sent, when the account went while this request wrote. */
  async function takenBack(
    req: VercelRequest,
    res: VercelResponse,
    redis: RedisClient,
    userId: string,
    id: string
  ): Promise<boolean> {
    const access = { userId, key: sessionAccessKey(req) };
    if (!(await takeBackItem(redis, access, config.kind, id))) return false;
    sendError(res, 401, ErrorCode.UNAUTHORIZED, 'Session expired');
    return true;
  }

  async function handlePut(
    req: VercelRequest,
    res: VercelResponse,
    redis: RedisClient,
    userId: string,
    id: string
  ): Promise<void> {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Missing body');
      return;
    }
    const modifiedAt = body.modifiedAt;
    if (typeof modifiedAt !== 'number' || !Number.isFinite(modifiedAt)) {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'modifiedAt must be a number (ms epoch)');
      return;
    }

    const built = config.buildPut(body[config.payloadKey], modifiedAt, id, body);
    if (!built.ok) {
      // The client shows only a generic toast for a rejected push.
      logger.warn(`sync/${config.kind} rejected the payload`, {
        userId,
        status: built.status,
        code: built.code,
        reason: built.reason ?? null,
        field: built.field ?? rejectedField(built.error),
      });
      res.status(built.status).json({ error: built.error, code: built.code });
      return;
    }
    const { envelope, sizeBytes, tiebreakerCandidate } = built;

    const existing = await getEntry(redis, userId, config.kind, id);

    // LWW comparison. `deletedAt === undefined` is the explicit live-entry
    // check — `!existing.deletedAt` would also accept 0/NaN, which would
    // misclassify any future tombstone written with such a value.
    if (existing && existing.deletedAt === undefined) {
      if (existing.modifiedAt > modifiedAt) {
        const stored = await readForReply(res, userId, id);
        sendJson(res, 409, {
          error: 'A newer version already exists.',
          code: ErrorCode.VALIDATION_ERROR,
          stored,
          indexEntry: existing,
        });
        return;
      }
      if (existing.modifiedAt === modifiedAt) {
        // Each open tab repeats every save. A read of the body here would keep
        // that body in the CDN, and other devices would get it after the next save.
        if (await holdsJson(blobPath(userId, id), envelope)) {
          res.status(200).json({ envelope, indexEntry: existing });
          return;
        }
        // Equal-ms tie: deterministic tiebreaker so concurrent devices converge.
        const read = await readStored(userId, id);
        // Blob missing while index entry exists = divergence (deleted blob,
        // failed prior write, etc.). Let the candidate repair it instead of
        // running a tiebreaker against `undefined`, which would arbitrarily
        // 409 a write that could have fixed the gap. A body older than the entry
        // counts as missing: the CDN can still serve it, and two racing writes can
        // leave it there for good. A 409 would put it back on the client.
        if (read !== null && read.envelope.modifiedAt >= existing.modifiedAt) {
          // A writer stores the body before its entry. So while the entry has the
          // time of this upload, the blob can hold a newer save already, also behind
          // a stale body. Only an upload that beats the body that it finds is written.
          const stored = read.envelope;
          const order =
            stored.modifiedAt > modifiedAt
              ? -1
              : compareForTiebreaker(tiebreakerCandidate, config.storedComparable(stored));
          if (order === 0) {
            // Two tabs of one browser each send every save. The client reads a
            // 409 as an edit from another device and replaces its local copy.
            res.status(200).json({ envelope: stored, indexEntry: existing });
            return;
          }
          if (order < 0) {
            markIfStale(res, read);
            sendJson(res, 409, {
              error: 'A newer version already exists.',
              code: ErrorCode.VALIDATION_ERROR,
              stored,
              indexEntry: existing,
            });
            return;
          }
        }
      }
    }

    // Tombstone protection: a stale edit can't resurrect a deletion that
    // happened *after* the local change.
    if (existing?.deletedAt !== undefined && existing.deletedAt >= modifiedAt) {
      sendJson(res, 410, {
        error: config.deletedError,
        code: ErrorCode.NOT_FOUND,
        indexEntry: existing,
      });
      return;
    }

    // After the LWW gates, so a write that loses anyway is never sent off to
    // upload files first.
    const missing = await unheldMeshes(redis, userId, built.meshHashes ?? []);
    if (missing.length > 0) {
      sendJson(res, MESH_MISSING_STATUS, {
        error: 'Upload the mesh files this item names, then retry.',
        code: ErrorCode.MESH_MISSING,
        missing,
      });
      return;
    }

    // Quota: replacing if the existing entry is live (tombstones don't count).
    const replacingId = existing && existing.deletedAt === undefined ? id : undefined;
    const quota = await checkQuota(redis, userId, config.kind, {
      op: 'put',
      sizeBytes,
      replacingId,
    });
    if (!quota.ok) {
      sendError(
        res,
        413,
        ErrorCode.SIZE_LIMIT,
        `Quota exceeded (${quota.error.reason}): ${quota.error.current} of ${quota.error.limit}.`
      );
      return;
    }

    await putJson(blobPath(userId, id), envelope, { allowOverwrite: true });

    const newEntry: IndexEntry = { modifiedAt, sizeBytes };
    await upsertEntry(redis, userId, config.kind, id, newEntry);
    if (await takenBack(req, res, redis, userId, id)) return;
    recordSyncCommit(config.kind, 'put');

    res.status(200).json({ envelope, indexEntry: newEntry });
  }

  async function removeDeletedFile(
    path: string,
    etag: string | undefined,
    deletedAt: number
  ): Promise<'done' | 'retry'> {
    const read = await getTaggedJson<TEnvelope | null>(path).catch((error: unknown) => {
      if (!(error instanceof DamagedJsonError)) throw error;
      return { value: null, tagMatches: error.tagMatches, uploadedAt: error.uploadedAt };
    });
    if (read === null) return 'done';
    if (read.value !== null && read.value.modifiedAt > deletedAt) return 'done';
    const canHideNewerSave =
      !read.tagMatches && Date.now() - read.uploadedAt < UNFINISHED_PUT_MAX_AGE_MS;
    if (canHideNewerSave || etag === undefined) return 'retry';
    return (await deleteBlobIfMatch(path, etag)) ? 'done' : 'retry';
  }

  async function handleTimedDelete(
    req: VercelRequest,
    res: VercelResponse,
    redis: RedisClient,
    userId: string,
    id: string,
    requestedAt: number
  ): Promise<void> {
    const path = blobPath(userId, id);
    for (let attempt = 0; attempt < TIMED_DELETE_ATTEMPTS; attempt++) {
      const file = await headBlob(path);
      const existing = await getEntry(redis, userId, config.kind, id);
      const latest = existing ? Math.max(Date.now(), existing.modifiedAt + 1) : Date.now();
      const deletedAt = Math.min(requestedAt, latest);
      const isLive = existing !== null && existing.deletedAt === undefined;

      if (isLive && existing.modifiedAt > deletedAt) {
        const stored = await readForReply(res, userId, id).catch((error: unknown) => {
          if (error instanceof DamagedJsonError) return null;
          throw error;
        });
        sendJson(res, 409, {
          error: 'A newer version already exists.',
          code: ErrorCode.VALIDATION_ERROR,
          stored,
          indexEntry: existing,
        });
        return;
      }

      const earlierDelete = existing?.deletedAt;
      if (earlierDelete === undefined || earlierDelete < deletedAt) {
        const wrote = await upsertEntryIf(redis, userId, config.kind, id, existing, {
          modifiedAt: deletedAt,
          sizeBytes: 0,
          deletedAt,
        });
        if (!wrote) continue;
        if (await takenBack(req, res, redis, userId, id)) return;
        if (earlierDelete === undefined) recordSyncCommit(config.kind, 'delete');
      }

      const tombstoneAt = Math.max(deletedAt, earlierDelete ?? deletedAt);
      if ((await removeDeletedFile(path, file?.etag, tombstoneAt)) === 'retry') {
        serviceUnavailable(res);
        return;
      }
      res.status(204).end();
      return;
    }
    serviceUnavailable(res);
  }

  async function handleDelete(
    req: VercelRequest,
    res: VercelResponse,
    redis: RedisClient,
    userId: string,
    id: string
  ): Promise<void> {
    const deletedAt = namedDeleteTime(req);
    if (deletedAt !== undefined) {
      if (!Number.isFinite(deletedAt)) {
        const message = `${SYNC_DELETED_AT_HEADER} must be a number (ms epoch)`;
        sendError(res, 400, ErrorCode.VALIDATION_ERROR, message);
        return;
      }
      await handleTimedDelete(req, res, redis, userId, id, deletedAt);
      return;
    }
    const existing = await getEntry(redis, userId, config.kind, id);
    // Already tombstoned: don't try to delete the blob (it's already gone)
    // and don't bump the tombstone timestamp — the original deletion is
    // the source of truth for LWW.
    if (existing?.deletedAt !== undefined) {
      res.status(204).end();
      return;
    }
    if (!existing) {
      // Never existed — write a tombstone so peer devices learn about
      // the deletion on next pull. Idempotent.
      await tombstone(redis, userId, config.kind, id, Date.now());
      if (await takenBack(req, res, redis, userId, id)) return;
      recordSyncCommit(config.kind, 'delete');
      res.status(204).end();
      return;
    }
    await deleteBlob(blobPath(userId, id));
    // modifiedAt comes from a client clock, which can run ahead of this one.
    // The deletion must still sort after the version it deletes.
    await tombstone(redis, userId, config.kind, id, Math.max(Date.now(), existing.modifiedAt + 1));
    if (await takenBack(req, res, redis, userId, id)) return;
    recordSyncCommit(config.kind, 'delete');
    res.status(204).end();
  }

  async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
    if (!requireMethod(req, res, ['GET', 'PUT', 'DELETE'])) return;
    if (config.enabled && !config.enabled()) {
      serviceUnavailable(res);
      return;
    }

    const session = await requireSession(req, res);
    if (!session) return;
    if (refuseOtherAccount(req, res, session.userId)) return;

    const id = singleParam(req.query.id);
    if (!id || !config.isValidId(id)) {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, config.invalidIdError);
      return;
    }

    const action = req.method === 'GET' ? 'sync.read' : 'sync.write';
    const rate = await checkRateLimit(session.userId, action);
    if (!rate.allowed) {
      rateLimited(res, rate.retryAfterSeconds);
      return;
    }

    const redis = getRedis();
    if (!redis) {
      serviceUnavailable(res);
      return;
    }

    try {
      if (req.method === 'GET') {
        await handleGet(res, redis, session.userId, id);
      } else if (req.method === 'PUT') {
        await handlePut(req, res, redis, session.userId, id);
      } else {
        await handleDelete(req, res, redis, session.userId, id);
      }
    } catch (error) {
      logger.error(`sync/${config.kind} handler failed`, {
        userId: session.userId,
        method: req.method,
        error: error instanceof Error ? error.message : String(error),
      });
      serverError(res);
    }
  }

  return withRequestMetrics('sync_resource', handler, config.kind);
}
