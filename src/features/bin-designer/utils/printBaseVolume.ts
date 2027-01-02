import { DEFAULT_MAGNET_ANCHOR } from '@/core/types';
import type { BinParams } from '@/features/bin-designer/types';
import {
  HOLE_PAD_MARGIN_MM,
  UNDERSIDE_SUPPORT_RIB_MM,
  footWallMm,
  isMagnetStyle,
  isScrewStyle,
  isUndersideRelief,
  plateThicknessMm,
} from '@/features/bin-designer/types/base';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import {
  MAGNET_FLOOR,
  footCornerRadius,
  footProfileFor,
} from '@/shared/generation/generatorConstants';
import { magnetHoleStyleFrom } from '@/shared/generation/magnetHoleStyle';
import {
  undersideRibs,
  filledSocketCells,
  overhangFootCells,
  resolveSocketCellPlan,
} from '@/shared/generation/socketCellPlan';
import { socketHoleSites, type SocketHoleSite } from '@/shared/generation/socketHoleSites';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { fourSidedCavities } from '@/shared/utils/cavityCorners';
import {
  dividerConstruction,
  dividersRiseIntoLip,
  interiorOutline,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import {
  boundsOf,
  intersectRegions,
  regionArea,
  subtractRegion,
  type ConvexRegion,
} from '@/shared/utils/convexRegion';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import type { ResolvedOverhang } from '@/shared/utils/overhang';
import { clamp } from '@/shared/utils/math';
import { centerTabFoot, hasPullTabInset } from '@/shared/utils/pullTabPlan';
import { isLiteFloorOpen, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { footLoftVolume, roundedRectArea, type LoftSection } from './printFootprint';
import { centredRect, regionOf, type Rect } from './printRegions';

const MIN_CUP_MM = 0.2;

export interface SocketFeet {
  readonly own: readonly CellInfo[];
  readonly overhanging: readonly CellInfo[];
}

const FAR_MM = 1e5;

function intersection(a: Rect, b: Rect): Rect {
  return {
    x0: Math.max(a.x0, b.x0),
    x1: Math.min(a.x1, b.x1),
    y0: Math.max(a.y0, b.y0),
    y1: Math.min(a.y1, b.y1),
  };
}

/** The area of `rect` inside the regions, which do not overlap. Null is everywhere. */
function areaWithin({ x0, x1, y0, y1 }: Rect, regions: readonly ConvexRegion[] | null): number {
  if (x1 <= x0 || y1 <= y0) return 0;
  if (!regions) return (x1 - x0) * (y1 - y0);
  const within = regionOf({ x0, x1, y0, y1 });
  return regions.reduce((sum, region) => sum + regionArea(intersectRegions(region, within)), 0);
}

/**
 * Finds the items near a foot without a look at every one: a large bin has
 * thousands of each. The buckets are the bin's own cells, so an imported
 * design's wild coordinates land in an edge bucket instead of making more.
 */
function spatialIndex<T>(
  params: BinParams,
  items: readonly T[],
  boundsFor: (item: T) => Rect
): (within: Rect) => readonly T[] {
  const pitch = pitchOf(params);
  const cols = Math.ceil(params.width);
  const rows = Math.ceil(params.depth);
  const cellAt = (mm: number, count: number, size: number): number =>
    clamp(Math.floor(mm / size + count / 2), 0, count - 1);
  const buckets = new Map<number, T[]>();
  const visit = ({ x0, x1, y0, y1 }: Rect, found: (key: number) => void): void => {
    const lastCol = cellAt(x1, cols, pitch.x);
    const lastRow = cellAt(y1, rows, pitch.y);
    for (let col = cellAt(x0, cols, pitch.x); col <= lastCol; col++) {
      for (let row = cellAt(y0, rows, pitch.y); row <= lastRow; row++) found(col * rows + row);
    }
  };
  for (const item of items) {
    visit(boundsFor(item), (key) => {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(item);
      else buckets.set(key, [item]);
    });
  }
  return (within) => {
    const near = new Set<T>();
    visit(within, (key) => buckets.get(key)?.forEach((item) => near.add(item)));
    return [...near];
  };
}

function pitchOf(params: BinParams): { x: number; y: number } {
  return { x: params.gridUnitMm, y: params.gridUnitMmY ?? params.gridUnitMm };
}

export function socketFeet(params: BinParams, overhang: ResolvedOverhang): SocketFeet {
  const { base, width, depth, cellMask } = params;
  const pitch = pitchOf(params);
  const edge = { x: params.fractionalEdgeX, y: params.fractionalEdgeY };
  const plan = resolveSocketCellPlan(
    base.halfSockets,
    base.footLatticeX,
    base.footLatticeY,
    cellMask,
    width,
    depth
  );
  return {
    own: filledSocketCells(width, depth, cellMask, pitch, plan, edge),
    overhanging: overhang.feet ? overhangFootCells(width, depth, overhang, pitch, plan, edge) : [],
  };
}

/** The area (mm²) of a body's underside that its feet stand on. */
export function footTopArea(params: BinParams, feet: SocketFeet): number {
  return [...feet.own, ...feet.overhanging].reduce((sum, cell) => {
    const { w, d } = footSize(params, cell);
    return sum + roundedRectArea(w, d, footCornerRadius(w, d));
  }, 0);
}

function footSize(params: BinParams, cell: CellInfo): { w: number; d: number } {
  const pitch = pitchOf(params);
  return {
    w: cell.widthUnits * pitch.x - GRIDFINITY.TOLERANCE,
    d: cell.depthUnits * pitch.y - GRIDFINITY.TOLERANCE,
  };
}

interface FootHoles {
  readonly magnetRadius: number;
  readonly screwRadius: number;
  readonly sites: readonly SocketHoleSite[];
}

function footHoles(params: BinParams): FootHoles | null {
  const { base } = params;
  const withMagnet = isMagnetStyle(base.style) && !base.spacer;
  const withScrew = isScrewStyle(base.style) && !base.spacer;
  if (!withMagnet && !withScrew) return null;
  const magnetRadius = withMagnet ? base.magnetDiameter / 2 : 0;
  const screwRadius = withScrew ? base.screwDiameter / 2 : 0;
  const sites = socketHoleSites(
    params.width,
    params.depth,
    withMagnet,
    withScrew,
    magnetRadius,
    screwRadius,
    pitchOf(params),
    params.cellMask,
    { x: params.fractionalEdgeX, y: params.fractionalEdgeY },
    params.magnetAnchor ?? DEFAULT_MAGNET_ANCHOR,
    magnetHoleStyleFrom(base),
    base.cornerHolesOnly === true
  );
  return { magnetRadius, screwRadius, sites };
}

/**
 * How high the material around a magnet stands above the foot's bottom, in a
 * cup that opens into the bin. Null where the foot is solid up to its top.
 */
function retainedPadHeight(params: BinParams): number | null {
  return isLiteFloorOpen(params) && isMagnetStyle(params.base.style)
    ? params.base.magnetDepth + MAGNET_FLOOR
    : null;
}

/** The magnet and screw holes in the feet (mm³), without their ribs and chamfers. */
export function socketHoleVolume(params: BinParams): number {
  const holes = footHoles(params);
  if (!holes) return 0;
  const magnet = Math.PI * holes.magnetRadius ** 2;
  const screw = Math.PI * holes.screwRadius ** 2;
  const socketHeight = socketHeightMm(params.base.lowProfile);
  const pad = retainedPadHeight(params);
  const magnetDepth = magnet > 0 ? Math.min(params.base.magnetDepth, pad ?? socketHeight) : 0;
  const screwTop = Math.min(socketHeight, pad ?? socketHeight);
  const perSite =
    Math.max(magnet, screw) * magnetDepth + screw * Math.max(0, screwTop - magnetDepth);
  return perSite * holes.sites.length;
}

/**
 * Finds where a cup may open between the dividers and inside a wall that a pull
 * tab thickens: they stand on solid ground, as does a divider that one thickens.
 * Null where no such wall does.
 */
function openingsBetweenWalls(
  params: BinParams,
  interior: CompartmentInterior,
  floorThickness: number
): ((mouth: Rect) => readonly ConvexRegion[]) | null {
  const { compartments } = params;
  const { innerW, innerD, interiorHeight } = interior;
  const { offsetX, offsetY } = cutoutInterior(params);
  const placed = (region: ConvexRegion): ConvexRegion =>
    region.map(([x, y]) => [x + offsetX, y + offsetY]);
  const tab = centerTabFoot(params, {
    innerW,
    innerD,
    innerOffsetX: offsetX,
    innerOffsetY: offsetY,
    rimZ: binDimensions(params).wallHeight + interior.collarHeight,
    floorZ: floorThickness,
  });
  const tabFoot = tab ? placed(tab) : null;
  const construction = dividerConstruction(params, interior);
  if (construction === 'cut') {
    const cavities = fourSidedCavities(compartments, innerW, innerD)?.values() ?? [];
    const floors = [...cavities]
      .map(({ bl, br, tr, tl }) => placed([bl, br, tr, tl]))
      .flatMap((floor) => (tabFoot ? subtractRegion(floor, tabFoot) : [floor]));
    return spatialIndex(params, floors, boundsOf);
  }
  const inset = hasPullTabInset(params);
  if (construction === 'none' && !inset) return null;
  const inside = placed(interiorOutline(interior));
  const height = resolveCompartmentDividerHeight(
    compartments.dividerHeight,
    interiorHeight,
    dividersRiseIntoLip(params, interior)
  );
  const feet =
    construction === 'walls'
      ? [
          ...dividerFootprints(compartments, innerW, innerD, height).map(placed),
          ...(tabFoot ? [tabFoot] : []),
        ]
      : [];
  const feetNear = spatialIndex(params, feet, boundsOf);
  return (mouth) => {
    const within = inset ? intersectRegions(regionOf(mouth), inside) : regionOf(mouth);
    return feetNear(mouth).reduce<readonly ConvexRegion[]>(
      (open, foot) => open.flatMap((region) => subtractRegion(region, foot)),
      within.length > 0 ? [within] : []
    );
  };
}

function ribOpenings(cell: CellInfo, gridW: number, gridD: number): readonly ConvexRegion[] {
  const { centerX: x, centerY: y } = cell;
  const ribs = undersideRibs(cell, gridW, gridD);
  const half = UNDERSIDE_SUPPORT_RIB_MM / 2;
  const columns = ribs.acrossWidth
    ? [
        { x0: -FAR_MM, x1: x - half },
        { x0: x + half, x1: FAR_MM },
      ]
    : [{ x0: -FAR_MM, x1: FAR_MM }];
  const rows = ribs.acrossDepth
    ? [
        { y0: -FAR_MM, y1: y - half },
        { y0: y + half, y1: FAR_MM },
      ]
    : [{ y0: -FAR_MM, y1: FAR_MM }];
  return columns.flatMap((column) => rows.map((row) => regionOf({ ...column, ...row })));
}

type CupVolume = (cell: CellInfo, footW: number, footD: number) => number;

function cupVolume(
  params: BinParams,
  socketHeight: number,
  floorThickness: number,
  interior: CompartmentInterior
): CupVolume {
  const { base, wallThickness } = params;
  const relief = isUndersideRelief(base);
  const floorOpen = isLiteFloorOpen(params);
  const border = relief ? footWallMm(base) : wallThickness;
  // As `buildLightweightBase` shifts the cup in its foot: up off a closed
  // bottom, or down under a closed top.
  const plateMm = plateThicknessMm(wallThickness);
  const rise = relief || base.spacer ? 0 : floorOpen ? plateMm : -plateMm;
  const betweenWalls = floorOpen ? openingsBetweenWalls(params, interior, floorThickness) : null;
  const profile = footProfileFor(socketHeight);

  const holes = footHoles(params);
  const holeRadius = holes ? Math.max(holes.magnetRadius, holes.screwRadius) : 0;
  // A square of the pad's area, so that its overlap with the cup is exact.
  const padSide = Math.sqrt(Math.PI) * (holeRadius + HOLE_PAD_MARGIN_MM);
  const pads = holes?.sites.map(({ x, y }) => centredRect(x, y, padSide, padSide)) ?? [];
  const padsNear = spatialIndex(params, pads, (pad) => pad);
  const padTop = (retainedPadHeight(params) ?? socketHeight) - socketHeight;

  return (cell, footW, footD) => {
    const w = footW - 2 * border;
    const d = footD - 2 * border;
    if (w <= MIN_CUP_MM || d <= MIN_CUP_MM) return 0;
    const radius = footCornerRadius(w, d);
    const rectOf = ({ width, depth }: LoftSection): Rect =>
      centredRect(cell.centerX, cell.centerY, width, depth);
    const top: LoftSection = { width: w, depth: d, radius };
    const mouth = rectOf(top);
    const openings =
      betweenWalls?.(mouth) ??
      (relief && !base.halfSockets ? ribOpenings(cell, params.width, params.depth) : null);
    const open = (section: LoftSection): number =>
      Math.max(0, areaWithin(rectOf(section), openings) - (4 - Math.PI) * section.radius ** 2);
    const near = padsNear(mouth);
    const padded = (section: LoftSection): number =>
      near.reduce((sum, pad) => sum + areaWithin(intersection(pad, rectOf(section)), openings), 0);
    const swept = (area: (section: LoftSection) => number, to: number): number =>
      footLoftVolume(w, d, radius, profile, area, to);

    const bottom = socketHeight + Math.min(0, rise);
    const throughFloor = floorOpen ? Math.max(0, floorThickness - rise) : 0;
    const cup = swept(open, bottom) + open(top) * throughFloor;
    const aboveMouth = Math.min(throughFloor, Math.max(0, padTop - rise));
    const belowPads = swept(padded, Math.max(0, rise - padTop));
    const pad = swept(padded, bottom) - belowPads + padded(top) * aboveMouth;
    return cup - pad;
  };
}

export function socketBaseVolume(
  params: BinParams,
  feet: SocketFeet,
  floorThickness: number,
  interior: CompartmentInterior
): number {
  const { base } = params;
  const socketHeight = socketHeightMm(base.lowProfile);
  const profile = footProfileFor(socketHeight);
  const cup =
    base.lightweight || base.spacer
      ? cupVolume(params, socketHeight, floorThickness, interior)
      : null;
  const sum = (cells: readonly CellInfo[], cut: CupVolume | null): number =>
    cells.reduce((total, cell) => {
      const { w, d } = footSize(params, cell);
      const foot = footLoftVolume(w, d, footCornerRadius(w, d), profile);
      return total + foot - (cut?.(cell, w, d) ?? 0);
    }, 0);
  return sum(feet.own, cup) + sum(feet.overhanging, null);
}
