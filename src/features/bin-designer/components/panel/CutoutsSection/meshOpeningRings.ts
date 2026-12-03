import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import { openingLoops, type ToolShape } from '@/shared/generation/meshSection';
import { meshToolShape } from '@/shared/generation/meshToolShapes';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { clearedProfile } from '@/shared/utils/cutoutFit';
import { meshOutlineRings, type OutlineRing } from '@/shared/utils/cutoutOutline';
import { unionRings } from './roundDilation';

/** How deep the worker cuts a mesh imprint: into the base as well as the fill. */
export function meshCutDepth(c: Cutout, frame: CutoutDepthFrame): number {
  return Math.min(Math.max(0, c.cutDepth), frame.fillDepthMm + frame.baseMm);
}

/** Sections by tool, then by depth and clearance: a drag only moves them. */
const sections = new WeakMap<ToolShape, Map<string, MeshOutlinePoint[][] | null>>();

function sectionOf(tool: ToolShape, cutDepth: number, clearance: number) {
  const bySetting = sections.get(tool) ?? new Map<string, MeshOutlinePoint[][] | null>();
  sections.set(tool, bySetting);
  const key = `${cutDepth}:${clearance}`;
  if (!bySetting.has(key)) {
    const loops = openingLoops(tool, cutDepth, clearance);
    const rings = loops && unionRings(loops.map((loop) => loop.map(([x, y]) => ({ x, y }))));
    bySetting.set(key, rings && rings.length > 0 ? rings : null);
  }
  return bySetting.get(key) ?? null;
}

/**
 * The outline a mesh imprint opens in the surface, in the asset's own frame,
 * before the clearance and the entry edge grow it round. A pocket that stops
 * below its tool's top shoulder opens where the tool crosses the surface, which
 * can be narrower than the silhouette. The silhouette stands in until the tool
 * is decoded on this thread, and undefined means neither is here yet.
 */
export function meshOpeningRings(
  asset: MeshAssetEntry | undefined,
  cutDepth: number,
  clearance: number
): MeshOutlinePoint[][] | undefined {
  const tool = meshToolShape(asset);
  return (tool && sectionOf(tool, cutDepth, clearance)) ?? meshAssetOutlines(asset);
}

/**
 * A mesh imprint's rings on the board: the outline it opens at its cut depth
 * when the depth frame is known, else its silhouette.
 */
export function placedMeshRings(
  c: Cutout,
  asset: MeshAssetEntry | undefined,
  frame?: CutoutDepthFrame
): OutlineRing[] {
  const opening = frame
    ? meshOpeningRings(asset, meshCutDepth(c, frame), clearedProfile(c).clearance)
    : undefined;
  return meshOutlineRings(c, asset, opening);
}
