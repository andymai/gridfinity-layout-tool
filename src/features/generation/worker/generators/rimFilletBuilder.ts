import {
  edgeFinder,
  fillet,
  getBounds,
  getCurveType,
  getKernelCapabilities,
  isOk,
  simplify,
  unwrap,
} from 'brepjs';
import type { Edge, Shape3D, ValidSolid } from 'brepjs';
import { copyFaceOrigins } from './pipeline/collectOrigins';
import type { BinDimensions } from './pipeline/types';
import type { BinParams } from '@/shared/types/bin';
import { effectiveRimFilletRadius } from '@/shared/utils/rimFillet';

/**
 * Round the uninterrupted shell before lowering dividers for spanning labels.
 * Those clearance cuts leave tiny edges at the rim that cannot carry the
 * requested radius. Labels are added later, keeping their retaining rails sharp.
 * Consumes the input only when it returns a replacement.
 */
export function roundTopRim(solid: Shape3D, params: BinParams, dim: BinDimensions): Shape3D {
  const radius = effectiveRimFilletRadius(params);
  if (dim.isTile || radius <= 0) return solid;
  if (getKernelCapabilities().tessellationModel === 'build-time') {
    throw new Error('Top rim fillets require the exact geometry preview.');
  }
  const z = dim.wallTopZ - dim.baseOffsetZ;
  const edges = rimEdges(solid, z, dim);
  try {
    if (edges.length === 0) throw new Error('No top rim edges found for filleting.');
    const first = fillet(solid as ValidSolid, edges, radius);
    const rounded = isOk(first) ? first.value : roundMerged(solid, z, radius, dim);
    if (rounded === null) return unwrap(first);
    solid.delete();
    return rounded;
  } finally {
    for (const edge of edges) edge.delete();
  }
}

function rimEdges(solid: Shape3D, z: number, dim: BinDimensions): Edge[] {
  const epsilon = 0.0001;
  return edgeFinder()
    .when((edge) => {
      const b = getBounds(edge);
      if (Math.abs(b.zMin - z) > epsilon || Math.abs(b.zMax - z) > epsilon) return false;
      if (dim.compartmentsBakedIntoShell) return true;
      // Straight divider edges merely end at the cavity envelope. A rim edge
      // lies wholly in the wall band; curved edges connect its corner segments.
      if (getCurveType(edge) !== 'LINE') return true;
      return (
        b.xMax <= dim.innerOffsetX - dim.innerW / 2 + epsilon ||
        b.xMin >= dim.innerOffsetX + dim.innerW / 2 - epsilon ||
        b.yMax <= dim.innerOffsetY - dim.innerD / 2 + epsilon ||
        b.yMin >= dim.innerOffsetY + dim.innerD / 2 - epsilon
      );
    })
    .findAll(solid);
}

/**
 * An interior fillet's fuse and its doorway trim leave seams between coplanar
 * faces on the rim plane, and OCCT can fail to round across them
 * (FILLET_FAILED). Merging those faces first leaves only real edges.
 * `simplify` keeps no face history, so the colour origins go back by face
 * hash. It runs only after the plain fillet fails, so a bin that rounds
 * without it keeps its exact mesh. Null when the merged solid fails too.
 */
function roundMerged(
  solid: Shape3D,
  z: number,
  radius: number,
  dim: BinDimensions
): Shape3D | null {
  const merged = simplify(solid);
  if (!isOk(merged)) return null;
  const shape = merged.value;
  copyFaceOrigins(shape, [solid]);
  const edges = rimEdges(shape, z, dim);
  try {
    const rounded = fillet(shape as ValidSolid, edges, radius);
    return isOk(rounded) ? rounded.value : null;
  } finally {
    for (const edge of edges) edge.delete();
    shape.delete();
  }
}
