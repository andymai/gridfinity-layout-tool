/**
 * Split bin operations — cutting, tessellating, and exporting bin pieces.
 *
 * Handles splitting a full bin solid into grid-aligned pieces via boolean
 * intersection, with split connectors.
 */

import { bodyMask, bodyOverhang } from '@/shared/utils/bodyShape';
import { box, unwrap, intersect, getBounds } from 'brepjs';
import type { BinParams, Cutout, SplitConnectorConfig } from '@/shared/types/bin';
import { plateThicknessMm } from '@/shared/types/bin';
import type { ExportFormat } from '../../bridge/types';

import { CLEARANCE } from './generatorTypes';
import { pitchFromParams } from './gridPitch';
import { generateBin } from './binOrchestrator';
import { getLastSolid, setLastSolid } from './shapeCache';
import { applySplitConnectors, computeCutFaces } from './splitConnectorBuilder';
import { maskCutFaces } from './splitMaskCutFaces';
import type { BinGeometryContext } from './splitConnectorBuilder';
import { isPartialMask, regionHasFilledCell } from '@/shared/utils/cellMask';
import { deriveDimensions } from './pipeline/context';
import { plugsInExport } from './pipeline/floorPlugs';
import { splitConnectorsSuppressedByBase } from '@/shared/generation/splitUtils';
import { EXPORT_ANGULAR_TOLERANCE_RAD } from './utils/tolerances';
import { exportPiece, assertStepExportable, tessellatePiece } from './splitPieceExport';
import type { SplitExportResult, SplitPreviewResult, SplitPieceInfo } from './splitPieceExport';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { interiorDividerTopZ, wallCutoutReaches } from './wallCutoutBuilder';
import { lowFrontReaches } from './lowFrontBuilder';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import type { WallCutoutReach } from './wallCutoutBuilder';
import type { BinDimensions } from './pipeline/types';
import {
  cutoutDepthFrame,
  cutoutDepthMode,
  floorUnderCutout,
  splitSideB,
  withResolvedCutoutDepths,
} from '@/shared/utils/cutoutDepth';
export { exportPiece, assertStepExportable, tessellatePiece } from './splitPieceExport';
export type { SplitExportResult, SplitPreviewResult, SplitPieceInfo } from './splitPieceExport';

/** Height of the cutting box used for boolean intersection (much taller than any bin) */
const CUTTING_BOX_HEIGHT = 500;

/**
 * Tolerance for "cut plane is on a cell boundary" detection (mm). The bin's
 * socket cells share walls at every gridUnit step, so a cut plane within
 * this distance of one is treated as coincident.
 */
const CELL_BOUNDARY_TOLERANCE = 0.001;

/**
 * Amount to nudge a cut plane off a coincident cell boundary (mm).
 * 0.1mm is below the visible-seam threshold for FDM prints and is well
 * above OCCT's coplanar-face tolerance, so the boolean cut sees two
 * cleanly distinct faces rather than a near-coincident pair that
 * triggers wall-dropping.
 */
const CELL_BOUNDARY_NUDGE = 0.1;

/** Total gap between the two faces of an interior cut (mm), half on each piece. */
export const SEAM_GAP = 0.1;

/**
 * Shift any cut plane that lands on a socket-cell boundary by a tiny
 * amount so it no longer coincides with the bin's internal wall plane.
 *
 * Cell boundaries (in bin-centered coords) sit at `(i - cells/2) * gridUnit`
 * for `i` in `0..cells`. For an even-numbered cell count (e.g. depth=10),
 * the natural even-split cut plane lands at exactly y=0, which is one of
 * those boundaries.
 *
 * Both pieces cut against the shifted plane, so the nudge only translates the
 * seam; it doesn't change the gap between them.
 */
export function shiftCutPlanesOffCellBoundaries(
  cutPlanes: readonly number[],
  cells: number,
  gridUnitMm: number
): number[] {
  if (!Number.isFinite(gridUnitMm) || gridUnitMm <= 0 || cells <= 0) {
    return [...cutPlanes];
  }

  const halfCells = cells / 2;
  return cutPlanes.map((plane) => {
    // Convert plane y to a fractional cell index. Integer values are on a
    // boundary; the i=0 and i=cells boundaries lie on the bin's outer wall
    // (covered by EDGE_MARGIN), so only INTERIOR integers matter.
    const cellIndex = plane / gridUnitMm + halfCells;
    const nearest = Math.round(cellIndex);
    if (nearest <= 0 || nearest >= cells) return plane;
    const distanceMm = Math.abs(cellIndex - nearest) * gridUnitMm;
    if (distanceMm < CELL_BOUNDARY_TOLERANCE) {
      return plane + CELL_BOUNDARY_NUDGE;
    }
    return plane;
  });
}

