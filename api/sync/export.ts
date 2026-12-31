import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Zip, ZipDeflate, strToU8 } from 'fflate';
import type { Redis } from 'ioredis';
import { serverError } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { getJson } from '../_lib/blobStore.js';
import {
  getIndexes,
  getIndexUpdatedAt,
  type IndexEntry,
  type SyncItemKind,
} from '../_lib/userIndex.js';
import { readCommunityDesignBlob } from '../_lib/communityStore.js';
import { listHeldMeshes, type HeldMesh } from '../_lib/meshIndex.js';
import { readCredits, supporterOf } from '../_lib/credits/ledger.js';
import type { Supporter } from '../_lib/credits/ledger.js';
import {
  communityDesignKey,
  communityPublishedKey,
  SYNC_ITEM_KINDS,
  syncItemBlobPath,
} from '../_lib/redisKeys.js';
import { requireSyncContext } from './_lib/requireSyncContext.js';

/**
 * GET /api/sync/export
 *
 * Stream a ZIP of the user's live data:
 *
 *   manifest.json        : { [kind]: { [id]: IndexEntry }, community: [id], askAiCredits, askAiPass?, indexUpdatedAt, exportedAt }
 *   {kind}/{id}.json     : full envelope for each non-tombstoned item of each kind
 *   community/{id}.json  : full record for each design the user published to
 *                          the community showcase (server-side user data that
 *                          may exist nowhere locally)
 *   meshes/{hash}        : each imported mesh file the account holds, which
 *                          designs and versions name by hash
 *
 * Tombstones are excluded: the user asked to export their data, not
 * the audit trail of deletions.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const context = await requireSyncContext(req, res, ['GET'], 'sync.read');
  if (!context) return;
  const { session, redis } = context;

  try {
    const [indexes, indexUpdatedAt, publishedIds, meshes, askAiCredits, askAiPass] =
      await Promise.all([
        getIndexes(redis, session.userId, SYNC_ITEM_KINDS),
        getIndexUpdatedAt(redis, session.userId),
        redis.smembers(communityPublishedKey(session.userId)),
        listHeldMeshes(redis, session.userId),
        readCredits(redis, session.userId),
        supporterOf(redis, session.userId),
      ]);
    const communityIds = [...publishedIds].sort();

    const live = SYNC_ITEM_KINDS.map((kind) => [kind, filterLive(indexes[kind])] as const);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gridfinity-export-${session.userId.slice(0, 8)}.zip"`
    );
    res.status(200);

    await streamZipToResponse(res, async (addFile) => {
      addFile(
        'manifest.json',
        strToU8(
          JSON.stringify(
            {
              ...Object.fromEntries(live),
              community: communityIds,
              meshes: Object.fromEntries(
                [...meshes].map(([hash, { sizeBytes }]) => [hash, { sizeBytes }])
              ),
              askAiCredits,
              ...(askAiPass === null ? {} : { askAiPass: inJson(askAiPass) }),
              indexUpdatedAt,
              exportedAt: Date.now(),
              schemaVersion: 1,
            },
            null,
            2
          )
        )
      );
      await Promise.all([
        ...live.map(([kind, index]) =>
          streamEnvelopes(addFile, session.userId, kind, Object.keys(index))
        ),
        streamCommunityRecords(addFile, redis, communityIds),
        streamMeshFiles(addFile, meshes),
      ]);
    });
  } catch (error) {
    logger.error('sync/export failed', {
      userId: session.userId,
      error: error instanceof Error ? error.message : String(error),
    });
    // Headers + 200 already flushed: can't switch to a JSON error.
    if (res.headersSent) {
      try {
        res.end();
      } catch {
        /* nothing to do */
      }
      return;
    }
    serverError(res);
  }
}

/** JSON holds no time without an end, so `noEnd` says it alone. */
function inJson({ until, ...rest }: Supporter): Partial<Supporter> {
  return Number.isFinite(until) ? { until, ...rest } : rest;
}

function filterLive(index: Record<string, IndexEntry>): Record<string, IndexEntry> {
  const out: Record<string, IndexEntry> = {};
  for (const [id, entry] of Object.entries(index)) {
    if (entry.deletedAt === undefined) out[id] = entry;
  }
  return out;
}

type AddFile = (filename: string, contents: Uint8Array) => void;

// `level: 6` matches the prior JSZip default; keeps archive sizes stable
// across the migration so existing client roundtrips behave identically.
function streamZipToResponse(
  res: VercelResponse,
  build: (addFile: AddFile) => Promise<void>
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      fn();
    };

    const zip = new Zip((err, chunk, final) => {
      if (err) {
        settle(() => reject(err instanceof Error ? err : new Error(String(err))));
        return;
      }
      if (chunk.length > 0) res.write(chunk);
      if (final) {
        res.end();
        settle(resolve);
      }
    });

    build((filename, contents) => {
      const entry = new ZipDeflate(filename, { level: 6 });
      zip.add(entry);
      entry.push(contents, true);
    })
      .then(() => zip.end())
      .catch((error: unknown) =>
        settle(() => reject(error instanceof Error ? error : new Error(String(error))))
      );
  });
}

async function streamEnvelopes(
  addFile: AddFile,
  userId: string,
  kind: SyncItemKind,
  ids: string[]
): Promise<void> {
  // Missing blobs (index/blob race) are skipped rather than failing the export.
  const envelopes = await Promise.all(
    ids.map((id) => getJson<unknown>(syncItemBlobPath(userId, kind, id)))
  );
  for (let i = 0; i < ids.length; i++) {
    const envelope = envelopes[i];
    if (envelope) {
      addFile(`${kind}/${ids[i]}.json`, strToU8(JSON.stringify(envelope, null, 2)));
    }
  }
}

// A few files at a time: an account at the mesh quota holds thousands, too many
// to fetch one by one within the function's time, or all at once in memory.
// A file gone from the store is skipped like a missing blob.
const MESH_FETCHES_AT_ONCE = 6;

async function streamMeshFiles(
  addFile: AddFile,
  meshes: ReadonlyMap<string, HeldMesh>
): Promise<void> {
  const queue = [...meshes];
  const work = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const [hash, { url }] = next;
      const response = await fetch(url);
      if (response.status === 404) continue;
      if (!response.ok) throw new Error(`sync/export mesh fetch failed: ${response.status}`);
      addFile(`meshes/${hash}`, new Uint8Array(await response.arrayBuffer()));
    }
  };
  await Promise.all(Array.from({ length: MESH_FETCHES_AT_ONCE }, work));
}

async function streamCommunityRecords(
  addFile: AddFile,
  redis: Redis,
  ids: string[]
): Promise<void> {
  // Missing blobs (published-set/blob race) are skipped rather than failing the export.
  const [records, covers] = await Promise.all([
    Promise.all(ids.map((id) => readCommunityDesignBlob(id))),
    Promise.all(ids.map((id) => redis.hget(communityDesignKey(id), 'coverPhotoUrl'))),
  ]);
  for (let i = 0; i < ids.length; i++) {
    const record = records[i];
    if (record) {
      // Only the card holds the current cover; an old record can name a removed photo.
      const current = { ...record, coverPhotoUrl: covers[i] ?? undefined };
      addFile(`community/${ids[i]}.json`, strToU8(JSON.stringify(current, null, 2)));
    }
  }
}
