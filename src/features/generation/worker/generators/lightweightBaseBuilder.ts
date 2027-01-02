/**
 * Lightweight ("Gridfinity Lite") base builder.
 *
 * Replaces the solid socket feet with `wallThickness` shells so the cavity
 * floor follows the inside of the socket taper — the grid shape is exposed on
 * the interior and the bin saves filament. Built per-cell so it aligns 1:1
 * with {@link buildBaseSocket}'s feet (and therefore with the baseplate).
 *
 * Construction per cell (no `shell()` — its concave-perimeter limits and
 * face-finder fragility don't apply here): build the solid foot, then cut an
 * inner foot from it. Because the Gridfinity socket profile insets are
 * absolute (2.15mm / 2.95mm), a foot built at `(cellW - 2·wt, cellD - 2·wt)`
 * is a uniform `wt` offset of the full foot at every depth, so the cut leaves
 * walls of exactly `wallThickness`.
 *
 * Open direction:
 * - `'up'` (hollow bins): the cup opens toward the cavity. The inner foot is
 *   shifted up by `wt` so the cut leaves a `wt` bottom and pokes `wt` above
 *   the foot top — that protruding slug is reused to punch the matching
 *   opening through the body floor (see `floorOpenings`).
 * - `'down'` (solid bins): the cup opens toward the underside, closed at the
 *   top by a `wt` membrane under the solid body. No floor opening.
 * - `'through'` (spacers,): NO shift, so the uniform-`wt` offset leaves the
 *   cup open at both ends — a foot-shaped tube. Still emits the floor opening, so
 *   the body floor is punched too and the cell becomes a clean through-hole. The
 *   inter-cell webbing (each cup keeps its own `wt` wall) is what ties the feet
 *   together once the floor is gone, so a multi-cell spacer stays one solid.
 * - `'underside'` (the inverted relief): the same unshifted cut, but NO floor
 *   opening — the bin's own floor is what caps the ring, so the interior stays
 *   flat and the redundant membrane `'down'` leaves under it is never built.
 *   Offset by the design's own foot wall rather than `wt`: this ring stands on
 *   the bed and carries a bridged floor, so it must not thin out with the
 *   bin's walls. A {@link UNDERSIDE_SUPPORT_RIB_MM}
 *   cross-web is fused inside each foot, bed to floor, halving that otherwise
 *   full-cell bridge span so it prints without sagging. {@link undersideRibs}
 *   drops the ribs a half foot does not need.
 *
 * Coordinate system matches the socket: Z=0 top (mates with body), Z=-socketHeight bottom.
 */

import {
  box,
  cylinder,
  unwrap,
  fuseAll,
  cut,
  cutAll,
  fuse,
  intersect,
  clone,
  translate,
  withScope,
  getKernel,
} from 'brepjs';
import type { Shape3D, ValidSolid, DisposalScope } from 'brepjs';
import {
  SIZE,
  CLEARANCE,
  SOCKET_HEIGHT,
  MAGNET_FLOOR,
  COPLANAR_OVERLAP,
  footCornerRadius,
  footProfileFor,
  safeSectionRect,
  type TaperProfile,
} from './generatorConstants';
import {
  FOOT_HOLE_MIN_WALL_MM,
  FOOT_UNDERSIDE_INSET_MM,
} from '@/shared/printSettings/gridfinityGeometry';
import type { CellInfo } from './cellDecomposition';
import { resolvePitch, type GridUnitInput } from './gridPitch';
import { cellHostsAttachmentHoles, magnetPositionsForCell } from './baseplateMagnets';
import { buildMagnetHoleCutter } from './magnetHoleCutter';
import { outerCornerHoleFilter } from '@/shared/generation/cornerHoles';
import {
  cornerHoleCandidates,
  footHoleMouthRadius,
  keepFootHolesOffFlank,
} from '@/shared/generation/magnetPositions';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import { PLAIN_MAGNET_HOLE, magnetChamferFits } from '@/shared/generation/magnetHoleStyle';
import type { MagnetAnchor } from '@/core/types';
import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import { footingClip, type DividerFootings } from './dividerFootings';
import { undersideRibs } from '@/shared/generation/socketCellPlan';
import {
  buildSingleCellSocket,
  buildSimplifiedCellSocket,
  buildSocketTopPrism,
  forEachSocketCell,
  DEFAULT_FRACTIONAL_EDGE,
  type FractionalEdge,
  DEFAULT_SOCKET_CELL_PLAN,
  type SocketCellPlan,
} from './socketBuilder';
import { isPartialMask, isRegionFilled, type CellMask } from '@/shared/utils/cellMask';
import {
  DEFAULT_FOOT_WALL_MM,
  HOLE_PAD_MARGIN_MM,
  UNDERSIDE_SUPPORT_RIB_MM,
  plateThicknessMm,
} from '@/shared/types/bin';

