/**
 * Export path for the sliding tray's companion part.
 *
 * The tray is the piece that RIDES the rail; the rail itself is fused onto the
 * bin by `slideRailsFeature`. Both are resolved from `resolveSlideGeometry`, so
 * the exported tray is dimensioned against the same track the bin carries.
 *
 * Unlike `exportLid`, the solid is not reoriented: `buildSlideTray` already
 * returns it floor-down with its underside on Z=0, which is the print
 * orientation (walls up, no overhangs, nothing to bridge).
 */

import { exportSTEP, mesh, meshEdges, getKernelCapabilities, translate } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { CombinedExportPiece, ExportFormat, SlideTrayMeshData } from '../../bridge/types';
import { buildSlideTray } from './slideRailBuilder';
import { resolveSlideGeometry, slideInputFromDims } from '@/shared/utils/slideGeometry';
import { deriveDimensions } from './pipeline/context';
import { isPartialMask } from '@/shared/utils/cellMask';
import { toIndexedMeshData, creaseEdges } from './utils';
import { EDGE_ANGULAR_TOLERANCE_RAD } from '@/shared/constants/tessellation';
import { computeTessellationTolerances, EXPORT_ANGULAR_TOLERANCE_RAD } from './utils/tolerances';
import { checkCancelled } from './meshUtils';
import { unwrapExportBlob } from './utils/exportUnwrap';
import { exportSolidToStl } from './utils/stlMeshFallback';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { exportFlatPartForBed } from './flatPartExport';

/** How much of the floor, from the bed, a tray joint needs solid. */
const JOINT_FLOOR_CHECK_MM = 0.6;

/** A tongue stays this far inside the tray's wall. */
const JOINT_WALL_MARGIN_MM = 1;

export interface SlideTrayExportResult {
  readonly data: ArrayBuffer;
  readonly fileName: string;
}

/** Resolver input for a bare `BinParams`, outside the generation pipeline. */
export function slideInputForParams(params: BinParams): ReturnType<typeof slideInputFromDims> {
  return slideInputFromDims(params, deriveDimensions(params, true), isPartialMask(params.cellMask));
}

/** True when this design produces a tray worth exporting. */
export function shouldGenerateSlideTray(params: BinParams): boolean {
  return resolveSlideGeometry(slideInputForParams(params)).tray !== null;
}

interface TraySeat {
  readonly input: ReturnType<typeof slideInputFromDims>;
  readonly tray: NonNullable<ReturnType<typeof resolveSlideGeometry>['tray']>;
  readonly dims: ReturnType<typeof deriveDimensions>;
}

function traySeat(params: BinParams): TraySeat | null {
  const dims = deriveDimensions(params, true);
  const input = slideInputFromDims(params, dims, isPartialMask(params.cellMask));
  const { tray } = resolveSlideGeometry(input);
  return tray ? { input, tray, dims } : null;
}

/**
 * The tray resting on its rail in the bin's export frame, for the STEP
 * assembly, or null when the design makes no tray. The feature runner moves
 * the rail by the cavity offsets, and the translate stage lifts the body by
 * `baseOffsetZ`, so the tray takes both, as `SlideTrayMesh` does.
 */
export function buildSeatedSlideTray(params: BinParams): Shape3D | null {
  const seat = traySeat(params);
  if (!seat) return null;
  const solid = buildSlideTray(seat.input);
  if (!solid) return null;
  const { dims, tray } = seat;
  try {
    return translate(solid, [dims.innerOffsetX, dims.innerOffsetY, dims.baseOffsetZ + tray.restZ]);
  } finally {
    solid.delete();
  }
}

/**
 * Export the companion tray, or null when the config produces none — which
 * covers every rejection the resolver can return (a solid bin, a slotted bin,
 * a custom shape, a rail with no bearing), so the caller never has to repeat
 * those checks.
 */