/**
 * The reach of each wall cutout, and of a low front, in the body's frame: the
 * feature stage builds the cutters around the cavity, then shifts them to it,
 * and the body is lifted onto its base after.
 */
function wallOpenings(params: BinParams, dim: BinDimensions): WallCutoutReach[] {
  // A solid body runs only the solid feature builders, so its walls stay whole.
  if (dim.solid) return [];
  const cutouts = wallCutoutReaches(
    params,
    dim.innerW,
    dim.innerD,
    dim.wallHeight,
    dim.collarHeight,
    dim.hasLip,
    interiorDividerTopZ(params, dim),
    0,
    dim.compartmentsBakedIntoShell
  );
  const lowFront = resolveLowFront(params);
  return [...cutouts, ...(lowFront ? lowFrontReaches(lowFront) : [])].map((r) => ({
    xMin: r.xMin + dim.innerOffsetX,
    xMax: r.xMax + dim.innerOffsetX,
    yMin: r.yMin + dim.innerOffsetY,
    yMax: r.yMax + dim.innerOffsetY,
    zMin: r.zMin + dim.baseOffsetZ,
  }));
}

/** Slack for the fill's bottom, which the depth frame and the worker each derive. */
const FLOOR_REACH_MARGIN_MM = 0.05;

/**
 * Whether a pocket cuts down into the floor that a floor scarf lies in. Only
 * then can a scarf stand in a pocket, and its clip is a boolean on the whole bin.
 */
function pocketReachesFloor(params: BinParams, floorThickness: number): boolean {
  if (params.cutouts.length === 0) return false;
  const resolved = withResolvedCutoutDepths(params);
  const frame = cutoutDepthFrame(resolved);
  const reaches = (c: Cutout): boolean =>
    cutoutDepthMode(c) === 'through' ||
    floorUnderCutout(c, frame) - frame.baseMm < floorThickness + FLOOR_REACH_MARGIN_MM;
  return resolved.cutouts.some((c) => reaches(c) || (c.split ? reaches(splitSideB(c)) : false));
}

/**
 * Split the bin solid into pieces via boolean intersection.
 *
 * Shared by exportSplitBin (STL output) and generateSplitPreview (mesh output).
 * Ensures the solid exists, computes cutting regions, applies connectors, and
 * returns each piece solid with positioning metadata.
 *
 * When `pieceIndices` is given, only those pieces (by col-major flat index) are
 * cut and returned; the rest are skipped before any boolean work. The full bin
 * solid is still generated (it's the input to every cut), but the per-piece
 * intersect — the dominant split cost — runs only for the requested pieces.
 */