/**
 * How far below a foot's top the pad clip stops following the foot. There the
 * foot is still within 0.75mm of its cell's edge, and the hole rules keep
 * every pad at least 1.8mm inside that edge.
 */
const PAD_TOP_OVERLAP_MM = 0.5;

/**
 * How near a pad's side may come to the rounded corner of its cup, inside or
 * outside the corner's arc, before the cup keeps that corner solid up to the
 * pad's top. About one extrusion line: a thinner gap does not print.
 */
const PAD_CORNER_GAP_MM = FOOT_HOLE_MIN_WALL_MM;

/**
 * A pad whose side is this near to touching the inside of an underside ring
 * meets it along a line with no area. That leaves an edge with four faces, or
 * an open one, in the mesh.
 */
const PAD_TOUCH_GAP_MM = 0.04;

/**
 * Whether a pad's bore opens with the chamfer. A pad keeps only HOLE_PAD_MARGIN_MM of
 * wall around the bore, too thin for the chamfer to open into.
 */
export function padTakesChamfer(style: MagnetHoleStyle): boolean {
  return style.chamfer && magnetChamferFits(HOLE_PAD_MARGIN_MM);
}

/** Which side of the base the lite shell opens toward — or both, for a spacer. */
export type LightweightOpenDirection = 'up' | 'down' | 'through' | 'underside';

/** Result of {@link buildLightweightBase}. */
export interface LightweightBase {
  /**
   * The shelled cups + retained magnet/screw pads, occupying the socket
   * region. Used in place of the solid base socket: deferred and fused into
   * the body last (export) or meshed alongside it (preview).
   */
  readonly base: Shape3D;
  /**
   * Tool that punches each cup's mouth through the body's solid floor so the
   * cavity sees the cup recess. `null` for `'down'` (the solid body keeps its
   * floor). Caller cuts it from the body, then deletes it.
   */
  readonly floorOpenings: Shape3D | null;
}

/**
 * Build a single magnet/screw retaining pad set for one full cell: four solid
 * bosses at the standard ±13mm corner positions, each tall enough to hold the
 * pocket plus {@link MAGNET_FLOOR}, sitting on the cup's closed end.
 *
 * Returned pads are positioned in cell-local coordinates (caller translates by
 * the cell center). Both directions anchor the pad at the foot bottom
 * (Z=-socketHeight) because the magnet/screw always enters from there — that's
 * where the drill cutters live. `'up'` (hollow) cups close at the bottom, so a
 * short `holeFloorDepth` boss sits on the closed floor; `'down'` (solid) cups
 * open at the bottom, so the pad spans the full socket depth to tie the magnet
 * boss up to the solid body above (otherwise it'd float). Either way the drill
 * intersects the pad and the pocket is cut.
 *
 * `'underside'` behaves as `'down'` does and for the same reason: its ring is
 * open at the bottom, so the pad has to reach the solid body above or it would
 * float. `'through'` never reaches here — a spacer with magnets keeps its cup
 * floors (`'up'`) precisely because a boss standing in a through-hole would have
 * nothing to attach to; see the openDir choice in `shellStage`.
 */
function buildCellPads(
  scope: DisposalScope,
  positions: ReadonlyArray<readonly [number, number]>,
  padRadiusAt: (position: readonly [number, number]) => number,
  holeFloorDepth: number,
  openDir: LightweightOpenDirection,
  socketHeight: number
): Shape3D[] {
  const padHeight = openDir === 'up' ? holeFloorDepth : socketHeight;
  return positions.map((p) =>
    translate(scope.register(cylinder(padRadiusAt(p), padHeight)), [p[0], p[1], -socketHeight])
  );
}

