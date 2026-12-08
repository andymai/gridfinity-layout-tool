import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import {
  cleanOutline,
  EDIT_FIT_MM,
  NO_CLEANUP,
  type CleanupSettings,
} from '@/shared/outlineCleanup';
import { meshOutlineRings } from '@/shared/utils/cutoutOutline';
import { storedPatch } from '../components/OutlineCleanup/cleanupFrame';
import { cutsAsDrawn } from '../components/panel/CutoutsSection/handlers/pathRings';
import type { Cutout } from '../types';

// Held outside the silhouette, so the pocket never gets tighter than the imprint's own clearance.
const OUTLINE_FIT: CleanupSettings = {
  ...NO_CLEANUP,
  simplify: EDIT_FIT_MM,
  curves: true,
  neverInward: true,
};

/**
 * Why an STL imprint cannot become an outline before a fit is tried: its mesh
 * file has not arrived, or its silhouette is in more than one part, which one
 * path cannot hold. Null when the fit can be tried.
 */
export type MeshOutlineBlock = 'pending' | 'parts';

export function meshOutlineBlock(asset: MeshAssetEntry | undefined): MeshOutlineBlock | null {
  const outlines = meshAssetOutlines(asset);
  if (!outlines) return 'pending';
  return outlines.filter((ring) => ring.length >= 3).length === 1 ? null : 'parts';
}

/**
 * The STL imprint as a path pocket with the same id, place, turn, depth, fit,
 * label and groups. The path is the silhouette seen from above, fitted with
 * curves for editing, so a 3D model loses its relief. Null when the imprint is
 * blocked or the fitted outline would not cut as drawn.
 */
export function meshAsPathCutout(cutout: Cutout, asset: MeshAssetEntry | undefined): Cutout | null {
  if (cutout.shape !== 'mesh' || meshOutlineBlock(asset) !== null) return null;
  const [ring] = meshOutlineRings(cutout, asset);
  const outline = ring.map(([x, y]) => ({ x, y }));
  const cleaned = cleanOutline({ outline, holes: [] }, OUTLINE_FIT);
  if (!cleaned || !cutsAsDrawn([cleaned.path])) return null;
  const { meshId: _meshId, ...rest } = cutout;
  return { ...rest, shape: 'path', ...storedPatch(cleaned, cutout.rotation) };
}
