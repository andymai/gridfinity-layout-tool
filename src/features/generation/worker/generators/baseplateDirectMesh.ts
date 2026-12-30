/**
 * Direct mesh generation for Gridfinity baseplates.
 *
 * Generates baseplate geometry procedurally by computing vertices and triangles
 * mathematically, without BREP boolean operations. This avoids the 2-15+ second
 * latency of the brepjs pipeline (solid modeling, boolean fuse/cut, tessellation).
 *
 * The output is geometrically equivalent to the BREP version — a waffle-grid
 * slab carrying the same pocket profile, optional magnet holes, and a rounded
 * outer perimeter.
 *
 * Coordinate system (matches baseplateGenerator.ts):
 * - Z=0: bottom face of baseplate
 * - Z=totalHeight: top face / pocket opening
 * - Without magnets: pockets through-cut (no floor), unless the solidFloor
 *   option leaves a plain floor of its own thickness below the sockets
 * - With magnets: slab is taller by (MAGNET_FLOOR + magnetDepth); pockets
 *   stop at the profile depth, leaving a solid continuous floor. Magnet
 *   holes are blind cylindrical pockets cut downward from the pocket floor
 *   into the solid floor, leaving a thin retaining floor (MAGNET_FLOOR)
 *   at the bottom. Magnets are dropped in from the pocket side
 * - Mount-down screws: a hole enters at the top face when it rides the solid
 *   drawer-fit margin, seats down in the post where four pockets meet at a
 *   junction, and enters at the pocket floor when it falls back there; it runs
 *   clear through the underside either way
 * - Grid centered at XY origin; slab offset by padding
 *
 * The orchestrator wires together pure-geometry helpers from sibling modules:
 * shapes, builder, walls, faces, magnets, screws, connectors.
 */