/**
 * Whether the pad around a hole at `[x, y]` is clipped to its cell's foot:
 * the pad reaches past the foot's flat underside, and the hole's own mouth
 * keeps FOOT_HOLE_MIN_WALL_MM inside it. A hole wider than the underside
 * allows (a 10mm magnet on a 16mm grid) keeps its whole pad, because the clip
 * would open its bore through the flank. A pad is wider than the underside's
 * corner radius, so the two axis bounds are the whole test.
 */
function padIsClipped(
  [x, y]: readonly [number, number],
  cell: CellInfo,
  holeRadius: number,
  mouthRadius: number,
  pitchX: number,
  pitchY: number
): boolean {
  const halfW = (cell.widthUnits * pitchX) / 2 - FOOT_UNDERSIDE_INSET_MM + 1e-6;
  const halfD = (cell.depthUnits * pitchY) / 2 - FOOT_UNDERSIDE_INSET_MM + 1e-6;
  const dx = Math.abs(x - cell.centerX);
  const dy = Math.abs(y - cell.centerY);
  const reach = holeRadius + HOLE_PAD_MARGIN_MM;
  const leaves = dx + reach > halfW || dy + reach > halfD;
  const wall = mouthRadius + FOOT_HOLE_MIN_WALL_MM;
  return leaves && dx + wall <= halfW && dy + wall <= halfD;
}

/** The foot of one plan cell, which holds one cup. */
interface CupCell {
  readonly centerX: number;
  readonly centerY: number;
  readonly halfW: number;
  readonly halfD: number;
}

/** A foot's inset `depth` below its top face. */
function profileInsetAt(profile: TaperProfile, depth: number): number {
  for (let i = 1; i < profile.length; i++) {
    const [d0, i0] = profile[i - 1];
    const [d1, i1] = profile[i];
    if (depth <= d1) return d1 === d0 ? i1 : i0 + ((i1 - i0) * (depth - d0)) / (d1 - d0);
  }
  return profile[profile.length - 1][1];
}

/**
 * Whether the pad at `[x, y]` comes within PAD_CORNER_GAP_MM of tangent to the
 * rounded corner of its cup, in a section of the cup at one of `insets`.
 *
 * The cup's corner and the pad's side are both rounds. Where the profile runs
 * vertical they are parallel, so near tangency they leave a sliver of cup
 * along a line, and at the pad's top face a sliver around a point.
 * Only the cup corner at the cell's own corner counts: the inner corners of a
 * half socket face the gap between half feet.
 */
function padNearsCupCorner(
  [x, y]: readonly [number, number],
  cell: CellInfo,
  cups: readonly CupCell[],
  padRadius: number,
  shellOffset: number,
  insets: readonly number[],
  pitchX: number,
  pitchY: number
): boolean {
  const sx = Math.sign(x - cell.centerX);
  const sy = Math.sign(y - cell.centerY);
  if (sx === 0 || sy === 0) return false;
  const edgeX = cell.centerX + (sx * (cell.widthUnits * pitchX - CLEARANCE)) / 2;
  const edgeY = cell.centerY + (sy * (cell.depthUnits * pitchY - CLEARANCE)) / 2;
  const cup = cups.find(
    (c) =>
      Math.abs(x - c.centerX) < c.halfW &&
      Math.abs(y - c.centerY) < c.halfD &&
      Math.abs(c.centerX + sx * c.halfW - edgeX) < 1e-6 &&
      Math.abs(c.centerY + sy * c.halfD - edgeY) < 1e-6
  );
  if (!cup) return false;
  const innerW = 2 * (cup.halfW - shellOffset);
  const innerD = 2 * (cup.halfD - shellOffset);
  const cornerR = footCornerRadius(innerW, innerD);
  // Signed toward the corner: a half socket can place its pad inward of its
  // cup's centre.
  const dx = sx * (x - cup.centerX);
  const dy = sy * (y - cup.centerY);
  return insets.some((inset) => {
    const section = safeSectionRect(innerW - 2 * inset, innerD - 2 * inset, cornerR - inset);
    const arcX = section.width / 2 - section.radius;
    const arcY = section.depth / 2 - section.radius;
    if (dx >= arcX || dy >= arcY) return false;
    const gap = Math.hypot(arcX - dx, arcY - dy) + section.radius - padRadius;
    return Math.abs(gap) < PAD_CORNER_GAP_MM;
  });
}

/**
 * The radii at which a circle around `[x, y]` touches the inside of a cup: its
 * faces in the band where they are vertical like the side of a pad, and the
 * ends of its corner rounds at the underside.
 */
