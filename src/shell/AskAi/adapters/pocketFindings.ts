import type { BinParams } from '@/features/bin-designer/types';
import { holdMeshOutlines } from '@/shared/generation/meshOutlines';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import { loadMeshOutlines } from '@/shared/generation/meshRefs';

/**
 * Hold and load the outlines of the 3D models that the design's pockets cut,
 * as the editor does while it shows them; the returned function lets go.
 */
export async function holdPocketOutlines(params: BinParams): Promise<() => void> {
  const entries = Object.values(params.meshAssets ?? {});
  const release = holdMeshOutlines(entries.flatMap((e) => (isMeshAssetRef(e) ? [e.hash] : [])));
  try {
    await loadMeshOutlines(entries);
  } catch {
    // A file that is not on this device reads as pending; the findings name its pockets.
  }
  return release;
}