import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { connectorEdges, hasAllEdgeSlots, isSeatedConnectorStyle } from '@/shared/types/bin';
import { CONSTRAINTS } from '@/core/constants';
import { resolveCornerRadii } from './generatorConstants';
import { creaseEdges } from './utils/creaseEdges';
import type { MeshData } from '../../bridge/types';
import {
  plateProfileHeightMm,
  forEachCell,
  frameCells,
  marginPocketDepthMm,
  checkCancelled,
  baseplateFloorDepth,
  MIN_PRINTABLE_TILE_MM,
  NUB_DIAMETER,
  NUB_DEPTH,
  HOLE_DIAMETER,
  HOLE_DEPTH,
  computeConnectorPositions,
} from './generatorTypes';
import type { ProgressFn, CellInfo, ForEachCellOptions, SideMargins } from './generatorTypes';
import { MeshBuilder, CORNER_SEGMENTS } from './directMeshBuilder';
import { roundedRectPointsSelective } from './directMeshShapes';
import { addPocketWalls, addOuterWalls } from './directMeshWalls';
import { addPlateFace, addSolidBottomFace } from './directMeshFaces';
import { addMagnetHoleAt, addMountMagnetHoleAt } from './directMeshMagnets';
import { planMountMagnets } from '@/shared/generation/mountMagnetPlan';
import { addScrewHoleAt, junctionBores } from './directMeshScrews';
import type { MagnetPocket } from './directMeshScrews';
import {
  cellHostsAttachmentHoles,
  chamferFitsCell,
  floorReliefReachesCorners,
  magnetPositionsForCell,
} from '@/shared/generation/magnetPositions';
import { baseplateTakesMagnetChamfer } from '@/shared/generation/magnetHoleStyle';
import type { MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import {
  cellHoldsFloorScrew,
  planBaseplateScrewHoles,
  screwAwareHoleRadius,
  screwPlacementFor,
} from '@/shared/generation/screwHolePlacement';
import type { ResolvedScrewHole } from '@/shared/generation/screwHolePlacement';
import { addConnectorNub, addConnectorHole } from './directMeshConnectors';

/** A screw and a magnet this close together have the same center. */
const CENTERED_MM = 0.01;

/**
 * Generate baseplate mesh data procedurally without BREP boolean operations.
 *
 * Produces a waffle-grid slab with tapered pockets, optional magnet holes in a
 * solid floor, and a rounded outer perimeter. Targets <50ms for any grid size.
 */
export function generateBaseplateDirect(
  params: ResolvedBaseplateParams,
  onProgress: ProgressFn,
  signal?: AbortSignal
): MeshData {
  if (params.magnetPopOutHoles === true && params.magnetHoles) {
    throw new Error('Magnet pop-out holes require the exact baseplate generator');
  }
  // Guard against NaN/negative/infinite values that would produce degenerate geometry
  if (
    !Number.isFinite(params.width) ||
    params.width <= 0 ||
    !Number.isFinite(params.depth) ||
    params.depth <= 0
  ) {
    throw new Error(`Invalid baseplate dimensions: ${params.width}x${params.depth}`);
  }
  if (params.width > CONSTRAINTS.GRID_MAX || params.depth > CONSTRAINTS.GRID_MAX) {
    throw new Error(
      `Baseplate dimensions ${params.width}x${params.depth} exceed maximum ${CONSTRAINTS.GRID_MAX}`
    );
  }

  onProgress('base', 0);
  checkCancelled(signal);

  const {
    width,
    depth,
    gridUnitMm,
    magnetHoles,
    magnetDiameter,
    magnetDepth,
    magnetAnchor,
    magnetCrushRibs,
    paddingLeft,
    paddingRight,
    paddingFront,
    paddingBack,
    fractionalEdgeX,
    fractionalEdgeY,
    edges,
    connectorNubs,
    overTile,
    overTileHalfGrid,
    overTileHalfGridSolidLeftover,
  } = params;

  const mb = new MeshBuilder();

  // Depth (Y) pitch for a non-square grid; equals gridUnitMm for square. Only
  // the cell pitch stretches on Y — round features stay isotropic.
  const gridUnitMmY = params.gridUnitMmY ?? gridUnitMm;
  const pitch = { x: gridUnitMm, y: gridUnitMmY };

  // Slab dimensions — taller when a floor is left under the pockets. Magnets
  // require one; the standalone solidFloor option adds one without magnet holes.
  const floorDepth = baseplateFloorDepth(params);
  const hasFloor = floorDepth > 0;
  const profileHeight = plateProfileHeightMm(params.lowProfileBase);
  const totalHeight = profileHeight + floorDepth;
  const totalW = width * gridUnitMm + paddingLeft + paddingRight;
  const totalD = depth * gridUnitMmY + paddingFront + paddingBack;
  const maxRadius = Math.min(totalW, totalD) / 2 - 0.1;
  const resolved = resolveCornerRadii(params, maxRadius);
  const cornerR = Math.min(Math.max(resolved.tl, resolved.tr, resolved.bl, resolved.br), maxRadius);

  // Slab center offset for asymmetric padding (grid stays at origin)
  const slabOffsetX = (paddingRight - paddingLeft) / 2;
  const slabOffsetY = (paddingBack - paddingFront) / 2;

  const cellOpts: ForEachCellOptions = { fractionalEdgeX, fractionalEdgeY, gridUnitMm: pitch };

  // Collect all cells. Over-tile adds clipped pockets in the padding margins
  // (same frameCells layout as the BREP build). The solid padding ring then
  // fills only the band beyond each side's pockets, so tiled pockets — including
  // 21mm half-grid cells — are never capped; a fully tiled side contributes no
  // ring, while a sub-threshold sliver keeps its solid fill.
  const cells: CellInfo[] = [];
  forEachCell(width, depth, (cell) => cells.push(cell), cellOpts);
  // Everything appended past here is an over-tile frame tile. The magnet pass
  // below magnetizes frame tiles separately, so it needs the nominal grid alone
  // — it can no longer tell the two apart by cell size.
  const nominalCellCount = cells.length;
  // Plain solid padding fills the whole margin ring (no pockets); over-tile
  // restricts the ring to the un-pocketed outer band via per-side pocket depths.
  let drawRing = !overTile;
  let pocketDepths: { left: number; right: number; front: number; back: number } | undefined;
  if (overTile) {
    const margins: SideMargins = {
      left: paddingLeft,
      right: paddingRight,
      front: paddingFront,
      back: paddingBack,
    };
    cells.push(
      ...frameCells(
        width,
        depth,
        margins,
        pitch,
        MIN_PRINTABLE_TILE_MM,
        overTileHalfGrid,
        overTileHalfGridSolidLeftover,
        cellOpts
      )
    );
    // Left/right margins tile along X; front/back along Y — so a non-square
    // grid reaches a different depth into each pair of margins.
    const depthOf = (p: number, unit: number): number =>
      marginPocketDepthMm(
        p,
        unit,
        MIN_PRINTABLE_TILE_MM,
        overTileHalfGrid === true,
        overTileHalfGridSolidLeftover === true
      );
    pocketDepths = {
      left: depthOf(paddingLeft, gridUnitMm),
      right: depthOf(paddingRight, gridUnitMm),
      front: depthOf(paddingFront, gridUnitMmY),
      back: depthOf(paddingBack, gridUnitMmY),
    };
    // Ring is needed only where a side leaves a solid (un-pocketed) band.
    drawRing =
      paddingLeft - pocketDepths.left > 1e-6 ||
      paddingRight - pocketDepths.right > 1e-6 ||
      paddingFront - pocketDepths.front > 1e-6 ||
      paddingBack - pocketDepths.back > 1e-6;
  }

  onProgress('base', 0.1);
  checkCancelled(signal);

  const outerPts = roundedRectPointsSelective(totalW, totalD, cornerR, CORNER_SEGMENTS, edges);

  // Mount-down screw holes. Through the shared planner and placement, so the
  // draft and the exported plate put every hole in the same place. Planned
  // before the pocket walls and the top face, which stop at each junction
  // screw's bore as the export's cut does.
  const screwParams = params.screwHoles?.enabled === true ? params.screwHoles : undefined;
  const screwHoles =
    screwParams !== undefined
      ? planBaseplateScrewHoles(screwParams, params, screwPlacementFor(screwParams, params))
      : [];
  const bores = junctionBores(screwHoles, screwParams);

  addOuterWalls(mb, outerPts, slabOffsetX, slabOffsetY, totalHeight);

  onProgress('base', 0.2);
  checkCancelled(signal);

  for (const cell of cells) {
    const cellW_mm = cell.widthUnits * gridUnitMm;
    const cellD_mm = cell.depthUnits * gridUnitMmY;
    addPocketWalls(
      mb,
      cell.centerX,
      cell.centerY,
      cellW_mm,
      cellD_mm,
      totalHeight,
      floorDepth,
      profileHeight,
      bores
    );
  }

  onProgress('base', 0.5);
  checkCancelled(signal);

  addPlateFace(
    mb,
    outerPts,
    slabOffsetX,
    slabOffsetY,
    pitch,
    width,
    depth,
    cells,
    totalHeight,
    true,
    drawRing,
    pocketDepths,
    bores
  );

  onProgress('base', 0.6);
  checkCancelled(signal);

  // Bottom: floored variants (magnets OR the standalone solidFloor option) get a
  // fully-closed slab bottom (the floor under the pockets is solid, so a single
  // fan from the slab center is correct). Through-cut variants mirror the top
  // lattice instead — the slab is solid only between pockets, and a flat bottom
  // face there closes the slab band visible from below.
  if (hasFloor) {
    addSolidBottomFace(mb, outerPts, slabOffsetX, slabOffsetY);
  } else {
    addPlateFace(
      mb,
      outerPts,
      slabOffsetX,
      slabOffsetY,
      pitch,
      width,
      depth,
      cells,
      0,
      false,
      drawRing,
      pocketDepths
    );
  }

  onProgress('base', 0.7);
  checkCancelled(signal);

  const magnetsOfScrews = new Map<ResolvedScrewHole, MagnetPocket>();
  if (magnetHoles) {
    const magnetRadius = magnetDiameter / 2;
    // Same fit rule as the BREP plate, and no chamfer in a cell whose edge the
    // widened mouth would breach.
    const magnetStyle: MagnetHoleStyle = {
      crushRibs: magnetCrushRibs === true,
      chamfer: baseplateTakesMagnetChamfer(params),
    };
    const addCellHoles = (cell: CellInfo): void => {
      const positions = magnetPositionsForCell(
        cell,
        magnetRadius,
        gridUnitMm,
        gridUnitMmY,
        magnetAnchor
      );
      const style: MagnetHoleStyle = {
        crushRibs: magnetStyle.crushRibs,
        chamfer:
          magnetStyle.chamfer &&
          chamferFitsCell(cell, magnetRadius, gridUnitMm, gridUnitMmY, magnetAnchor, positions),
      };
      for (const [x, y] of positions) {
        // Off center, which only an unusual pitch with a wide head gives, each hole keeps
        // its own shape, and the space that both take is filled in a cut.
        const screw = screwHoles.find(
          (hole) => hole.site === 'floor' && Math.hypot(hole.x - x, hole.y - y) < CENTERED_MM
        );
        if (screw) {
          magnetsOfScrews.set(screw, { radius: magnetRadius, depth: magnetDepth, style });
          continue;
        }
        addMagnetHoleAt(mb, x, y, magnetRadius, floorDepth, magnetDepth, style);
      }
    };
    // Nominal grid: full cells get the standard 4 corners, half cells whatever
    // of that pattern their tapered floor holds — matching the BREP build.
    for (const cell of cells.slice(0, nominalCellCount)) {
      if (!cellHostsAttachmentHoles(cell, magnetRadius, gridUnitMm, gridUnitMmY)) continue;
      // Shared placement (wall-distance clamp) — identical to the BREP plate,
      // bin base, and lid so the draft preview and all mating surfaces agree.
      addCellHoles(cell);
    }
    // Over-tile margin tiles: the corner magnets that fit, else a single
    // centered magnet — mirrors planPartialCellMagnetPockets in the BREP build so
    // the draft preview matches the exported plate.
    if (overTile) {
      const margins: SideMargins = {
        left: paddingLeft,
        right: paddingRight,
        front: paddingFront,
        back: paddingBack,
      };
      for (const cell of frameCells(
        width,
        depth,
        margins,
        pitch,
        MIN_PRINTABLE_TILE_MM,
        overTileHalfGrid,
        overTileHalfGridSolidLeftover,
        cellOpts
      )) {
        addCellHoles(cell);
      }
    }
  }

  if (screwParams !== undefined) {
    for (const hole of screwHoles) {
      const magnet = magnetsOfScrews.get(hole);
      addScrewHoleAt(mb, hole, screwParams, totalHeight, profileHeight, magnet);
    }
  }

  // Shares the BREP build's planner, so the draft and the export agree on
  // every hole. No cell filter: the direct mesh is never used for a shaped
  // plate.
  const mountMagnets = params.mountMagnets;
  if (mountMagnets?.enabled === true) {
    for (const { x, y, chamfer } of planMountMagnets(
      mountMagnets,
      width,
      depth,
      totalHeight,
      profileHeight,
      { ...cellOpts, gridUnitMm: pitch },
      undefined,
      (cell: CellInfo): boolean =>
        floorReliefReachesCorners(
          params,
          cell,
          screwAwareHoleRadius(magnetDiameter / 2, screwParams),
          gridUnitMm,
          gridUnitMmY,
          (c) => cellHoldsFloorScrew(screwHoles, c, pitch)
        ),
      screwHoles.filter((h) => h.site === 'junction')
    )) {
      addMountMagnetHoleAt(
        mb,
        x,
        y,
        mountMagnets.diameter / 2,
        mountMagnets.depth,
        chamfer,
        mountMagnets.crushRibs === true
      );
    }
  }

  const slotEdges = connectorEdges(params);
  if (connectorNubs && slotEdges) {
    const nubRadius = NUB_DIAMETER / 2;
    const holeRadius = HOLE_DIAMETER / 2;
    const connPositions = computeConnectorPositions(
      width,
      depth,
      gridUnitMm,
      totalHeight,
      totalW,
      totalD,
      slabOffsetX,
      slabOffsetY,
      slotEdges,
      params.invertDovetails,
      fractionalEdgeX,
      fractionalEdgeY,
      gridUnitMmY,
      hasAllEdgeSlots(params),
      {
        left: params.paddingLeft,
        right: params.paddingRight,
        front: params.paddingFront,
        back: params.paddingBack,
      },
      isSeatedConnectorStyle(params.connectorStyle)
    );
    for (const pos of connPositions) {
      if (pos.isMale) {
        addConnectorNub(mb, pos.cx, pos.cy, pos.cz, pos.nx, pos.ny, 0, nubRadius, NUB_DEPTH);
      } else {
        addConnectorHole(mb, pos.cx, pos.cy, pos.cz, pos.nx, pos.ny, 0, holeRadius, HOLE_DEPTH);
      }
    }
  }

  onProgress('base', 0.9);
  checkCancelled(signal);

  const built = mb.build();
  // Dihedral creases give the instant draft the same edge overlay as the BREP
  // render; the builder omits edges. Flat-shaded verts are welded by position.
  const result: MeshData = {
    ...built,
    edgeVertices: creaseEdges({ vertices: built.vertices, triangles: built.indices }),
  };
  onProgress('base', 1);

  return result;
}