function cupTouchRadii(
  [x, y]: readonly [number, number],
  cup: CupCell,
  shellOffset: number,
  profile: TaperProfile
): number[] {
  const innerW = 2 * (cup.halfW - shellOffset);
  const innerD = 2 * (cup.halfD - shellOffset);
  const cornerR = footCornerRadius(innerW, innerD);
  const sectionAt = (
    inset: number
  ): { x: number; y: number; arcX: number; arcY: number; r: number } => {
    const { width, depth, radius } = safeSectionRect(
      innerW - 2 * inset,
      innerD - 2 * inset,
      cornerR - inset
    );
    return {
      x: width / 2,
      y: depth / 2,
      arcX: width / 2 - radius,
      arcY: depth / 2 - radius,
      r: radius,
    };
  };
  const band = sectionAt(profile[1][1]);
  const underside = sectionAt(profile[profile.length - 1][1]);
  const radii: number[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const dx = sx * (x - cup.centerX);
      const dy = sy * (y - cup.centerY);
      if (Math.abs(dy) <= band.arcY) radii.push(Math.abs(band.x - dx));
      if (Math.abs(dx) <= band.arcX) radii.push(Math.abs(band.y - dy));
      const outX = band.arcX - dx;
      const outY = band.arcY - dy;
      const toArcCentre = Math.hypot(outX, outY);
      if (outX >= 0 && outY >= 0) radii.push(toArcCentre + band.r);
      if (outX <= 0 && outY <= 0) radii.push(Math.abs(toArcCentre - band.r));
      radii.push(Math.hypot(underside.x - dx, underside.arcY - dy));
      radii.push(Math.hypot(underside.arcX - dx, underside.y - dy));
    }
  }
  return radii;
}

/**
 * Build the lightweight base for a bin footprint.
 *
 * @param withMagnet Retain magnet pads (pocket = magnetDepth + MAGNET_FLOOR).
 * @param withScrew  Retain screw pads (through pocket).
 * @param openDir    `'up'` for hollow bins (cavity side), `'down'` for solid
 *   bins, `'underside'` for the inverted relief, `'through'` for a spacer.
 * @param forExport  Full 5-section foot profile when true; simplified for preview.
 * @param footings   What a foot keeps solid, so that a divider across it rests
 *   on material instead of bridging the cup.
 */