function splitSolidIntoPieces(
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  splitConnectorConfig?: SplitConnectorConfig,
  pieceIndices?: ReadonlySet<number>
): SplitPieceInfo[] {
  // Cut planes are vertical, but a slanted body crosses them at an angle, so
  // the connectors would land off their faces.
  if (resolveSlant(params)) throw new Error('A slanted bin cannot be split');
  generateBin(params, undefined, true);

  const bodySolid = getLastSolid();
  if (!bodySolid) {
    throw new Error('Failed to generate solid for splitting');
  }

  // Per-axis pitch: X scales width / vertical cut planes, Y scales depth /
  // horizontal cut planes. Equal for a square grid.
  const { x: gridUnitMmX, y: gridUnitMmY } = pitchFromParams(params);
  const outerW = params.width * gridUnitMmX - CLEARANCE;
  const outerD = params.depth * gridUnitMmY - CLEARANCE;

  // Lightweight bins have no solid floor for the 45° floor scarf to bite into —
  // cut planes are shifted mid-cell, landing over the hollow cup recesses, so the
  // scarf loft has little/no material (fragmented, weak, or a failed loft). Force
  // the floor scarf off and keep wall "key" connectors (those sit in the solid
  // walls and are unaffected).
  const rawConnectorConfig = splitConnectorConfig ?? params.splitConnectors;
  // A spacer has no floor whatsoever, so it needs the same treatment as lite.
  // Only the BASE rule applies here — an explicit `splitConnectorConfig` from
  // the caller must still be able to turn connectors on, so this must not also
  // consult the persisted `params.splitConnectors` flag it overrides.
  const connectorConfig =
    rawConnectorConfig && splitConnectorsSuppressedByBase(params.base)
      ? { ...rawConnectorConfig, enabled: false }
      : rawConnectorConfig;

  const splitDims = deriveDimensions(params, true);
  const scarfNeedsClip = pocketReachesFloor(params, plateThicknessMm(params.wallThickness));
  const totalHeight = splitDims.totalHeight;
  const wallHeight = splitDims.wallHeight;
  const floorZ = splitDims.baseOffsetZ;
  const wallTopZ = splitDims.wallTopZ;
  // Z extent a split piece of the body should retain. The body spans 0..wallTopZ,
  // which equals `totalHeight` plus the collar for socketed and flat bases,
  // EXCEEDS it for a tray bottom (the skirt adds depth below the floor), and is
  // far SHORTER for a base-only bin, whose wall is zero and whose body is the
  // feet plus a `wallThickness` floor slab. Taking the lower of the two measures
  // the base-only bin against its real body while leaving every other base on
  // the exact threshold it had.
  const expectedBodyZ = Math.min(totalHeight + splitDims.collarHeight, wallTopZ);

  // Wall cutouts eat down from the rim through the collar and up to the
  // interior height, so a split piece whose only surviving perimeter wall
  // carries a deep cutout is legitimately shorter than the full body. Drop the
  // loss threshold by the deepest a wall cutout can reach so those pieces
  // export instead of tripping the coplanar-loss guard.
  const maxWallCutoutDropMm = params.walls.enabled
    ? Math.max(0, wallHeight - plateThicknessMm(params.wallThickness)) + splitDims.collarHeight
    : 0;
  // A piece can hold the low wall of a low front and none of its slope.
  const lowFront = resolveLowFront(params);
  const lowFrontDropMm = lowFront ? lowFront.wallTopZ - lowFront.sillZ : 0;
  const lossFloorZ = Math.max(0, expectedBodyZ - Math.max(maxWallCutoutDropMm, lowFrontDropMm));
  const openings = wallOpenings(params, splitDims);

  // An overhang grows the outer body past the nominal grid footprint, and the
  // outermost cutting boxes must track it.
  const overhang = bodyOverhang(params);

  // A cut plane on a socket-cell boundary (depth=10 split 5+5 cuts at y=0, the
  // wall shared by two cells) puts a cut face within 0.01mm of that wall, where
  // OCCT treats the faces as coplanar and drops walls (a piece lost ~22mm of
  // body Z). Moving the plane itself off the boundary clears both faces.
  const adjustedCutPlanesX = shiftCutPlanesOffCellBoundaries(cutPlanesX, params.width, gridUnitMmX);
  const adjustedCutPlanesY = shiftCutPlanesOffCellBoundaries(cutPlanesY, params.depth, gridUnitMmY);

  // The outermost cutting boxes must reach the overhung body edges (resolved
  // above) or the boolean intersect clips the overhang off. The body
  // spans [-outerW/2 - left, outerW/2 + right] and [-outerD/2 - front,
  // outerD/2 + back].
  // Boundary arrays: [left edge, ...cut planes, right edge]
  const xBounds = [-outerW / 2 - overhang.left, ...adjustedCutPlanesX, outerW / 2 + overhang.right];
  const yBounds = [-outerD / 2 - overhang.front, ...adjustedCutPlanesY, outerD / 2 + overhang.back];

  // Outer edges of the cutting box are expanded by this margin to avoid
  // coplanar faces with bin geometry, which cause OCCT booleans to
  // silently drop outer walls.
  const EDGE_MARGIN = 1;

  // Interior cut faces stand back from their plane so a cut foot assembles
  // under its nominal size instead of over it. Half the gap per face must stay
  // below CELL_BOUNDARY_NUDGE, or a nudged plane's face lands back on the cell
  // wall it was moved off.
  const interiorMargin = -SEAM_GAP / 2;

  const numCols = xBounds.length - 1;
  const numRows = yBounds.length - 1;

  // The grid is planned off the bin's width and depth, not its shape, so a
  // custom shape can leave a piece over none of its cells (painted short of an
  // edge, or the notch of an L cut both ways). Past the cells there is only a
  // concave corner's rounding, a sliver nobody could print alone. The body
  // stands CLEARANCE / 2 inside every cell edge and the cut planes sit 0.1mm off
  // cell boundaries, so reaching a cell by less than that reaches none of it.
  const footprint = bodyMask(params) ?? null;
  const halfSpanX = (params.width * gridUnitMmX) / 2;
  const halfSpanY = (params.depth * gridUnitMmY) / 2;
  const reachesFootprint = (xMin: number, xMax: number, yMin: number, yMax: number): boolean =>
    footprint === null ||
    regionHasFilledCell(
      footprint,
      (xMin + CLEARANCE / 2 + halfSpanX) / gridUnitMmX,
      (yMin + CLEARANCE / 2 + halfSpanY) / gridUnitMmY,
      (xMax - CLEARANCE / 2 + halfSpanX) / gridUnitMmX,
      (yMax - CLEARANCE / 2 + halfSpanY) / gridUnitMmY
    );

  const pieces: SplitPieceInfo[] = [];

  try {
    // Validate requested indices against the col-major flat index space
    // (flatIndex = col * numRows + row), matching the pool's distributeRoundRobin.
    if (pieceIndices) {
      for (const idx of pieceIndices) {
        if (idx < 0 || idx >= numCols * numRows) {
          throw new Error(`Piece index ${idx} out of range [0, ${numCols * numRows})`);
        }
      }
    }

    for (let col = 0; col < numCols; col++) {
      for (let row = 0; row < numRows; row++) {
        // Skip the expensive boolean cut for pieces this caller didn't ask
        // for. Each pool worker only builds the pieces it will tessellate, so
        // the per-piece intersect cost (the split bottleneck) is no longer
        // duplicated across every worker.
        if (pieceIndices && !pieceIndices.has(col * numRows + row)) continue;

        const xMin = xBounds[col];
        const xMax = xBounds[col + 1];
        const yMin = yBounds[row];
        const yMax = yBounds[row + 1];
        if (!reachesFootprint(xMin, xMax, yMin, yMax)) continue;

        const pieceW = xMax - xMin;
        const pieceD = yMax - yMin;
        const centerX = (xMin + xMax) / 2;
        const centerY = (yMin + yMax) / 2;
        const colLabel = String.fromCharCode(65 + col); // A, B, C...

        const marginL = col === 0 ? EDGE_MARGIN : interiorMargin;
        const marginR = col === xBounds.length - 2 ? EDGE_MARGIN : interiorMargin;
        const marginB = row === 0 ? EDGE_MARGIN : interiorMargin;
        const marginT = row === yBounds.length - 2 ? EDGE_MARGIN : interiorMargin;
        const boxW = pieceW + marginL + marginR;
        const boxD = pieceD + marginB + marginT;
        const boxCenterX = centerX + (marginR - marginL) / 2;
        const boxCenterY = centerY + (marginT - marginB) / 2;

        const cuttingBox = box(boxW, boxD, CUTTING_BOX_HEIGHT, {
          at: [boxCenterX, boxCenterY, 0],
        });

        // intersect creates a new shape and inputs persist, so pass the solids
        // directly. Never clone-and-delete here: the Manifold kernel's clone()
        // aliases the underlying solid, so deleting the clone frees the shared
        // native object out from under later iterations.
        let piece = unwrap(intersect(bodySolid, cuttingBox));

        // Validate that the boolean intersection preserved the full geometry.
        // The Z extent comes out far shorter than the bin height in a few cases:
        // (1) on a HOLLOW bin, a piece bounded by interior cuts on all four
        // sides sits entirely inside the open cavity, so it legitimately has
        // only a floor and no walls — not a bug; (2) a wall cutout ate the top
        // off the only perimeter wall the piece kept, handled by `lossFloorZ`;
        // (3) OCCT dropped walls because a cut plane went coplanar with an
        // internal wall — a bug worth reporting. A solid bin has no cavity, so
        // case (1) can't apply to it.
        const pieceBounds = getBounds(piece);
        const actualZ = pieceBounds.zMax - pieceBounds.zMin;
        if (actualZ < lossFloorZ * 0.8) {
          piece.delete();
          cuttingBox.delete();
          const isFullyInterior = col > 0 && col < numCols - 1 && row > 0 && row < numRows - 1;
          if (isFullyInterior && !params.base.solid) {
            throw new Error(
              `Split piece ${colLabel}${row + 1} falls entirely inside this bin's open cavity, ` +
                `so it has only a ${actualZ.toFixed(1)}mm floor and no walls to print. ` +
                `Split the bin into strips (cut along one axis only) so every piece keeps a ` +
                `perimeter wall, or make it a solid bin if you need a full grid of pieces.`
            );
          }
          throw new Error(
            `Split piece ${colLabel}${row + 1} lost geometry: ` +
              `expected body Z≈${expectedBodyZ.toFixed(1)}mm, got ${actualZ.toFixed(1)}mm. ` +
              `This usually means a cut plane landed coplanar with an internal wall — please report this bug.`
          );
        }

        cuttingBox.delete();

        // Alignment connectors (floor scarf) and wall connectors are independent
        // toggles — apply when either is on; each feature self-gates inside the builder.
        if (
          connectorConfig &&
          (connectorConfig.enabled || connectorConfig.wallConnector === 'key')
        ) {
          const rectFaces = computeCutFaces(
            col,
            row,
            adjustedCutPlanesX,
            adjustedCutPlanesY,
            // True body edges (overhang-inclusive) are the outermost cut bounds,
            // so connectors land on overhung walls too.
            xBounds[0],
            xBounds[xBounds.length - 1],
            yBounds[0],
            yBounds[yBounds.length - 1],
            pieceW,
            pieceD,
            centerX,
            centerY
          );
          const planeFaces = isPartialMask(params.cellMask)
            ? maskCutFaces(rectFaces, bodyMask(params) ?? params.cellMask, {
                x: gridUnitMmX,
                y: gridUnitMmY,
              })
            : rectFaces;
          // A male face is the piece's max side, so it stood back toward min.
          // Moving each connector with its face keeps the assembled fit unchanged.
          const cutFaces = planeFaces.map((face) => ({
            ...face,
            plane: face.position,
            position: face.position + (face.isMale ? interiorMargin : -interiorMargin),
          }));
          const geometryContext: BinGeometryContext = {
            floorZ,
            wallTopZ,
            wallThickness: params.wallThickness,
            floorThickness: plateThicknessMm(params.wallThickness),
            nozzleSizeMm: connectorConfig.nozzleSizeMm,
            taper: overhang.taper,
            openings,
            ...(scarfNeedsClip ? { body: bodySolid } : {}),
          };
          piece = applySplitConnectors(piece, cutFaces, geometryContext, connectorConfig);
        }

        pieces.push({
          solid: piece,
          floorPlugs: plugsInExport.get(bodySolid) ?? [],
          label: `${colLabel}${row + 1}`,
          col: col + 1,
          row: row + 1,
          widthMm: pieceW,
          depthMm: pieceD,
          xMinFromOrigin: xMin + outerW / 2,
          yMinFromOrigin: yMin + outerD / 2,
        });
      }
    }
  } finally {
    // The pieces share faces with this solid, so tessellating them leaves it
    // with a mix of tolerances that OCCT's STL writer can refuse.
    setLastSolid(getLastSolid(), false);
  }

  return pieces;
}

