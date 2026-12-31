/**
 * Direct mesh generation for Gridfinity bins (instant draft preview).
 *
 * Emits bin geometry procedurally — vertices and triangles computed
 * mathematically — without the brepjs B-rep kernel (solid modelling, boolean
 * fuse/cut, tessellation). This is the bin-side counterpart to
 * `baseplateDirectMesh.ts`: it runs synchronously on the main thread so the
 * designer can paint a draft in <50ms while the worker computes the exact
 * B-rep mesh that replaces it. The export path is untouched (full B-rep).
 *
 * Scope (first slice): the common rectangular bin — hollow body, optional
 * stacking lip, and the per-cell tapered gridfinity feet. Anything the
 * procedural path can't render faithfully (compartments, scoops, label tabs,
 * wall cutouts, handles, cutouts, inserts, wall patterns, lids, custom masks,
 * overhang, magnet/screw holes, non-standard base/body styles) forces a
 * fallback via `canBinUseDirectMesh` — a draft that silently dropped a visible
 * feature would be a regression, so the gate is an allowlist.
 *
 * Coordinate system (matches the exact mesh after `translateStage`):
 * - Z=0: foot underside (absolute bottom).
 * - Z=socketHeight: foot top / socket interface (mates with the body).
 * - Z=socketHeight + resolveBinFloorMm: interior cavity floor.
 * - Z=totalHeight (= socketHeight + wallHeight): body wall top.
 * - With a lip: the outer wall extends to totalHeight + LIP_HEIGHT.
 * - XY centered at the origin; per-cell feet are CLEARANCE smaller than the
 *   nominal cell so they seat in a baseplate pocket.
 */

import type { BinParams } from '@/shared/types/bin';
import { isUndersideRelief, MAX_PLATE_THICKNESS_MM } from '@/shared/types/bin';
import { CONSTRAINTS } from '@/core/constants';
import { isPartialMask } from '@/shared/utils/cellMask';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import type { MeshData } from '../../bridge/types';
import type { ProgressFn } from './meshUtils';
import { MeshBuilder, CORNER_SEGMENTS } from './directMeshBuilder';
import { roundedRectPoints } from './directMeshShapes';
import { addOuterWalls } from './directMeshWalls';
import { creaseEdges } from './utils/creaseEdges';
import { forEachSocketCell, resolveSocketCellPlan } from '@/shared/generation/socketCellPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { resolveFloorTexture } from '@/shared/utils/textureShape';
import { resolveWallTexture } from '@/shared/utils/wallTexturePlan';
import { resolveLipNotches } from '@/shared/utils/lipNotchPlan';
import {
  SIZE,
  HEIGHT_UNIT,
  CLEARANCE,
  BOX_CORNER_RADIUS,
  footCornerRadius,
  socketHeightMm,
  footProfileFor,
  LIP_HEIGHT,
  LIP_TAPER_WIDTH,
} from './generatorConstants';

type Pt = readonly [number, number];

/** Smallest ring half-dimension we keep; below this the rounded-rect sampler
 *  collapses to sharp corners and the top/bottom rings stop matching. */
const MIN_RING_DIM = 0.5;

function abortIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Generation cancelled');
}

/**
 * Tapered tube between an upper ring (`topPts` @ `zTop`) and a lower ring
 * (`botPts` @ `zBot`). The two rings must have the same vertex count. `outward`
 * selects the winding so face normals point away from (`cx`,`cy`) for exterior
 * walls/feet, or toward the axis for interior cavity/lip walls. Ring vertices
 * are shared across adjacent quads so `computeVertexNormals` smooths the rounded
 * corners while the crease threshold keeps arc→flat transitions crisp.
 */
function addTaperedTube(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  topPts: readonly Pt[],
  botPts: readonly Pt[],
  zTop: number,
  zBot: number,
  outward: boolean
): void {
  const n = topPts.length;
  const topRing = new Array<number>(n);
  const botRing = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    topRing[i] = mb.pushVertex(topPts[i][0] + cx, topPts[i][1] + cy, zTop, 0, 0, 0);
    botRing[i] = mb.pushVertex(botPts[i][0] + cx, botPts[i][1] + cy, zBot, 0, 0, 0);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (outward) {
      mb.pushQuad(topRing[j], topRing[i], botRing[i], botRing[j]);
    } else {
      mb.pushQuad(topRing[i], topRing[j], botRing[j], botRing[i]);
    }
  }
}