export function buildLightweightBase(
  gridW: number,
  gridD: number,
  wallThickness: number,
  withMagnet: boolean,
  withScrew: boolean,
  magnetRadius: number,
  magnetDepth: number,
  screwRadius: number,
  openDir: LightweightOpenDirection,
  forExport = false,
  plan: SocketCellPlan = DEFAULT_SOCKET_CELL_PLAN,
  gridUnitMm: GridUnitInput = SIZE,
  cellMask?: CellMask,
  footings?: DividerFootings | null,
  fractionalEdge: FractionalEdge = DEFAULT_FRACTIONAL_EDGE,
  anchor: MagnetAnchor = DEFAULT_MAGNET_ANCHOR,
  /**
   * Body floor thickness (mm); defaults to `wallThickness`.
   *
   * Only the floor OPENING reads it. The cup's own wall stays `wallThickness`:
   * the opening tool has to reach the floor's top face to break through, and
   * that face is the floor's, not the wall's.
   */
  floorThickness?: number,
  holeStyle: MagnetHoleStyle = PLAIN_MAGNET_HOLE,
  socketHeight: number = SOCKET_HEIGHT,
  cornersOnly = false,
  /** Wall of the `'underside'` ring (mm). The other directions read `wallThickness`. */
  footWall: number = DEFAULT_FOOT_WALL_MM
): LightweightBase {
  const usingMask = isPartialMask(cellMask);
  // Per-axis pitch: unitX scales width/columns, unitY scales depth/rows.
  const { x: unitX, y: unitY } = resolvePitch(gridUnitMm);
  const cellInMask = (
    centerX: number,
    centerY: number,
    wUnits: number,
    dUnits: number
  ): boolean => {
    if (!usingMask) return true;
    const totalW_mm = gridW * unitX;
    const totalD_mm = gridD * unitY;
    const leftUnit = (centerX + totalW_mm / 2 - (wUnits * unitX) / 2) / unitX;
    const bottomUnit = (centerY + totalD_mm / 2 - (dUnits * unitY) / 2) / unitY;
    return isRegionFilled(cellMask, leftUnit, bottomUnit, wUnits, dUnits);
  };

  // How far the cut holds back from each foot's outer face. The socket
  // profile's insets are absolute, so an inner foot built at `cell - 2*offset`
  // is a uniform `offset` wall at EVERY depth — which is what lets the underside
  // relief take a wider border than the wall without any risk of breaching the
  // baseplate-mating taper. A straight prism would have to clear
  // SOCKET_TAPER_WIDTH before it left any wall at all.
  const shellOffset = openDir === 'underside' ? footWall : wallThickness;
  const plateMm = plateThicknessMm(wallThickness);
  // Vertical shift applied to the inner-foot cut tool. Positive opens the top
  // (cavity side); negative opens the bottom (underside); zero opens both, since
  // the inner foot is a uniform lateral offset at every depth.
  //
  // `'underside'` shares the zero shift with `'through'` and differs only in
  // what caps the result: the spacer punches the floor open over the mouth, the
  // relief leaves it solid. Cutting to exactly Z=0 rather than stopping a wall
  // short of it is the whole saving — a membrane there would sit under a floor
  // that is already solid, costing `wallThickness` of slab across the footprint
  // for nothing (it does not even shorten the bridge above it).
  const zShift =
    openDir === 'through' || openDir === 'underside' ? 0 : openDir === 'up' ? plateMm : -plateMm;
  // Both open-top directions punch the body floor over the cup mouth.
  const opensUpward = openDir === 'up' || openDir === 'through';

  return withScope((scope: DisposalScope): LightweightBase => {
    // Reaches the FLOOR top, not the wall's: it clips the opening tools, so a
    // clip that stopped short would truncate them inside the floor and re-seal
    // every cup it was only meant to narrow.
    const keepFootings =
      footings &&
      footingClip(
        scope,
        footings,
        -socketHeight - 1,
        socketHeight + (floorThickness ?? plateMm) + 2
      );
    const withFootings = (tool: Shape3D): Shape3D => {
      if (!keepFootings) return tool;
      const kept = keepFootings(tool);
      if (kept !== tool) tool.delete();
      return kept;
    };

    const buildFoot = (w: number, d: number): Shape3D =>
      forExport
        ? buildSingleCellSocket(w, d, socketHeight)
        : buildSimplifiedCellSocket(w, d, socketHeight);

    const holeRadius = Math.max(withMagnet ? magnetRadius : 0, withScrew ? screwRadius : 0);
    const chamfer = padTakesChamfer(holeStyle);
    const padSites: Array<{ cell: CellInfo; positions: Array<[number, number]> }> = [];
    const mouth = footHoleMouthRadius(
      withMagnet ? magnetRadius : 0,
      withScrew ? screwRadius : 0,
      withMagnet && chamfer
    );
    // brepkit cannot intersect a pad with its clip cleanly: a solid bin gains
    // open edges, and some pockets lose their wall to the flank. brepkit keeps
    // the whole pad until it passes binGenerator.scenario.largeMagnets without
    // this bypass.
    const clipPads = getKernel().kernelId !== 'brepkit';
    const clips = (p: readonly [number, number], cell: CellInfo): boolean =>
      clipPads && padIsClipped(p, cell, holeRadius, mouth, unitX, unitY);
    if (withMagnet || withScrew) {
      forEachSocketCell(
        gridW,
        gridD,
        cellMask,
        gridUnitMm,
        DEFAULT_SOCKET_CELL_PLAN,
        (cell) => {
          if (!cellHostsAttachmentHoles(cell, holeRadius, unitX, unitY)) return;
          if (!cellInMask(cell.centerX, cell.centerY, cell.widthUnits, cell.depthUnits)) return;
          // Fit-or-center magnet positions so a non-square/small foot's pads and
          // drills stay inside the foot instead of breaching its side.
          const positions = cornersOnly
            ? cornerHoleCandidates(cell, holeRadius, unitX, unitY, anchor, gridW, gridD, mouth)
            : magnetPositionsForCell(cell, holeRadius, unitX, unitY, anchor);
          padSites.push({
            cell,
            positions: keepFootHolesOffFlank(positions, cell, mouth, unitX, unitY),
          });
        },
        fractionalEdge
      );
      const keep = cornersOnly
        ? outerCornerHoleFilter(padSites.flatMap((site) => site.positions))
        : () => true;
      for (const site of padSites) site.positions = site.positions.filter(keep);
    }
    // The foot of each cell with a clipped pad, a hair inside its own faces,
    // so a clipped pad never shares a face with the foot it is fused into.
    // These are the whole cells, not the feet the plan splits them into: a
    // half socket's pad bridges the gap between two half feet, and that bridge
    // holds the pocket's wall and ceiling.
    const padClips: Shape3D[] = padSites
      .filter(({ cell, positions }) => positions.some((p) => clips(p, cell)))
      .map(({ cell }) =>
        translate(
          scope.register(
            buildFoot(
              cell.widthUnits * unitX - CLEARANCE - 2 * COPLANAR_OVERLAP,
              cell.depthUnits * unitY - CLEARANCE - 2 * COPLANAR_OVERLAP
            )
          ),
          [cell.centerX, cell.centerY, 0]
        )
      );

    const feet: Shape3D[] = [];
    const voids: Shape3D[] = [];
    const openingTools: Shape3D[] = [];
    const undersideSupports: Shape3D[] = [];
    const cups: CupCell[] = [];

    forEachSocketCell(
      gridW,
      gridD,
      cellMask,
      gridUnitMm,
      plan,
      (cell) => {
        if (!cellInMask(cell.centerX, cell.centerY, cell.widthUnits, cell.depthUnits)) return;
        const cellW_mm = cell.widthUnits * unitX - CLEARANCE;
        const cellD_mm = cell.depthUnits * unitY - CLEARANCE;
        const foot = translate(scope.register(buildFoot(cellW_mm, cellD_mm)), [
          cell.centerX,
          cell.centerY,
          0,
        ]);
        feet.push(foot);

        const innerW = cellW_mm - 2 * shellOffset;
        const innerD = cellD_mm - 2 * shellOffset;
        // Offset too large for this cell — keep the solid foot (no cavity,
        // best-effort) so the base never collapses to nothing. Reachable for a
        // thick foot wall on a small custom grid pitch, not just for a thick
        // bin wall.
        if (innerW <= 0.2 || innerD <= 0.2) return;

        // Inner foot shifted by ±offset: a uniform offset of the foot (socket
        // insets are absolute). The shift leaves a floor at the closed end; for
        // 'up' it also pokes a slug above the foot top, reused as the
        // floor-opening tool.
        const innerFoot = scope.register(buildFoot(innerW, innerD));
        voids.push(translate(innerFoot, [cell.centerX, cell.centerY, zShift]));
        cups.push({
          centerX: cell.centerX,
          centerY: cell.centerY,
          halfW: cellW_mm / 2,
          halfD: cellD_mm / 2,
        });
        if (openDir === 'underside' && !plan.halfSockets) {
          const ribHeight = socketHeight;
          const ribZ = -socketHeight / 2;
          const ribs = undersideRibs(cell, gridW, gridD);
          const slabs: Shape3D[] = [];
          if (ribs.acrossDepth) {
            slabs.push(
              box(cellW_mm, UNDERSIDE_SUPPORT_RIB_MM, ribHeight, {
                at: [cell.centerX, cell.centerY, ribZ],
              })
            );
          }
          if (ribs.acrossWidth) {
            slabs.push(
              box(UNDERSIDE_SUPPORT_RIB_MM, cellD_mm, ribHeight, {
                at: [cell.centerX, cell.centerY, ribZ],
              })
            );
          }
          for (const slab of slabs) {
            const clipped = unwrap(
              intersect(scope.register(slab), scope.register(unwrap(clone(foot))))
            );
            undersideSupports.push(clipped);
          }
        }
        if (opensUpward) {
          // The SAME shape as the void, at the same shift, so the opening is
          // flush with the cup mouth. Shifting it further to reach a thicker
          // floor would cut with a narrower slice of the taper and leave an
          // unsupported horizontal ledge around every cup.
          openingTools.push(translate(innerFoot, [cell.centerX, cell.centerY, zShift]));
          // What the void does not reach: a prism of the cup mouth carrying the
          // opening the rest of the way up through the floor.
          const remaining = (floorThickness ?? plateMm) - zShift;
          if (remaining > 0) {
            openingTools.push(
              translate(scope.register(buildSocketTopPrism(innerW, innerD, remaining)), [
                cell.centerX,
                cell.centerY,
                zShift,
              ])
            );
          }
        }
      },
      fractionalEdge
    );

    if (feet.length === 0) {
      throw new Error('Lightweight base: at least one cell required');
    }

    const floorDepth = (withMagnet ? magnetDepth : socketHeight) + (withMagnet ? MAGNET_FLOOR : 0);
    const padTop = openDir === 'up' ? floorDepth - socketHeight : 0;

    // Where a pad nearly closes the corner of its cup, the cup keeps that
    // corner solid, from the hole's centre out to the cell's corner and up to
    // the pad's top. The pad's top face and its side then meet the cup across
    // the corner, never along it. Only an upward-open cup: under a solid or
    // relief foot the pad runs to the cup's top, where the corner's round is
    // widest, so keeping the corner would fill far more than a sliver.
    //
    // brepkit meshes these cups watertight as they are, and with the kept
    // corner a 1x1 bin with an 8.85mm magnet gained open edges once other bins
    // ran before it. brepkit leaves every cup corner open, as it does the pads.
    const keptCorners: Shape3D[] = [];
    // A pad that rises past the foot's top keeps the corner in the body's
    // floor too, around a clearance that leaves its hole open.
    const keptFloorCorners: Shape3D[] = [];
    if ((withMagnet || withScrew) && openDir === 'up' && clipPads) {
      const profile = footProfileFor(socketHeight);
      const [, [, bandInset], [bandBottomDepth]] = profile;
      const insets: number[] = [];
      if (padTop > zShift - bandBottomDepth) insets.push(bandInset);
      const topDepth = zShift - padTop;
      if (topDepth >= 0 && topDepth <= socketHeight) {
        insets.push(profileInsetAt(profile, topDepth));
      }
      const padRadius = holeRadius + HOLE_PAD_MARGIN_MM;
      const bottomZ = -socketHeight - 1;
      for (const { cell, positions } of padSites) {
        for (const p of positions) {
          if (!padNearsCupCorner(p, cell, cups, padRadius, shellOffset, insets, unitX, unitY)) {
            continue;
          }
          const [x, y] = p;
          const toX = cell.centerX + (Math.sign(x - cell.centerX) * cell.widthUnits * unitX) / 2;
          const toY = cell.centerY + (Math.sign(y - cell.centerY) * cell.depthUnits * unitY) / 2;
          const kept = scope.register(
            box(Math.abs(toX - x), Math.abs(toY - y), padTop - bottomZ, {
              at: [(x + toX) / 2, (y + toY) / 2, (padTop + bottomZ) / 2],
            })
          );
          keptCorners.push(kept);
          if (padTop > 0) {
            const clearance = scope.register(
              translate(
                scope.register(cylinder(holeRadius + HOLE_PAD_MARGIN_MM / 2, padTop - bottomZ + 2)),
                [x, y, bottomZ - 1]
              )
            );
            keptFloorCorners.push(scope.register(unwrap(cut(kept, clearance))));
          }
        }
      }
    }

    // Fuse feet → solid base, fuse voids → one tool, hollow in a single cut.
    let base = unwrap(fuseAll(feet as ValidSolid[]));
    for (const f of feet) if (f !== base) f.delete();

    if (voids.length > 0) {
      let voidSolid: Shape3D = unwrap(fuseAll(voids as ValidSolid[]));
      for (const v of voids) if (v !== voidSolid) v.delete();
      voidSolid = withFootings(voidSolid);
      if (keptCorners.length > 0) {
        const narrowed = unwrap(cutAll(voidSolid, keptCorners as ValidSolid[]));
        if (narrowed !== voidSolid) voidSolid.delete();
        voidSolid = narrowed;
      }
      const hollow = unwrap(cut(base, voidSolid));
      if (hollow !== base) base.delete();
      if (voidSolid !== hollow) voidSolid.delete();
      base = hollow;
    }

    if (undersideSupports.length > 0) {
      const supports = unwrap(fuseAll(undersideSupports as ValidSolid[]));
      for (const rib of undersideSupports) if (rib !== supports) rib.delete();
      const supported = unwrap(fuse(base, supports));
      if (supported !== base) base.delete();
      if (supports !== supported) supports.delete();
      base = supported;
    }

    // Retain magnet/screw pads as solid islands, then drill the pockets.
    if (withMagnet || withScrew) {
      const clippedPads: Shape3D[] = [];
      const wholePads: Shape3D[] = [];
      const drills: Shape3D[] = [];
      const profile = footProfileFor(socketHeight);
      const padRadiusAt = (p: readonly [number, number]): number => {
        let radius = holeRadius + HOLE_PAD_MARGIN_MM;
        if (openDir !== 'underside') return radius;
        const [x, y] = p;
        const touches = cups
          .filter(
            (cup) =>
              Math.abs(x - cup.centerX) < cup.halfW + radius &&
              Math.abs(y - cup.centerY) < cup.halfD + radius
          )
          .flatMap((cup) => cupTouchRadii(p, cup, shellOffset, profile));
        while (touches.some((touch) => Math.abs(touch - radius) < PAD_TOUCH_GAP_MM)) {
          radius += 2 * PAD_TOUCH_GAP_MM;
        }
        return radius;
      };
      for (const { cell, positions } of padSites) {
        if (positions.length > 0) {
          buildCellPads(scope, positions, padRadiusAt, floorDepth, openDir, socketHeight).forEach(
            (pad, i) => (clips(positions[i], cell) ? clippedPads : wholePads).push(pad)
          );
          for (const [x, y] of positions) {
            if (withMagnet) {
              drills.push(
                translate(
                  scope.register(
                    buildMagnetHoleCutter({
                      radius: magnetRadius,
                      height: magnetDepth,
                      style: { crushRibs: holeStyle.crushRibs, chamfer },
                    })
                  ),
                  [x, y, -socketHeight]
                )
              );
            }
            if (withScrew) {
              drills.push(
                translate(scope.register(cylinder(screwRadius, socketHeight + 0.01)), [
                  x,
                  y,
                  -socketHeight,
                ])
              );
            }
          }
        }
      }
      const padParts: Shape3D[] = [];
      if (clippedPads.length > 0) {
        let clipped = scope.register(unwrap(fuseAll(clippedPads as ValidSolid[])));
        // A pocket deeper than the foot takes its pad, and the ceiling over
        // the magnet, above the foot's top. A slab keeps that part. It
        // reaches PAD_TOP_OVERLAP_MM down into the feet, where the taper
        // keeps every foot wider than any pad reaches.
        if (padTop > 0) {
          const height = padTop + PAD_TOP_OVERLAP_MM + 1;
          padClips.push(
            box(gridW * unitX + 2, gridD * unitY + 2, height, {
              at: [0, 0, -PAD_TOP_OVERLAP_MM + height / 2],
            })
          );
        }
        const footprint = scope.register(unwrap(fuseAll(padClips as ValidSolid[])));
        for (const c of padClips) if (c !== footprint) c.delete();
        clipped = scope.register(unwrap(intersect(clipped, footprint)));
        padParts.push(clipped);
      }
      if (wholePads.length > 0) {
        padParts.push(scope.register(unwrap(fuseAll(wholePads as ValidSolid[]))));
      }
      if (padParts.length > 0) {
        const padUnion =
          padParts.length === 1
            ? padParts[0]
            : scope.register(unwrap(fuseAll(padParts as ValidSolid[])));
        const padded = unwrap(fuse(base, padUnion));
        if (padded !== base) base.delete();
        base = padded;
      }
      if (drills.length > 0) {
        const drilled = unwrap(cutAll(base, drills as ValidSolid[]));
        if (drilled !== base) base.delete();
        base = drilled;
      }
    }

    let floorOpenings: Shape3D | null = null;
    if (openingTools.length > 0) {
      floorOpenings = unwrap(fuseAll(openingTools as ValidSolid[]));
      for (const t of openingTools) if (t !== floorOpenings) t.delete();
      // In lockstep with the cup void above: a capped recess would just
      // relocate the bridge to the floor.
      floorOpenings = withFootings(floorOpenings);
      if (keptFloorCorners.length > 0) {
        const narrowed = unwrap(cutAll(floorOpenings, keptFloorCorners as ValidSolid[]));
        if (narrowed !== floorOpenings) floorOpenings.delete();
        floorOpenings = narrowed;
      }
    }

    // base + floorOpenings are NOT scope-registered — they survive the scope.
    return { base, floorOpenings };
  });
}