/**
 * Export the cached (or regenerated) bin solid, split into pieces via boolean cuts.
 *
 * Each piece is independently written as STL (tessellated) or STEP (the exact
 * BREP solid). If a piece throws partway through, the remaining piece solids
 * are still disposed so we don't leak WASM memory.
 */
export async function exportSplitBin(
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  tolerance = 0.01,
  angularTolerance = EXPORT_ANGULAR_TOLERANCE_RAD,
  splitConnectorConfig?: SplitConnectorConfig,
  format: ExportFormat = 'stl'
): Promise<SplitExportResult> {
  assertStepExportable(params, format);
  const splitPieces = splitSolidIntoPieces(params, cutPlanesX, cutPlanesY, splitConnectorConfig);
  const pitch = pitchFromParams(params);
  const outerW = params.width * pitch.x - CLEARANCE;
  const outerD = params.depth * pitch.y - CLEARANCE;

  const pieces: SplitExportResult['pieces'] = [];
  let nextIdx = 0;
  try {
    for (; nextIdx < splitPieces.length; nextIdx++) {
      const piece = splitPieces[nextIdx];
      const written = await exportPiece(
        piece,
        params,
        outerW,
        outerD,
        tolerance,
        angularTolerance,
        format
      );
      pieces.push({ ...written, label: piece.label, col: piece.col, row: piece.row });
    }
  } finally {
    // exportPiece disposes the solid it processed (including on throw, via its
    // own try/finally). Clean up any pieces past that point that were never
    // handed off.
    for (let i = nextIdx + 1; i < splitPieces.length; i++) {
      splitPieces[i].solid.delete();
    }
  }

  return { pieces };
}

