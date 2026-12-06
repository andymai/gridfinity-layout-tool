import { meshEntryKey } from './meshAsset';
import type { MeshAssetEntry } from './meshAsset';
import type { ToolShape } from './meshSection';

// Apart from the loader in meshToolShapes.ts, which reaches the device's mesh
// store: the pocket checks read this map in a server function too.
/** Insertion order is recency order. */
export const shapesByKey = new Map<string, ToolShape>();

/** The entry's decoded tool, or undefined until it is read on this thread. */
export function meshToolShape(entry: MeshAssetEntry | undefined): ToolShape | undefined {
  return entry ? shapesByKey.get(meshEntryKey(entry)) : undefined;
}
