/**
 * Bin floor pattern placement — drainage / ventilation perforation.
 *
 * Pure data module; `floorPatternBuilder` turns this into geometry.
 *
 * The governing constraint is the base socket. A drainage hole has to leave the
 * bin, which means passing through the floor slab AND the foot under it — but
 * the foot's tapered flank is the baseplate-mating surface and must not be
 * touched. Its flat underside is inset {@link FOOT_INSET_BOT} from the cell edge, so
 * every hole is confined to a per-foot WINDOW inset from that cell: the hole
 * enters the cavity floor and exits the foot's underside, never its taper.
 *
 * That is also why the windows come from the socket's own cell list
 * (`filledSocketCells`) rather than the interior rectangle — a cell the socket
 * builder skipped (empty mask region, sub-threshold fractional fringe) has no
 * foot to exit through, and the overhang region deliberately has none either.
 * Flat-base bins have no socket at all and take a single interior-wide window.
 *
 * Windows are described in their OWN frame — `u` along X and `v` along Y, both
 * zero at the window centre — so the builder can hand them straight to the
 * shared panel factory and place each with one translate.
 */

import type { BinParams } from '@/shared/types/bin';
import { isNestingBase, retentionBossRadius, retentionMagnetInset } from '@/shared/types/bin';
import { retentionMagnetPositions } from '@/shared/utils/retentionMagnetPlacement';
import { resolveTrayBottomInputs } from './trayBottomInputs';
import { isPartialMask, isRegionFilled } from '@/shared/utils/cellMask';
import { outerCornerHoleFilter } from '@/shared/generation/cornerHoles';
import {
  cornerHoleCandidates,
  footHoleMouthRadius,
  keepFootHolesOffFlank,
  socketFootHoles,
  type SocketFootHoleSpec,
} from '@/shared/generation/magnetPositions';
import { magnetHoleStyleFrom } from '@/shared/generation/magnetHoleStyle';
import { DEFAULT_SOCKET_CELL_PLAN } from '@/shared/generation/socketCellPlan';
import type { PatternPanelSpec } from './dividerPatterns';
import type { WorldKeepOut } from './dividerPatterns';
import { scoopKeepOuts } from './dividerPatterns';
import { interiorFilletApplies, interiorFilletFloorFootprints } from './interiorFilletBuilder';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { interiorDividerSegments } from './compartmentBuilder';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { filledSocketCells } from './socketBuilder';
import { padTakesChamfer } from './lightweightBaseBuilder';
import { cellHostsAttachmentHoles, magnetPositionsForCell } from './baseplateMagnets';
import { footPinPositions, resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import { DETACHABLE_PIN_HOLE_DIAMETER_MM } from '@/shared/types/bin';
import { forEachCell, type CellInfo } from './cellDecomposition';
import { FLOOR_PATTERN_BORDER, floorWindowInset } from './floorPatternWindow';
import { CLEARANCE, COPLANAR_MARGIN } from './generatorConstants';
import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import type { BinDimensions } from './pipeline/types';

/** One patternable floor region: placement, extent, and its keep-outs. */
export interface FloorPatternWindow extends PatternPanelSpec {
  /** Window centre in bin-centred mm. */
  readonly x: number;
  readonly y: number;
  /** Extent the pattern may fill along Y (`patternSpan` covers X). */
  readonly patternDepth: number;
}

/** Resolved floor-pattern layout for a bin. */
export interface FloorPatternPlan {
  readonly windows: readonly FloorPatternWindow[];
  /** Bottom of the cut in the pre-translate body frame (Z=0 = socket top). */
  readonly cutZ0: number;
  /** Top of the cut in the same frame. */
  readonly cutZ1: number;
}

/**
 * Whether the floor-pattern feature applies at all.
 *
 * Solid bins have no floor distinct from the body, and an interior lightweight
 * base already replaces the slab + feet with shelled cups whose floor is open.
 *
 * The underside relief keeps the slab, so it keeps the pattern: the holes still
 * enter the cavity floor, and the relief cavity they now exit into is itself
 * open to the outside, so they still drain. `dim.liteFloorOpen` is what draws
 * that line — reading `dim.lightweight` would refuse a bin that has exactly the
 * floor a standard bin has.
 *
 * `style === 'solid'` is checked alongside `dim.solid` (which only reflects
 * `base.solid`) because the two are kept in lockstep by an IMPLICATION_RULE at
 * runtime, not by `migrateParams` — so a crafted or hand-edited design can
 * carry one without the other, and this must refuse the same bins the
 * constraint engine and the timeout budget do.
 */
export function floorPatternApplies(params: BinParams, dim: BinDimensions): boolean {
  if (params.floorPattern?.enabled !== true) return false;
  if (isNestingBase(params.base) && isPartialMask(params.cellMask)) return false;
  if (dim.solid || params.style === 'solid' || dim.liteFloorOpen) return false;
  return dim.innerW > 0 && dim.innerD > 0;
}

/** Grow a world-space footprint by the solid border. */
function inflate(box: WorldKeepOut, by: number): WorldKeepOut {
  return {
    xMin: box.xMin - by,
    xMax: box.xMax + by,
    yMin: box.yMin - by,
    yMax: box.yMax + by,
    zMin: box.zMin,
    zMax: box.zMax,
  };
}

/**
 * Pin-recess footprints in bin-centred mm, for a detachable-feet bin.
 *
 * The recesses are blind, and the membrane over them is the whole reason the
 * interior floor stays unbroken — a drainage hole cut through one opens it into
 * the cavity and leaves that foot nothing to grip. The pins sit well inside the
 * pattern window (5.85mm and 14.78mm from a cell centre against a 16.30mm
 * half-span), so this is not a case the window inset already covers.
 */
export function pinKeepOuts(params: BinParams, dim: BinDimensions): WorldKeepOut[] {
  if (!dim.detachableFeet) return [];
  const resolved = resolveDetachableFeet(params);
  const radius = DETACHABLE_PIN_HOLE_DIAMETER_MM / 2;
  return resolved.placements.flatMap((foot) =>
    footPinPositions(foot, resolved.armMm, resolved.pinDiameterMm).map((pin) => ({
      xMin: pin.x - radius,
      xMax: pin.x + radius,
      yMin: pin.y - radius,
      yMax: pin.y + radius,
      zMin: 0,
      zMax: 0,
    }))
  );
}

/**
 * Magnet / screw pocket footprints in bin-centred mm.
 *
 * Taken from the FULL cell decomposition, matching `buildBaseSocket` — under
 * `halfSockets` the feet subdivide but the pockets stay on the standard grid so
 * they keep mating with the baseplate.
 */
function attachmentKeepOuts(params: BinParams, dim: BinDimensions): WorldKeepOut[] {
  if (isNestingBase(params.base)) {
    const inputs = resolveTrayBottomInputs(params);
    if (!inputs.retentionMagnets) return [];
    const radius = retentionBossRadius(inputs.retentionMagnetDiameter);
    return retentionMagnetPositions(
      inputs.cellsX,
      inputs.cellsY,
      inputs.gridUnitMm,
      inputs.gridUnitMmY,
      retentionMagnetInset(inputs.retentionMagnetDiameter),
      inputs.retentionMagnetEdgeMagnets,
      radius,
      {
        addW: inputs.overhangAddW,
        addD: inputs.overhangAddD,
        offsetX: inputs.outerOffsetX,
        offsetY: inputs.outerOffsetY,
      }
    ).map(({ x, y }) => ({
      xMin: x - radius,
      xMax: x + radius,
      yMin: y - radius,
      yMax: y + radius,
      zMin: 0,
      zMax: 0,
    }));
  }
  if (!dim.withMagnet && !dim.withScrew) return [];
  const radius = Math.max(
    dim.withMagnet ? params.base.magnetDiameter / 2 : 0,
    dim.withScrew ? params.base.screwDiameter / 2 : 0
  );
  if (radius <= 0) return [];
  const keepOut = ([x, y]: readonly [number, number]): WorldKeepOut => ({
    xMin: x - radius,
    xMax: x + radius,
    yMin: y - radius,
    yMax: y + radius,
    zMin: 0,
    zMax: 0,
  });

  const pitch = { x: dim.gridUnitMmX, y: dim.gridUnitMmY };
  const anchor = params.magnetAnchor ?? DEFAULT_MAGNET_ANCHOR;
  const style = magnetHoleStyleFrom(params.base);
  const spec: SocketFootHoleSpec = {
    magnetRadius: dim.withMagnet ? params.base.magnetDiameter / 2 : 0,
    screwRadius: dim.withScrew ? params.base.screwDiameter / 2 : 0,
    chamfer: style.chamfer,
    pitchX: pitch.x,
    pitchY: pitch.y,
    anchor,
  };
  // The holes the active builder drills, so the keep-outs land on them: the
  // socket's own plan, or the lightweight base's, which opens every pad the
  // same way rather than judging each cell's fit.
  const padChamfer = dim.withMagnet && padTakesChamfer(style);
  const holesOf = (cell: CellInfo, cornersOf?: SocketFootHoleSpec['cornersOf']) => {
    if (!cellHostsAttachmentHoles(cell, radius, pitch.x, pitch.y)) return [];
    if (!dim.lightweight) return socketFootHoles(cell, { ...spec, cornersOf }).positions;
    const mouth = footHoleMouthRadius(spec.magnetRadius, spec.screwRadius, padChamfer);
    const own = cornersOf
      ? cornerHoleCandidates(
          cell,
          radius,
          pitch.x,
          pitch.y,
          anchor,
          cornersOf.width,
          cornersOf.depth,
          mouth
        )
      : magnetPositionsForCell(cell, radius, pitch.x, pitch.y, anchor);
    return keepFootHolesOffFlank(own, cell, mouth, pitch.x, pitch.y);
  };
  const edge = { x: params.fractionalEdgeX, y: params.fractionalEdgeY };
  const cells: CellInfo[] = [];
  forEachCell(params.width, params.depth, (cell) => cells.push(cell), {
    gridUnitMm: pitch,
    fractionalEdgeX: edge.x,
    fractionalEdgeY: edge.y,
  });

  if (!dim.cornerHolesOnly) return cells.flatMap((cell) => holesOf(cell)).map(keepOut);

  // The corners are taken over the holes the active builder actually drills.
  // Detachable feet sit on whole cells only, and the lightweight base walks the
  // socket cells, which split a partly removed cell into halves.
  if (dim.detachableFeet) {
    const resolved = resolveDetachableFeet(params);
    return (resolved.screw?.positions ?? resolved.magnet?.positions ?? []).map(keepOut);
  }
  const corners = { width: params.width, depth: params.depth };
  const cornerSitesOf = (cell: CellInfo) => holesOf(cell, corners);
  const drilled = dim.lightweight
    ? filledSocketCells(
        params.width,
        params.depth,
        params.cellMask,
        pitch,
        DEFAULT_SOCKET_CELL_PLAN,
        edge
      ).flatMap(cornerSitesOf)
    : cells.filter((cell) => cellInMask(params, cell, pitch.x, pitch.y)).flatMap(cornerSitesOf);
  return drilled.filter(outerCornerHoleFilter(drilled)).map(keepOut);
}

function cellInMask(params: BinParams, cell: CellInfo, pitchX: number, pitchY: number): boolean {
  if (!isPartialMask(params.cellMask)) return true;
  const leftUnit =
    (cell.centerX + (params.width * pitchX) / 2 - (cell.widthUnits * pitchX) / 2) / pitchX;
  const bottomUnit =
    (cell.centerY + (params.depth * pitchY) / 2 - (cell.depthUnits * pitchY) / 2) / pitchY;
  return isRegionFilled(params.cellMask, leftUnit, bottomUnit, cell.widthUnits, cell.depthUnits);
}

/**
 * Footprints of everything that stands on the floor and would be left bridging
 * a hole: compartment dividers, scoop ramps and the interior fillet.
 *
 * A tilted divider contributes its axis-aligned bounding box, which clears more
 * than the wall strictly covers — the safe direction, and the same convention
 * `dividerPatterns` uses for label tabs.
 *
 * `span` is the band of body Z the caller needs clear. A leaning divider
 * answers with its true section over that band: `buildLeaningPrism` widens it
 * past the thickness and slides it from the foot, at the floor slab's underside
 * (Z=0), toward the top edge.
 */
export function standingFeatureKeepOuts(
  params: BinParams,
  dim: BinDimensions,
  span: { readonly z0: number; readonly z1: number }
): WorldKeepOut[] {
  const { innerW, innerD, innerOffsetX, innerOffsetY } = dim;
  const out: WorldKeepOut[] = [];

  if (interiorFilletApplies(params, dim)) {
    const radius = interiorFilletRadiusMm(params);
    for (const band of interiorFilletFloorFootprints({ params, dimensions: dim, radius })) {
      out.push({ ...band, zMin: 0, zMax: 0 });
    }
  }

  // Polygon footprints have dividers and scoops filtered out of the feature
  // pipeline entirely (see `featuresStage`), so nothing else stands on their
  // floor.
  if (isPartialMask(params.cellMask)) return out;

  if (!dim.isSlotted && params.compartments.thickness > 0) {
    const half = params.compartments.thickness / 2;
    const dividerHeight = resolveCompartmentDividerHeight(
      params.compartments.dividerHeight,
      dim.interiorHeight
    );
    for (const seg of interiorDividerSegments(params, innerW, innerD, dividerHeight)) {
      const rad = (seg.rotateZ * Math.PI) / 180;
      const driftX = seg.x - seg.footX;
      const driftY = seg.y - seg.footY;
      const swept = dividerHeight > 0;
      const across = swept
        ? (half * Math.hypot(Math.hypot(driftX, driftY), dividerHeight)) / dividerHeight
        : half;
      const halfX = Math.abs(Math.cos(rad)) * (seg.wallLen / 2) + Math.abs(Math.sin(rad)) * across;
      const halfY = Math.abs(Math.sin(rad)) * (seg.wallLen / 2) + Math.abs(Math.cos(rad)) * across;
      const at = (z: number): number => (swept ? Math.min(1, Math.max(0, z / dividerHeight)) : 0);
      const t0 = at(span.z0);
      const t1 = at(span.z1);
      // Keyed to the FOOT, not the top edge: this keep-out is the floor
      // footprint, and a leaning divider stands nowhere near `seg.x/y` there.
      out.push({
        xMin: seg.footX - halfX + Math.min(driftX * t0, driftX * t1),
        xMax: seg.footX + halfX + Math.max(driftX * t0, driftX * t1),
        yMin: seg.footY - halfY + Math.min(driftY * t0, driftY * t1),
        yMax: seg.footY + halfY + Math.max(driftY * t0, driftY * t1),
        zMin: 0,
        zMax: 0,
      });
    }
  }

  out.push(...scoopKeepOuts(params, dim));

  // Divider segments and scoop footprints are both resolved in the interior
  // frame; an asymmetric overhang shifts that frame relative to the bin origin.
  if (innerOffsetX === 0 && innerOffsetY === 0) return out;
  return out.map((k) => ({
    ...k,
    xMin: k.xMin + innerOffsetX,
    xMax: k.xMax + innerOffsetX,
    yMin: k.yMin + innerOffsetY,
    yMax: k.yMax + innerOffsetY,
  }));
}

/**
 * The cells that a custom shape leaves out, grown to the inner face of the wall
 * around them. Only a base without feet needs these: its one window spans the
 * shape's bounding box, where the others have a window for each filled cell.
 */
function emptyCellKeepOuts(params: BinParams, dim: BinDimensions): WorldKeepOut[] {
  const mask = params.cellMask;
  if (!dim.socketless || !isPartialMask(mask)) return [];
  const sizeX = (params.width * dim.gridUnitMmX) / mask.cols;
  const sizeY = (params.depth * dim.gridUnitMmY) / mask.rows;
  const wall = CLEARANCE / 2 + params.wallThickness;
  return mask.cells.flatMap((filled, i) => {
    if (filled) return [];
    const x = ((i % mask.cols) - mask.cols / 2) * sizeX;
    const y = (Math.floor(i / mask.cols) - mask.rows / 2) * sizeY;
    const cell = { xMin: x, xMax: x + sizeX, yMin: y, yMax: y + sizeY, zMin: 0, zMax: 0 };
    return [inflate(cell, wall)];
  });
}

/** Clip world keep-outs into one window's local (u, v) frame. */
function localKeepOuts(
  world: readonly WorldKeepOut[],
  cx: number,
  cy: number,
  halfW: number,
  halfD: number
): PatternPanelSpec['keepOuts'] {
  const out: { uMin: number; uMax: number; zMin: number; zMax: number }[] = [];
  for (const k of world) {
    const uMin = k.xMin - cx;
    const uMax = k.xMax - cx;
    const vMin = k.yMin - cy;
    const vMax = k.yMax - cy;
    if (uMax <= -halfW || uMin >= halfW || vMax <= -halfD || vMin >= halfD) continue;
    out.push({ uMin, uMax, zMin: vMin, zMax: vMax });
  }
  return out;
}

/**
 * Resolve the floor pattern layout, or null when nothing can be patterned.
 *
 * Every returned window is already inset for the socket taper and the wall, so
 * the builder only has to fit elements inside it.
 */
export function planFloorPattern(
  params: BinParams,
  dim: BinDimensions,
  extraKeepOuts: readonly WorldKeepOut[] = []
): FloorPatternPlan | null {
  if (!floorPatternApplies(params, dim)) return null;

  const inset = floorWindowInset(params.wallThickness);
  const border = FLOOR_PATTERN_BORDER;
  // Inflated once, not per window: a magnet base contributes four keep-outs per
  // cell, so re-inflating inside `addWindow` would be O(windows x keep-outs)
  // allocations for a result that never varies by window.
  const worldKeepOuts = [
    ...attachmentKeepOuts(params, dim),
    ...pinKeepOuts(params, dim),
    ...emptyCellKeepOuts(params, dim),
    // A hole runs up through the whole slab, where the divider's root sits.
    ...standingFeatureKeepOuts(params, dim, { z0: 0, z1: dim.floorThickness }),
    ...extraKeepOuts,
  ].map((k) => inflate(k, border));

  const windows: FloorPatternWindow[] = [];
  const addWindow = (cx: number, cy: number, spanX: number, spanY: number): void => {
    if (spanX <= 0 || spanY <= 0) return;
    windows.push({
      x: cx,
      y: cy,
      patternSpan: spanX,
      patternDepth: spanY,
      keepOuts: localKeepOuts(worldKeepOuts, cx, cy, spanX / 2, spanY / 2),
    });
  };

  if (isNestingBase(params.base)) {
    // The lower mouth is narrower than the body interior. Keep the mating
    // skirt intact instead of using the ordinary wall-thickness inset.
    const inputs = resolveTrayBottomInputs(params);
    const rim = inputs.cavityInset + border;
    addWindow(
      inputs.outerOffsetX,
      inputs.outerOffsetY,
      inputs.lidOuterW - 2 * rim,
      inputs.lidOuterD - 2 * rim
    );
  } else if (dim.socketless) {
    // No socket to thread the holes through — the whole cavity floor is fair
    // game, minus the rim that bonds it to the walls.
    addWindow(dim.innerOffsetX, dim.innerOffsetY, dim.innerW - 2 * border, dim.innerD - 2 * border);
  } else {
    for (const cell of filledSocketCells(
      params.width,
      params.depth,
      params.cellMask,
      { x: dim.gridUnitMmX, y: dim.gridUnitMmY },
      dim.socketCellPlan,
      { x: params.fractionalEdgeX, y: params.fractionalEdgeY }
    )) {
      const cellW = cell.widthUnits * dim.gridUnitMmX - CLEARANCE;
      const cellD = cell.depthUnits * dim.gridUnitMmY - CLEARANCE;
      addWindow(cell.centerX, cell.centerY, cellW - 2 * inset, cellD - 2 * inset);
    }
  }

  if (windows.length === 0) return null;

  // The cut spans the floor slab and, on socket bins, the foot below it.
  // COPLANAR_MARGIN on both ends keeps the tool's end faces off the solid's
  // own faces, which OCCT resolves into non-manifold topology.
  //
  // An underside-relieved foot stops the cut at the floor. There is nothing
  // below to thread the hole through — the relief cavity is already open to the
  // outside, so the hole drains the moment it clears the slab — and reaching
  // further would only eat the ring. The window is inset 1.5mm + FOOT_INSET_BOT from
  // the foot's TOP edge, while the ring's bore narrows with the taper going
  // down, so the two cross about a third of the way up: a full-depth cut would
  // take up to 1.5mm off the inside of the ring's bottom face, exactly where the
  // part meets the bed. Above Z=0 the bore is wider than the window on every
  // cell, so the shortened tool clears the ring entirely.
  return {
    windows,
    cutZ0: dim.undersideRelief ? -COPLANAR_MARGIN : -dim.baseOffsetZ - COPLANAR_MARGIN,
    cutZ1:
      dim.floorThickness + COPLANAR_MARGIN - (isNestingBase(params.base) ? dim.baseOffsetZ : 0),
  };
}