/** Solid disc/cap over one ring at height `z`, facing +Z (`faceUp`) or −Z. */
function addSolidCap(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  pts: readonly Pt[],
  z: number,
  faceUp: boolean
): void {
  const nz = faceUp ? 1 : -1;
  const center = mb.pushVertex(cx, cy, z, 0, 0, nz);
  const verts = pts.map((p) => mb.pushVertex(p[0] + cx, p[1] + cy, z, 0, 0, nz));
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (faceUp) mb.pushTriangle(center, verts[i], verts[j]);
    else mb.pushTriangle(center, verts[j], verts[i]);
  }
}

/**
 * Flat annulus between an outer ring and an inner ring at the same height `z`.
 * Both rings must share a vertex count. `faceUp` selects the normal direction.
 */
function addRingCap(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  outerPts: readonly Pt[],
  innerPts: readonly Pt[],
  z: number,
  faceUp: boolean
): void {
  const nz = faceUp ? 1 : -1;
  const n = outerPts.length;
  const outer = new Array<number>(n);
  const inner = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    outer[i] = mb.pushVertex(outerPts[i][0] + cx, outerPts[i][1] + cy, z, 0, 0, nz);
    inner[i] = mb.pushVertex(innerPts[i][0] + cx, innerPts[i][1] + cy, z, 0, 0, nz);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (faceUp) mb.pushQuad(outer[i], outer[j], inner[j], inner[i]);
    else mb.pushQuad(outer[i], inner[i], inner[j], outer[j]);
  }
}

/** Keeps the shared clamp inside the rounded-rect sampler's regime, so every
 *  ring of a foot has the same vertex count. */
function footRingRadius(cellW: number, cellD: number): number {
  return Math.max(footCornerRadius(cellW, cellD), 0.1);
}

/**
 * One gridfinity foot: its profile walked down from the cell footprint at
 * Z=socketHeight to the inset bottom ring at Z=0. Built as its own closed
 * solid; its top cap sits coincident with the body's bottom cap (an interior,
 * non-visible join) so the overlap never z-fights.
 *
 * Every breakpoint gets a ring. Lofting the footprint straight to the bottom
 * ring instead draws a plain cone — the right silhouette from across the room,
 * and the wrong part to judge a baseplate fit against.
 */
function addBaseFoot(
  mb: MeshBuilder,
  cx: number,
  cy: number,
  cellW: number,
  cellD: number,
  socketHeight: number
): void {
  const cornerR = footRingRadius(cellW, cellD);
  const rings = footProfileFor(socketHeight).map(([depth, inset]) => ({
    z: socketHeight - depth,
    pts: roundedRectPoints(
      Math.max(cellW - 2 * inset, MIN_RING_DIM),
      Math.max(cellD - 2 * inset, MIN_RING_DIM),
      Math.max(cornerR - inset, 0.1),
      CORNER_SEGMENTS
    ),
  }));

  for (let b = 0; b + 1 < rings.length; b++) {
    const upper = rings[b];
    const lower = rings[b + 1];
    addTaperedTube(mb, cx, cy, upper.pts, lower.pts, upper.z, lower.z, true);
  }

  const bot = rings[rings.length - 1];
  addSolidCap(mb, cx, cy, bot.pts, bot.z, false); // underside
  addSolidCap(mb, cx, cy, rings[0].pts, rings[0].z, true); // interface with body
}

interface BinBodyDims {
  readonly outerW: number;
  readonly outerD: number;
  readonly wallThickness: number;
  readonly floorThickness: number;
  readonly totalHeight: number;
  readonly socketHeight: number;
  readonly hasLip: boolean;
}

