import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import type { MeshOutlineBlock } from '@/features/bin-designer/types/meshOutline';

export function outlinesBlock(
  outlines: readonly (readonly MeshOutlinePoint[])[] | undefined
): MeshOutlineBlock | null {
  if (!outlines) return 'pending';
  return outlines.filter((ring) => ring.length >= 3).length === 1 ? null : 'parts';
}

export function meshOutlineBlock(asset: MeshAssetEntry | undefined): MeshOutlineBlock | null {
  return outlinesBlock(meshAssetOutlines(asset));
}
