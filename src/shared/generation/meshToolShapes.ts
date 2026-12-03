/**
 * Decoded imprint tools on this thread, by entry. The stored silhouette is the
 * opening only where a pocket reaches its tool's top shoulder, so the editor
 * slices the tool itself to draw and check a shallower one.
 *
 * Tools in use are held by a mounted editor view and never let go; of the
 * rest only the most recent {@link MAX_UNHELD_SHAPES} stay, since each keeps
 * a whole mesh.
 */

import { isOk } from '@/core/result';
import { decodeMeshData, meshEntryKey } from './meshAsset';
import type { MeshAssetEntry } from './meshAsset';
import { resolveMeshAsset } from './meshRefs';
import { minTopShoulder, type ToolShape } from './meshSection';

/** Insertion order is recency order. */
const shapesByKey = new Map<string, ToolShape>();
const holds = new Map<string, number>();
const loading = new Map<string, Promise<void>>();
// Asked for while a read of them ran, which may have found the file missing
// just before it arrived: that read goes again.
const askedAgain = new Set<string>();
const listeners = new Set<() => void>();
let revision = 0;

export const MAX_UNHELD_SHAPES = 2;

function trimUnheld(): void {
  let unheld = 0;
  for (const key of shapesByKey.keys()) if (!holds.has(key)) unheld++;
  for (const key of shapesByKey.keys()) {
    if (unheld <= MAX_UNHELD_SHAPES) return;
    if (holds.has(key)) continue;
    shapesByKey.delete(key);
    unheld--;
  }
}

function notify(): void {
  revision++;
  for (const listener of listeners) listener();
}

/** Keep these entries' tools while held; the returned function lets go. */
export function holdMeshToolShapes(entries: Iterable<MeshAssetEntry>): () => void {
  const held = [...entries].map(meshEntryKey);
  for (const key of held) holds.set(key, (holds.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const key of held) {
      const count = holds.get(key) ?? 0;
      if (count <= 1) holds.delete(key);
      else holds.set(key, count - 1);
    }
    // An effect lets go just before its next run holds the same tools again.
    queueMicrotask(trimUnheld);
  };
}

/** The entry's decoded tool, or undefined until it is read on this thread. */
export function meshToolShape(entry: MeshAssetEntry | undefined): ToolShape | undefined {
  return entry ? shapesByKey.get(meshEntryKey(entry)) : undefined;
}

async function readTool(entry: MeshAssetEntry): Promise<ToolShape | null> {
  const asset = await resolveMeshAsset(entry);
  if (!asset) return null;
  const decoded = await decodeMeshData(asset.data, asset.triangleCount);
  if (!isOk(decoded)) return null;
  const { positions, indices } = decoded.value;
  return {
    positions,
    indices,
    topShoulder: minTopShoulder(positions, indices),
    sizeZ: asset.sizeMm.z,
  };
}

/** A tool that cannot be read stays missing, and its pocket keeps the silhouette. */
async function readShape(key: string, entry: MeshAssetEntry): Promise<void> {
  try {
    do {
      askedAgain.delete(key);
      const shape = await readTool(entry).catch(() => null);
      if (shape) {
        shapesByKey.set(key, shape);
        trimUnheld();
        notify();
      }
    } while (askedAgain.has(key) && !shapesByKey.has(key));
  } finally {
    askedAgain.delete(key);
  }
}

/**
 * Decode every entry whose tool is not on this thread yet, and wait for the
 * reads already in flight. A ref whose file this device lacks stays missing.
 */
export async function loadMeshToolShapes(entries: Iterable<MeshAssetEntry>): Promise<void> {
  const reads = new Map<string, Promise<void>>();
  for (const entry of entries) {
    const key = meshEntryKey(entry);
    if (shapesByKey.has(key) || reads.has(key)) continue;
    let read = loading.get(key);
    if (read) askedAgain.add(key);
    else {
      read = readShape(key, entry).finally(() => loading.delete(key));
      loading.set(key, read);
    }
    reads.set(key, read);
  }
  await Promise.all(reads.values());
}

export function subscribeMeshToolShapes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Moves whenever a tool arrives; the `useSyncExternalStore` snapshot. */
export function meshToolShapesRevision(): number {
  return revision;
}

/** Test-only. */
export function __clearMeshToolShapesForTests(): void {
  shapesByKey.clear();
  holds.clear();
  loading.clear();
  askedAgain.clear();
  notify();
}
