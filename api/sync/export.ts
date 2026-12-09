import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Zip, ZipDeflate, strToU8 } from 'fflate';
import { serverError } from '../_lib/shared.js';
import { logger } from '../_lib/logger.js';
import { getJson } from '../_lib/blobStore.js';
import {
  getIndex,
  getIndexUpdatedAt,
  type IndexEntry,
  type SyncItemKind,
} from '../_lib/userIndex.js';
import { readCommunityDesignBlob } from '../_lib/communityStore.js';
import { listHeldMeshes, type HeldMesh } from '../_lib/meshIndex.js';
import { communityPublishedKey } from '../_lib/redisKeys.js';
import { requireSyncContext } from './_lib/requireSyncContext.js';

/**
 * GET /api/sync/export
 *
 * Stream a ZIP of the user's live data:
 *
 *   manifest.json        : { layouts, designs, baseplates, designVersions, folders, cutoutItems, cutoutFolders, settings: { [id]: IndexEntry }, community: [id], indexUpdatedAt, exportedAt }
 *   layouts/{id}.json    : full envelope for each non-tombstoned layout
 *   designs/{id}.json    : full envelope for each non-tombstoned design
 *   baseplates/{id}.json : full envelope for each non-tombstoned baseplate
 *   cutoutItems/{id}.json, cutoutFolders/{id}.json : the cutout library
 *   settings/{id}.json   : the settings that follow the account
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
    const [
      layoutsIndex,
      designsIndex,
      baseplatesIndex,
      designVersionsIndex,
      foldersIndex,
      cutoutItemsIndex,
      cutoutFoldersIndex,
      settingsIndex,
      indexUpdatedAt,
      publishedIds,
      meshes,
    ] = await Promise.all([
      getIndex(redis, session.userId, 'layouts'),
      getIndex(redis, session.userId, 'designs'),
      getIndex(redis, session.userId, 'baseplates'),
      getIndex(redis, session.userId, 'designVersions'),
      getIndex(redis, session.userId, 'folders'),
      getIndex(redis, session.userId, 'cutoutItems'),
      getIndex(redis, session.userId, 'cutoutFolders'),
      getIndex(redis, session.userId, 'settings'),
      getIndexUpdatedAt(redis, session.userId),
      redis.smembers(communityPublishedKey(session.userId)),
      listHeldMeshes(redis, session.userId),
    ]);
    const communityIds = [...publishedIds].sort();

    const liveLayouts = filterLive(layoutsIndex);
    const liveDesigns = filterLive(designsIndex);
    const liveBaseplates = filterLive(baseplatesIndex);
    const liveDesignVersions = filterLive(designVersionsIndex);
    const liveFolders = filterLive(foldersIndex);
    const liveCutoutItems = filterLive(cutoutItemsIndex);
    const liveCutoutFolders = filterLive(cutoutFoldersIndex);
    const liveSettings = filterLive(settingsIndex);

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
              layouts: liveLayouts,
              designs: liveDesigns,
              baseplates: liveBaseplates,
              designVersions: liveDesignVersions,
              folders: liveFolders,
              cutoutItems: liveCutoutItems,
              cutoutFolders: liveCutoutFolders,
              settings: liveSettings,
              community: communityIds,
              meshes: Object.fromEntries(
                [...meshes].map(([hash, { sizeBytes }]) => [hash, { sizeBytes }])
              ),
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
        streamEnvelopes(addFile, session.userId, 'layouts', Object.keys(liveLayouts)),
        streamEnvelopes(addFile, session.userId, 'designs', Object.keys(liveDesigns)),
        streamEnvelopes(addFile, session.userId, 'baseplates', Object.keys(liveBaseplates)),
        streamEnvelopes(addFile, session.userId, 'designVersions', Object.keys(liveDesignVersions)),
        streamEnvelopes(addFile, session.userId, 'folders', Object.keys(liveFolders)),
        streamEnvelopes(addFile, session.userId, 'cutoutItems', Object.keys(liveCutoutItems)),
        streamEnvelopes(addFile, session.userId, 'cutoutFolders', Object.keys(liveCutoutFolders)),
        streamEnvelopes(addFile, session.userId, 'settings', Object.keys(liveSettings)),
        streamCommunityRecords(addFile, communityIds),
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
    ids.map((id) => getJson<unknown>(`users/${userId}/${kind}/${id}.json`))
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

async function streamCommunityRecords(addFile: AddFile, ids: string[]): Promise<void> {
  // Missing blobs (published-set/blob race) are skipped rather than failing the export.
  const records = await Promise.all(ids.map((id) => readCommunityDesignBlob(id)));
  for (let i = 0; i < ids.length; i++) {
    const record = records[i];
    if (record) {
      addFile(`community/${ids[i]}.json`, strToU8(JSON.stringify(record, null, 2)));
    }
  }
}