/**
 * Generate split bin piece meshes for 3D preview rendering.
 *
 * Uses the same splitting logic as exportSplitBin but produces mesh data
 * (vertices/normals/indices) instead of STL buffers, so pieces can be
 * rendered as individual Three.js meshes.
 */
export function generateSplitPreview(
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  splitConnectorConfig?: SplitConnectorConfig
): SplitPreviewResult {
  const splitPieces = splitSolidIntoPieces(params, cutPlanesX, cutPlanesY, splitConnectorConfig);
  const pitch = pitchFromParams(params);
  const outerW = params.width * pitch.x - CLEARANCE;
  const outerD = params.depth * pitch.y - CLEARANCE;

  return {
    pieces: splitPieces.map((piece) => tessellatePiece(piece, params, outerW, outerD, pitch)),
  };
}

/**
 * Generate split preview meshes for a subset of pieces.
 *
 * Each pool worker calls this with its assigned pieceIndices. The full solid
 * is regenerated per worker (each has independent WASM), but only the assigned
 * pieces are cut and tessellated — the per-piece boolean cut is the dominant
 * split cost, so skipping unassigned pieces is what makes the pool scale.
 */
export function generateSplitPreviewRange(
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  pieceIndices: readonly number[],
  splitConnectorConfig?: SplitConnectorConfig
): SplitPreviewResult {
  const splitPieces = splitSolidIntoPieces(
    params,
    cutPlanesX,
    cutPlanesY,
    splitConnectorConfig,
    new Set(pieceIndices)
  );
  const pitch = pitchFromParams(params);
  const outerW = params.width * pitch.x - CLEARANCE;
  const outerD = params.depth * pitch.y - CLEARANCE;

  // splitPieces are exactly the requested pieces (cut-skipped otherwise);
  // tessellate them all. The pool re-sorts by col/row, so order is irrelevant.
  return {
    pieces: splitPieces.map((piece) => tessellatePiece(piece, params, outerW, outerD, pitch)),
  };
}