/**
 * The hollow bin body: outer walls (rising from the socket interface), a closed
 * bottom slab, the interior cavity walls + floor, and either a flat top rim
 * (no lip) or a tapered stacking-lip collar.
 */
function addBinBody(mb: MeshBuilder, dims: BinBodyDims): void {
  const { outerW, outerD, wallThickness, floorThickness, totalHeight, socketHeight, hasLip } = dims;

  const innerW = Math.max(outerW - 2 * wallThickness, MIN_RING_DIM);
  const innerD = Math.max(outerD - 2 * wallThickness, MIN_RING_DIM);
  const innerR = Math.max(BOX_CORNER_RADIUS - wallThickness, 0.1);

  const outerPts = roundedRectPoints(outerW, outerD, BOX_CORNER_RADIUS, CORNER_SEGMENTS);
  const innerPts = roundedRectPoints(innerW, innerD, innerR, CORNER_SEGMENTS);

  const zBodyBot = socketHeight;
  const zFloorTop = socketHeight + floorThickness;
  const zWallTop = totalHeight; // = socketHeight + wallHeight
  const zOuterTop = hasLip ? totalHeight + LIP_HEIGHT : zWallTop;

  // Outer wall: flush from the socket interface up to the wall top (or lip peak).
  addOuterWalls(mb, outerPts, 0, 0, zOuterTop, zBodyBot);
  // Closed underside at the socket interface (the foot top caps overlap here,
  // hidden inside the join — no visible coincident faces).
  addSolidCap(mb, 0, 0, outerPts, zBodyBot, false);
  // Interior cavity wall (vertical, inward-facing) from the floor to the rim.
  addTaperedTube(mb, 0, 0, innerPts, innerPts, zWallTop, zFloorTop, false);
  // Interior floor.
  addSolidCap(mb, 0, 0, innerPts, zFloorTop, true);

  if (!hasLip) {
    // Flat rim ring closing the wall top between the outer and inner edges.
    addRingCap(mb, 0, 0, outerPts, innerPts, zWallTop, true);
    return;
  }

  // Stacking lip: the outer face is flush (already extended to the peak). The
  // lip's inner profile starts inset by LIP_TAPER_WIDTH at the rim and tapers
  // back to flush at the peak, where it meets the outer wall in a sharp ridge.
  // The inner inset can't sit outside the cavity wall — when wallThickness
  // reaches LIP_TAPER_WIDTH (2.6mm is a valid wall option) the lip base lands
  // on the cavity edge and the overhang vanishes, so clamp to wallThickness to
  // avoid an inverted/zero-area underside ring (matches the exact path, which
  // can't overhang past its own wall either).
  const lipInnerInset = Math.max(LIP_TAPER_WIDTH, wallThickness);
  const lipBaseW = Math.max(outerW - 2 * lipInnerInset, MIN_RING_DIM);
  const lipBaseD = Math.max(outerD - 2 * lipInnerInset, MIN_RING_DIM);
  const lipBaseR = Math.max(BOX_CORNER_RADIUS - lipInnerInset, 0.1);
  const lipBasePts = roundedRectPoints(lipBaseW, lipBaseD, lipBaseR, CORNER_SEGMENTS);

  // Underside of the lip overhang: from the cavity edge (inset wallThickness)
  // inward to the lip base (inset lipInnerInset), facing down into the cavity.
  // Skipped when there's no real overhang (lip base on the cavity edge).
  if (lipInnerInset > wallThickness + 1e-3) {
    addRingCap(mb, 0, 0, innerPts, lipBasePts, zWallTop, false);
  }
  // Lip inner taper rising from the base ring to the flush peak.
  addTaperedTube(mb, 0, 0, outerPts, lipBasePts, zOuterTop, zWallTop, false);
}

/**
 * Generate bin draft mesh data procedurally, without the B-rep kernel.
 *
 * Caller must gate with {@link canBinUseDirectMesh} first; this still validates
 * and throws on degenerate input so the caller can fall back to the async path.
 */