export async function exportSlideTray(
  params: BinParams,
  format: ExportFormat,
  tolerance = 0.01,
  angularTolerance = EXPORT_ANGULAR_TOLERANCE_RAD
): Promise<SlideTrayExportResult | null> {
  const solid = buildSlideTray(slideInputForParams(params));
  if (!solid) return null;

  const name = `gridfinity-${params.width}x${params.depth}-slide-tray`;
  try {
    if (format === 'step') {
      const blob = unwrapExportBlob(exportSTEP(solid), 'STEP');
      return { data: await blob.arrayBuffer(), fileName: `${name}.step` };
    }
    const data = await exportSolidToStl(solid, name, tolerance, angularTolerance);
    return { data, fileName: `${name}.stl` };
  } finally {
    solid.delete();
  }
}

/**
 * The tray as jointed parts for `fit`'s bed, labeled `slide-tray-part-1` and
 * so on. Null when the tray fits whole, the design makes none, or the cut
 * failed, so the caller exports the whole tray.
 */
export async function exportSlideTrayParts(
  params: BinParams,
  format: ExportFormat,
  fit: DividerBedFit,
  tolerance = 0.01,
  angularTolerance = EXPORT_ANGULAR_TOLERANCE_RAD
): Promise<CombinedExportPiece[] | null> {
  const input = slideInputForParams(params);
  const { tray } = resolveSlideGeometry(input);
  if (!tray) return null;
  const solid = buildSlideTray(input);
  if (!solid) return null;
  return exportFlatPartForBed(
    solid,
    fit,
    {
      plateZ: [0, Math.min(tray.wallMm, JOINT_FLOOR_CHECK_MM)],
      edgeInsetMm: tray.wallMm + JOINT_WALL_MARGIN_MM,
    },
    { label: 'slide-tray', format, tolerance, angularTolerance }
  );
}

/** The tray for a combined export: jointed parts for `fit`'s bed, else the whole tray. */
export async function exportSlideTrayPieces(
  params: BinParams,
  format: ExportFormat,
  tolerance?: number,
  angularTolerance?: number,
  fit?: DividerBedFit
): Promise<CombinedExportPiece[]> {
  const parts = fit
    ? await exportSlideTrayParts(params, format, fit, tolerance, angularTolerance)
    : null;
  if (parts) return parts;
  const whole = await exportSlideTray(params, format, tolerance, angularTolerance);
  return whole ? [{ data: whole.data, label: 'slide-tray' }] : [];
}

/**
 * Tessellate the tray for the 3D preview, or null when the config makes none.
 *
 * The rest position rides along so the preview can seat the tray on its rail.
 * The solid itself is built floor-down at the origin (its print orientation),
 * so placing it is the renderer's job, not the builder's.
 */
export function generateSlideTray(
  params: BinParams,
  signal?: AbortSignal
): SlideTrayMeshData | null {
  const seat = traySeat(params);
  if (!seat) return null;
  const { tray, dims } = seat;

  checkCancelled(signal);
  const solid = buildSlideTray(seat.input);
  if (!solid) return null;

  // Same WASM-heap discipline as generateLid: release the OCCT solid once
  // tessellated, or it leaks on every param change.
  try {
    checkCancelled(signal);
    const maxDimension = Math.max(tray.widthMm, tray.depthMm);
    const { tolerance, angularToleranceRad } = computeTessellationTolerances(
      false,
      true,
      maxDimension
    );
    const shapeMesh = mesh(solid, { tolerance, angularTolerance: angularToleranceRad });
    const edgeLines =
      getKernelCapabilities().tessellationModel === 'build-time'
        ? creaseEdges(shapeMesh)
        : meshEdges(solid, { tolerance, angularTolerance: EDGE_ANGULAR_TOLERANCE_RAD }).lines;
    const indexed = toIndexedMeshData(shapeMesh, edgeLines);
    return {
      vertices: indexed.vertices,
      normals: indexed.normals,
      indices: indexed.indices,
      edgeVertices: indexed.edgeVertices,
      triangleCount: indexed.triangleCount,
      restX: dims.innerOffsetX,
      restY: dims.innerOffsetY,
      restZ: tray.restZ,
    };
  } finally {
    solid.delete();
  }
}