/**
 * Export split bin pieces for a subset of piece indices.
 *
 * Same as exportSplitBin but only processes the assigned pieces, allowing
 * parallel export across multiple workers. Pieces outside `pieceIndices` are
 * always disposed (even if export throws midway through) to keep WASM
 * memory bounded.
 */
export async function exportSplitBinRange(
  params: BinParams,
  cutPlanesX: readonly number[],
  cutPlanesY: readonly number[],
  pieceIndices: readonly number[],
  tolerance = 0.01,
  angularTolerance = EXPORT_ANGULAR_TOLERANCE_RAD,
  splitConnectorConfig?: SplitConnectorConfig,
  format: ExportFormat = 'stl'
): Promise<SplitExportResult> {
  assertStepExportable(params, format);
  const splitPieces = splitSolidIntoPieces(
    params,
    cutPlanesX,
    cutPlanesY,
    splitConnectorConfig,
    new Set(pieceIndices)
  );
  const pitch = pitchFromParams(params);
  const outerW = params.width * pitch.x - CLEARANCE;
  const outerD = params.depth * pitch.y - CLEARANCE;

  // splitPieces are exactly the requested pieces — export them all.
  const pieces: SplitExportResult['pieces'] = [];
  let nextIdx = 0;
  try {
    for (; nextIdx < splitPieces.length; nextIdx++) {
      const piece = splitPieces[nextIdx];
      const written = await exportPiece(
        piece,
        params,
        outerW,
        outerD,
        tolerance,
        angularTolerance,
        format
      );
      pieces.push({ ...written, label: piece.label, col: piece.col, row: piece.row });
    }
  } finally {
    // exportPiece disposes the solid it processed (including on throw).
    // Dispose any pieces past that point that were never handed off.
    for (let i = nextIdx + 1; i < splitPieces.length; i++) {
      splitPieces[i].solid.delete();
    }
  }

  return { pieces };
}