export function generateBinDirect(
  params: BinParams,
  onProgress?: ProgressFn,
  signal?: AbortSignal
): MeshData {
  const { width, depth, height } = params;
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(depth) ||
    depth <= 0 ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    throw new Error(`Invalid bin dimensions: ${width}x${depth}x${height}`);
  }
  if (width > CONSTRAINTS.GRID_MAX || depth > CONSTRAINTS.GRID_MAX) {
    throw new Error(`Bin dimensions ${width}x${depth} exceed maximum ${CONSTRAINTS.GRID_MAX}`);
  }

  onProgress?.('base', 0);
  abortIfCancelled(signal);

  // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- legacy designs may lack gridUnitMm/heightUnitMm
  const gridUnit = params.gridUnitMm ?? SIZE;
  // Y pitch for non-square grids; equals X for a standard square grid.
  const gridUnitY = params.gridUnitMmY ?? gridUnit;
  // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- legacy designs may lack heightUnitMm
  const heightUnit = params.heightUnitMm ?? HEIGHT_UNIT;
  const totalHeight = height * heightUnit;
  const socketHeight = socketHeightMm(params.base.lowProfile);

  const mb = new MeshBuilder();

  addBinBody(mb, {
    outerW: width * gridUnit - CLEARANCE,
    outerD: depth * gridUnitY - CLEARANCE,
    wallThickness: params.wallThickness,
    floorThickness: resolveBinFloorMm(params),
    totalHeight,
    socketHeight,
    hasLip: params.base.stackingLip,
  });

  onProgress?.('base', 0.5);
  abortIfCancelled(signal);

  // Per-cell feet — the exact path's own cell walk, so foot count and placement
  // match it bit-for-bit rather than being re-derived here. Masked bins fall
  // back before reaching this point, so the mask argument is always absent.
  const pitch = { x: gridUnit, y: gridUnitY };
  forEachSocketCell(
    width,
    depth,
    undefined,
    pitch,
    resolveSocketCellPlan(
      params.base.halfSockets,
      params.base.footLatticeX,
      params.base.footLatticeY,
      undefined,
      width,
      depth
    ),
    (cell) => {
      addBaseFoot(
        mb,
        cell.centerX,
        cell.centerY,
        cell.widthUnits * gridUnit - CLEARANCE,
        cell.depthUnits * gridUnitY - CLEARANCE,
        socketHeight
      );
    },
    { x: params.fractionalEdgeX, y: params.fractionalEdgeY }
  );

  onProgress?.('base', 0.9);
  abortIfCancelled(signal);

  const built = mb.build();
  // Recover OCCT-style feature edges from the assembled mesh so the draft gets
  // the same crisp edge overlay as the BREP render (the builder omits edges).
  const result: MeshData = {
    ...built,
    edgeVertices: creaseEdges({ vertices: built.vertices, triangles: built.indices }),
  };
  onProgress?.('base', 1);
  return result;
}

/**
 * Base styles the direct path renders faithfully. magnet/screw/magnet_and_screw
 * only differ from standard by holes on the (camera-invisible) foot underside,
 * so they share the solid-foot draft; flat/weighted change the visible base.
 */
const DIRECT_MESH_BASE_STYLES: ReadonlySet<BinParams['base']['style']> = new Set([
  'standard',
  'magnet',
  'screw',
  'magnet_and_screw',
]);

/**
 * Whether `generateBinDirect` can faithfully render `params`. This is an
 * allowlist: it returns true only for the rectangular bins the direct path
 * covers (hollow body, optional lip, plain feet) and falls back for every
 * feature the procedural path does not yet emit. Erring toward fallback keeps a
 * dropped feature from ever reaching the screen — a fallback only costs the
 * instant draft, never correctness.
 */
