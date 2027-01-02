import {
  clone,
  curveLength,
  curvePointAt,
  edgeFinder,
  fillet,
  getBounds,
  getCurveType,
  getEdges,
  getFaces,
  getKernelCapabilities,
  getWires,
  isOk,
  measureVolume,
  mesh,
  simplify,
  unwrap,
} from 'brepjs';
import type { Edge, Shape3D, ValidSolid, Vec3 } from 'brepjs';
import { EDGE_TOL_MM } from '@/features/generation/worker/generators/interiorFilletGeometry';
import { copyFaceOrigins } from './pipeline/collectOrigins';
import type { BinDimensions } from './pipeline/types';
import { EXPORT_ANGULAR_TOLERANCE_RAD } from '@/features/generation/worker/generators/utils/tolerances';
import { signedVolume } from '@/shared/generation/repairMeshWinding';
import type { BinParams } from '@/shared/types/bin';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { effectiveRimFilletRadius } from '@/shared/utils/rimFillet';

const RAMP_CLEARANCE_MM = 0.1;
const RADIUS_FACTORS = [1, 0.8, 0.6, 0.4, 0.2] as const;
const SQUARE_MINUS_QUARTER_CIRCLE = 1 - Math.PI / 4;
const MAX_MESH_DRIFT = 3e-4;

/**
 * Round the uninterrupted shell before lowering dividers for spanning labels.
 * Those clearance cuts leave tiny edges at the rim that cannot carry the
 * requested radius. Labels are added later, keeping their retaining rails sharp.
 * Consumes the input only when it returns a replacement.
 */
export function roundTopRim(
  solid: Shape3D,
  params: BinParams,
  dim: BinDimensions,
  withRampsUnder?: (rampCeiling: number) => Shape3D | null
): Shape3D {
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
    const rounded = isOk(first)
      ? first.value
      : (roundMerged(solid, z, radius, dim) ??
        roundOverLowRamps(
          () => withRampsUnder?.(z - radius - rampClearanceMm(params)) ?? null,
          z,
          radius,
          dim
        ) ??
        roundEachLoop(solid, z, radius, dim));
    solid.delete();
    return rounded;
  } finally {
    for (const edge of edges) edge.delete();
  }
}

function rampClearanceMm(params: BinParams): number {
  const blendAboveRampMm =
    params.scoop.style === 'straight' ? interiorFilletRadiusMm(params) * Math.tan(Math.PI / 8) : 0;
  return RAMP_CLEARANCE_MM + blendAboveRampMm;
}

function roundOverLowRamps(
  buildLowered: () => Shape3D | null,
  z: number,
  radius: number,
  dim: BinDimensions
): Shape3D | null {
  let lowered: Shape3D | null = null;
  try {
    lowered = buildLowered();
    if (!lowered) return null;
    const rounded = roundMerged(lowered, z, radius, dim);
    if (rounded && isMeshTrue(meshDrift(lowered), meshDrift(rounded))) return rounded;
    rounded?.delete();
    return roundEachLoop(lowered, z, radius, dim);
  } catch {
    // The full ramps are still to hand, and the caller rounds over those.
    return null;
  } finally {
    lowered?.delete();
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

function roundEachLoop(solid: Shape3D, z: number, radius: number, dim: BinDimensions): Shape3D {
  const merged = simplify(solid);
  let shape: Shape3D = isOk(merged) ? merged.value : unwrap(clone(solid));
  copyFaceOrigins(shape, [solid]);
  const loops = rimLoops(shape, z, dim);
  let drift = meshDrift(shape);
  for (const loop of loops) {
    const edges = getEdges(shape).filter((edge) => isAmong(edge, loop));
    for (const factor of RADIUS_FACTORS) {
      const rounded = fillet(shape as ValidSolid, edges, radius * factor);
      if (!isOk(rounded)) continue;
      if (removesRound(shape, rounded.value, edges, radius * factor)) {
        const roundedDrift = meshDrift(rounded.value);
        if (isMeshTrue(drift, roundedDrift)) {
          shape.delete();
          shape = rounded.value;
          drift = roundedDrift;
          break;
        }
      }
      rounded.value.delete();
    }
  }
  return shape;
}

function rimLoops(shape: Shape3D, z: number, dim: BinDimensions): Vec3[][] {
  const rim = rimEdges(shape, z, dim).map(midpoint);
  return getFaces(shape)
    .filter((face) => {
      const b = getBounds(face);
      return Math.abs(b.zMin - z) < EDGE_TOL_MM && Math.abs(b.zMax - z) < EDGE_TOL_MM;
    })
    .flatMap((face) => getWires(face))
    .map((wire) =>
      getEdges(wire)
        .filter((edge) => isAmong(edge, rim))
        .map(midpoint)
    )
    .filter((loop) => loop.length > 0);
}

function midpoint(edge: Edge): Vec3 {
  return curvePointAt(edge, 0.5);
}

function isAmong(edge: Edge, midpoints: readonly Vec3[]): boolean {
  const [x, y, z] = midpoint(edge);
  return midpoints.some((p) => Math.hypot(p[0] - x, p[1] - y, p[2] - z) < EDGE_TOL_MM);
}

function removesRound(
  before: Shape3D,
  after: Shape3D,
  edges: readonly Edge[],
  radius: number
): boolean {
  const length = edges.reduce((sum, edge) => sum + curveLength(edge), 0);
  const expected = SQUARE_MINUS_QUARTER_CIRCLE * radius ** 2 * length;
  const removed = unwrap(measureVolume(before)) - unwrap(measureVolume(after));
  return removed >= 0.8 * expected && removed <= 1.1 * expected;
}

function isMeshTrue(driftBefore: number, driftAfter: number): boolean {
  return Math.abs(driftAfter - driftBefore) < MAX_MESH_DRIFT;
}

function meshDrift(shape: Shape3D): number {
  const volume = unwrap(measureVolume(shape));
  const { vertices, triangles } = mesh(shape, {
    tolerance: 0.01,
    angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
  });
  return signedVolume(vertices, triangles, triangles.length / 3) / volume - 1;
}
