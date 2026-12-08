import { err, ok, type Result } from '@/core/result';
import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import {
  cleanOutline,
  EDIT_FIT_MM,
  NO_CLEANUP,
  type CleanupSettings,
} from '@/shared/outlineCleanup';
import { meshOutlineRings } from '@/shared/utils/cutoutOutline';
import { storedPatch } from '@/features/bin-designer/components/OutlineCleanup/cleanupFrame';
import { cutsAsDrawn } from '@/features/bin-designer/components/panel/CutoutsSection/handlers/pathRings';
import type { Cutout } from '@/features/bin-designer/types';
import type {
  MeshOutlineBlock,
  MeshOutlineFailure,
} from '@/features/bin-designer/types/meshOutline';

// Held outside the silhouette, so the pocket never gets tighter than the imprint's own clearance.
const OUTLINE_FIT: CleanupSettings = {
  ...NO_CLEANUP,
  simplify: EDIT_FIT_MM,
  curves: true,
  neverInward: true,
};

export function outlinesBlock(
  outlines: readonly (readonly MeshOutlinePoint[])[] | undefined
): MeshOutlineBlock | null {
  if (!outlines) return 'pending';
  return outlines.filter((ring) => ring.length >= 3).length === 1 ? null : 'parts';
}

export function meshOutlineBlock(asset: MeshAssetEntry | undefined): MeshOutlineBlock | null {
  return outlinesBlock(meshAssetOutlines(asset));
}

/**
 * The STL imprint as a path pocket with the same id, place, turn, depth, fit,
 * label and groups. The path is the silhouette seen from above, fitted with
 * curves for editing, so a 3D model loses its relief.
 */
export function meshAsPathCutout(
  cutout: Cutout,
  asset: MeshAssetEntry | undefined
): Result<Cutout, MeshOutlineFailure> {
  if (cutout.shape !== 'mesh' || cutout.meshId === undefined) return err('notImprint');
  const block = meshOutlineBlock(asset);
  if (block !== null) return err(block);
  const [ring] = meshOutlineRings(cutout, asset);
  const outline = ring.map(([x, y]) => ({ x, y }));
  const cleaned = cleanOutline({ outline, holes: [] }, OUTLINE_FIT);
  if (!cleaned || !cutsAsDrawn([cleaned.path])) return err('fit');
  const { meshId: _meshId, ...rest } = cutout;
  return ok({ ...rest, shape: 'path', ...storedPatch(cleaned, cutout.rotation) });
}