export function canBinUseDirectMesh(params: BinParams): boolean {
  if (params.pullTab?.enabled) return false;
  if (resolveSlant(params)) return false;
  if (resolveLowFront(params)) return false;
  if (resolveFloorTexture(params) || resolveWallTexture(params)) return false;
  // The emitters read one number for the wall and the floor.
  if (params.wallThickness > MAX_PLATE_THICKNESS_MM) return false;
  // The procedural lip is one ring; it has no notches to emit.
  if (resolveLipNotches(params)) return false;
  const { base } = params;
  if (base.rimFillet && !base.stackingLip) return false;

  // Base style: magnet/screw/magnet_and_screw share the same body + feet as
  // standard — they only add holes to the foot UNDERSIDE, which the preview
  // camera never sees (and which the exact mesh fills in on the swap, exactly
  // as the baseplate draft leaves its own magnet holes for the exact pass). So
  // they ride the direct path with solid feet. `flat` (no socket — different Z
  // model) and `weighted` (internal weight cavity) genuinely differ.
  // Explicit ALLOWLIST so a future base style defaults to fallback, not to a
  // silently-wrong draft.
  if (!DIRECT_MESH_BASE_STYLES.has(base.style)) return false;
  // A spacer punches the floor through every cell — the procedural draft models a
  // solid floor, so drafting it would show a bin that isn't there.
  //
  // A base-only bin is the opposite miss: the draft extrudes a full-height
  // hollow body from `params.height`, which is inert on a tray (pinned to 1 for
  // the range validators), so it would draw a walled 7mm bin over a plate whose
  // body is a `wallThickness` slab — walls that flash up and then vanish when
  // the exact mesh lands.
  //
  // The UNDERSIDE relief is the one lite mode that rides the direct path, on the
  // same grounds as the magnet and screw styles above: it takes material only
  // from the foot underside, which the preview camera never sees, and the exact
  // mesh fills it in on the swap. Its interior floor is a standard bin's, so
  // there is nothing camera-visible left to get wrong. The interior mode is
  // exactly the case that IS visible — the cavity floor becomes the grid shape —
  // and stays on the fallback path.
  if (
    base.solid ||
    (base.lightweight && !isUndersideRelief(base)) ||
    base.spacer ||
    base.tile === true
  ) {
    return false;
  }

  // Body style: slotted/solid change the walls and floor.
  if (params.style !== 'standard') return false;

  // Interior features.
  if (params.compartments.cols !== 1 || params.compartments.rows !== 1) return false;
  if (params.scoop.enabled) return false;
  if (params.interiorFilletMm !== undefined) return false;
  if (params.label.enabled) return false;
  if (params.walls.enabled) return false;
  if (params.handles.enabled) return false;
  // slotConfig is inert unless the body style is 'slotted' (already rejected
  // above), so it needs no separate gate — and it defaults to x.enabled = true.
  if (params.inserts.length > 0) return false;
  if (params.cutouts.length > 0) return false;
  if ((params.raisedShapes?.length ?? 0) > 0) return false;
  if (params.wallPattern.enabled) return false;
  // Floor pattern perforates the cavity floor — visible straight down
  // the open top — and the feet the draft draws solid.
  if (params.floorPattern?.enabled === true) return false;
  if (params.lid.enabled) return false;
  // Slide rails are fused onto the front/back walls by the BREP pipeline;
  // the procedural emitters draw plain walls, so a draft would show a bare
  // bin and then visibly grow a track when exact generation lands.
  if (params.slide.enabled) return false;
  // Wall surface text engraves/embosses the camera-visible outer
  // walls; the procedural emitters don't render glyphs.
  const wallTexts = params.surfaceText?.walls;
  if (wallTexts && Object.values(wallTexts).some((t) => typeof t === 'string' && t.trim() !== '')) {
    return false;
  }
  if ((params.surfaceText?.floorText?.trim() ?? '') !== '') return false;

  // Exterior-wall collar raises the walls + lip above the
  // nominal height; the direct-mesh builder models a fixed wall/lip Z, so a
  // collared bin falls back to the exact BREP path that handles it.
  if ((params.extraWallHeightMm ?? 0) > 0) return false;

  // Footprint / placement modifiers.
  if (isPartialMask(params.cellMask)) return false;
  if (params.splitConnectors?.enabled) return false;
  const ov = params.overhang;
  if (ov && (ov.feet || ov.left > 0 || ov.right > 0 || ov.front > 0 || ov.back > 0)) {
    return false;
  }

  return true;
}
