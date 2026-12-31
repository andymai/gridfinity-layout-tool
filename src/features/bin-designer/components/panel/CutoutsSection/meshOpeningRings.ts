import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAssetEntry, MeshOutlinePoint } from '@/shared/generation/meshAsset';
import { meshAssetOutlines } from '@/shared/generation/meshOutlines';
import {
  DILATION_SIMPLIFY_MM,
  openingLevels,
  type ToolShape,
} from '@/shared/generation/meshSection';
import { meshToolShape } from '@/shared/generation/meshToolShapeCache';
import { simplifyRdp } from '@/shared/scanTrace/simplify';
import { seatedDepthMm } from '@/shared/utils/cutoutDepth';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { clearedProfile } from '@/shared/utils/cutoutFit';
import { meshOutlineRings, type OutlineRing } from '@/shared/utils/cutoutOutline';
import { unionRings } from './roundDilation';

/** How deep the worker cuts a mesh imprint: as far as the solid under the fill top reaches. */
export function meshCutDepth(c: Cutout, frame: CutoutDepthFrame): number {
  return Math.min(Math.max(0, seatedDepthMm(c, c.cutDepth, frame)), frame.solidTopMm);
}

/** Sections by tool, then by depth and clearance: a drag only moves them. */
const sections = new WeakMap<ToolShape, Map<string, MeshOutlinePoint[][] | null>>();

type Ring = MeshOutlinePoint[];

/** Pairwise, so each union meets only the boundary still standing rather than every copy's. */
function unionOfCopies(rings: Ring[]): Ring[] | null {
  if (rings.length < 2) return unionRings(rings);
  let parts = rings.map((ring) => [ring]);
  while (parts.length > 1) {
    const next: Ring[][] = [];
    for (let i = 0; i < parts.length; i += 2) {
      const pair = i + 1 < parts.length ? unionRings([...parts[i], ...parts[i + 1]]) : parts[i];
      if (!pair) return unionRings(rings);
      next.push(pair);
    }
    parts = next;
  }
  return parts[0] ?? null;
}

/**
 * The worker's grown tool where it crosses the surface: every copy's section,
 * moved as the copy is. The copies are simplified as the worker decimates
 * them, which also keeps a scanned tool's union quick.
 */
function grownSection(tool: ToolShape, cutDepth: number, clearance: number) {
  const levels = openingLevels(tool, cutDepth, clearance);
  if (!levels) return null;
  const tolerance = Math.min(DILATION_SIMPLIFY_MM, clearance / 4);
  const rings = levels.flatMap(({ loops, shifts }) => {
    const exact = loops.map((loop) => loop.map(([x, y]) => ({ x, y })));
    const coarse = exact.map((loop) => simplifyRdp(loop, tolerance));
    return shifts.flatMap(([dx, dy]) =>
      (dx === 0 && dy === 0 ? exact : coarse).map((loop) =>
        loop.map((p) => ({ x: p.x + dx, y: p.y + dy }))
      )
    );
  });
  const union = unionOfCopies(rings);
  return union && union.length > 0 ? union : null;
}

function sectionOf(tool: ToolShape, cutDepth: number, clearance: number) {
  const bySetting = sections.get(tool) ?? new Map<string, MeshOutlinePoint[][] | null>();
  sections.set(tool, bySetting);
  const key = `${cutDepth}:${clearance}`;
  if (!bySetting.has(key)) bySetting.set(key, grownSection(tool, cutDepth, clearance));
  return bySetting.get(key) ?? null;
}

/** Where a mesh imprint opens in the surface, in the asset's own frame. */
export interface MeshOpening {
  readonly rings: MeshOutlinePoint[][];
  /** Round growth still owed to the clearance: none once the tool's sections carry it. */
  readonly pad: number;
  /** Read from the tool's own sections, so it can differ from the silhouette. */
  readonly sliced: boolean;
}

/**
 * The outline a mesh imprint opens in the surface, before the entry edge grows
 * it round. A pocket that stops below its tool's top shoulder opens where the
 * worker's grown tool crosses the surface, which can be narrower than the
 * silhouette. The silhouette, still owed its clearance, stands in until the
 * tool is decoded on this thread, and undefined means neither is here yet.
 */
export function meshOpeningRings(
  asset: MeshAssetEntry | undefined,
  cutDepth: number,
  clearance: number
): MeshOpening | undefined {
  const tool = meshToolShape(asset);
  const section = tool ? sectionOf(tool, cutDepth, clearance) : null;
  if (section) return { rings: section, pad: 0, sliced: true };
  const silhouette = meshAssetOutlines(asset);
  return silhouette && { rings: silhouette, pad: clearance, sliced: false };
}

/**
 * A mesh imprint's rings on the board, and the round growth its clearance
 * still adds: the outline it opens at its cut depth when the depth frame is
 * known, else its silhouette.
 */
export function placedMeshRings(
  c: Cutout,
  asset: MeshAssetEntry | undefined,
  frame?: CutoutDepthFrame
): { readonly rings: OutlineRing[]; readonly pad: number } {
  const { clearance } = clearedProfile(c);
  const opening = frame ? meshOpeningRings(asset, meshCutDepth(c, frame), clearance) : undefined;
  return {
    rings: meshOutlineRings(c, asset, opening?.rings),
    pad: opening?.pad ?? clearance,
  };
}
