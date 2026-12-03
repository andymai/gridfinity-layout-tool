/**
 * React access to mesh silhouettes, which a ref keeps in its mesh file rather
 * than in the design. Each hook starts reading the files whose outlines this
 * thread does not have yet and re-renders when they arrive; a ref whose file
 * is not on this device reads as pending until the file arrives, from any tab.
 */

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import {
  holdMeshOutlines,
  meshAssetOutlines,
  meshOutlinesRevision,
  subscribeMeshOutlines,
} from '@/shared/generation/meshOutlines';
import { loadMeshOutlines } from '@/shared/generation/meshRefs';
import { subscribeMeshFileArrivals } from '@/shared/generation/meshStore';
import {
  holdMeshToolShapes,
  loadMeshToolShapes,
  meshToolShapesRevision,
  subscribeMeshToolShapes,
} from '@/shared/generation/meshToolShapes';

type MeshAssetMap = Readonly<Record<string, MeshAssetEntry>>;

/**
 * Hold and load the outlines of every ref in `entries`, and load again when a
 * missing file arrives; the returned function lets go.
 */
function holdAndLoad(entries: readonly MeshAssetEntry[]): () => void {
  const hashes = entries.flatMap((e) => (isMeshAssetRef(e) ? [e.hash] : []));
  const release = holdMeshOutlines(hashes);
  void loadMeshOutlines(entries);
  if (hashes.length === 0) return release;
  const stopHearing = subscribeMeshFileArrivals((hash) => {
    if (hashes.includes(hash)) void loadMeshOutlines(entries);
  });
  return () => {
    stopHearing();
    release();
  };
}

/** One entry's outline rings, or undefined while it is pending. */
export function useMeshAssetOutlines(
  entry: MeshAssetEntry | undefined
): MeshOutlinePoint[][] | undefined {
  useSyncExternalStore(subscribeMeshOutlines, meshOutlinesRevision);
  useEffect(() => (entry ? holdAndLoad([entry]) : undefined), [entry]);
  return meshAssetOutlines(entry);
}

/** Hold and decode the tools of every entry, and again when a missing file arrives. */
function holdAndLoadTools(entries: readonly MeshAssetEntry[]): () => void {
  const release = holdMeshToolShapes(entries);
  void loadMeshToolShapes(entries);
  const hashes = entries.flatMap((e) => (isMeshAssetRef(e) ? [e.hash] : []));
  if (hashes.length === 0) return release;
  const stopHearing = subscribeMeshFileArrivals((hash) => {
    if (hashes.includes(hash)) void loadMeshToolShapes(entries);
  });
  return () => {
    stopHearing();
    release();
  };
}

/**
 * `meshAssets` under a fresh identity whenever a silhouette or a decoded tool
 * arrives, so every memo and callback keyed on the map re-reads them through it.
 */
export function useLoadedMeshAssets(
  meshAssets: MeshAssetMap | undefined
): MeshAssetMap | undefined {
  const outlines = useSyncExternalStore(subscribeMeshOutlines, meshOutlinesRevision);
  const tools = useSyncExternalStore(subscribeMeshToolShapes, meshToolShapesRevision);
  useEffect(() => {
    if (!meshAssets) return undefined;
    const entries = Object.values(meshAssets);
    const releaseOutlines = holdAndLoad(entries);
    const releaseTools = holdAndLoadTools(entries);
    return () => {
      releaseOutlines();
      releaseTools();
    };
  }, [meshAssets]);
  return useMemo(() => {
    void outlines;
    void tools;
    return meshAssets ? { ...meshAssets } : undefined;
  }, [meshAssets, outlines, tools]);
}
