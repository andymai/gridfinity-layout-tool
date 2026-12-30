/**
 * Print estimate calculations for the bin designer.
 *
 * Analytically computes material volume from bin parameters,
 * then derives filament usage and print time estimates.
 *
 * Volume is computed as:
 *   shell + base socket + stacking lip + dividers + label tabs + scoop ramps
 *
 * This avoids expensive mesh-based volume integration.
 */

import { signedArea } from '@/shared/utils/polygon';
import { bodyMask } from '@/shared/utils/bodyShape';
import { baseWallHeight, socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams } from '@/features/bin-designer/types';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import {
  isNestingBase,
  isSocketlessBase,
  resolveTileFloorThickness,
  resolveTrayBottomConfig,
} from '@/features/bin-designer/types/base';
import { overhangExpansion, resolveOverhang, type ResolvedOverhang } from '@/shared/utils/overhang';
import { maskFootprint, rectFootprint, type ShellFootprint } from './printFootprint';
import { dividerSection } from './printDividers';
import { taperedWalls, type TaperedWalls } from './printTaper';
import { behindLowFront, lowFrontShellCut, lowFrontStops } from './printLowFrontVolume';
import { resolveLowFront, type LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { binDimensions } from '@/shared/utils/binDimensions';
import { isLiteFloorOpen, resolveBinFloorMm } from '@/shared/utils/slotMath';
import { builtCompartmentFloorRaiseMm, maxCompartmentFloorRaiseMm } from './compartmentFloorRaise';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import {
  getCompartmentBounds,
  straightWallShifts,
} from '@/features/bin-designer/utils/compartments';
import { isFeatureActive } from '@/shared/constraints';
import {
  DEFAULT_PRINT_SETTINGS,
  LOW_PROFILE_DETACHABLE_FEET_SCALE,
  detachableFeetVolume,
  estimateFilament,
  type PrintEstimate,
  type PrintSettings,
  type PrintVolume,
} from '@/shared/printSettings';
import {
  footCoreMm3,
  PLATE_SHELLS_MM,
  sideShellMm,
  wallCoreShare,
} from '@/shared/printSettings/filament';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { hasDetachableFeet, isRectangularCompartment } from '@/shared/types/bin';
import { footKind, resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import {
  resolveScoopProfile,
  resolveScoopPlacement,
  resolveScoopSides,
  resolveScoopLipOffset,
  computeInteriorHeight,
  scoopFrameHeights,
} from '@/shared/utils/scoopCalculations';
import { RIDGE_RELIEF_MM } from '@/shared/generation/generatorConstants';
import { maskToPolygon, isPartialMask } from '@/shared/utils/cellMask';
import {
  compartmentsBakeIntoShell,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import { cutoutDisplacementMm3, cutoutWallAreaMm2 } from '@/shared/utils/fitTestPlan';
import { computeLabelTabVolume, lipSupportArea } from './printLabelTabVolume';
import { computeInteriorFilletVolume } from './printInteriorFilletVolume';
import { raisedShapesCore, raisedShapesVolume } from './printRaisedShapeVolume';
import {
  footTopArea,
  socketBaseVolume,
  socketFeet,
  socketHoleVolume,
  type SocketFeet,
} from './printBaseVolume';
import {
  bodyShellVolume,
  nestingPlugFillVolume,
  slabVolume,
  traySkirtVolume,
} from './printShellVolume';
import { trayMagnetVolume } from './printTrayMagnets';
import {
  computeWallPatternReduction,
  computeFloorPatternReduction,
  effectiveDividerHeight,
} from './printPatternSavings';
/**
 * Computes print estimates from bin parameters.
 *
 * @param params - Complete bin parameter set
 * @param printSettings - User print settings (cost, layer height, infill)
 * @returns Print estimates including volume, mass, filament length, time, and cost
 */
export function estimatePrint(
  params: BinParams,
  printSettings: PrintSettings = DEFAULT_PRINT_SETTINGS
): PrintEstimate {
  const side = sideShellMm(printSettings.nozzleSizeMm);
  return estimateFilament(computeBinVolume(params, side), printSettings);
}

/**
 * Formats filament length for display.
 */
export function formatFilament(meters: number): string {
  if (meters < 1) return `${Math.round(meters * 100)}cm`;
  return `${meters.toFixed(1)}m`;
}

/**
 * The outline the body is built on. A custom shape keeps its
 * mask, in the body and lid builders alike.
 */
function bodyFootprint(params: BinParams, outerW: number, outerD: number): ShellFootprint {
  const mask = bodyMask(params);
  if (mask) {
    return maskFootprint(mask, params.gridUnitMm, params.gridUnitMmY ?? params.gridUnitMm);
  }
  return rectFootprint(outerW, outerD);
}

/**
 * The overhang to add to the bin's box: none on a custom shape, whose footprint
 * already holds it.
 */
function estimateOverhang(params: BinParams): ResolvedOverhang {
  return isPartialMask(params.cellMask)
    ? resolveOverhang(undefined)
    : resolveOverhang(params.overhang);
}

/** What the underside of a low-profile body is lifted by, everywhere but over its feet (mm³). */
function ridgeReliefVolume(
  params: BinParams,
  feet: SocketFeet,
  footprint: ShellFootprint,
  narrowed: (z0: number, z1: number) => number
): number {
  if (params.base.lowProfile !== true) return 0;
  const around = footprint.section(0, GRIDFINITY.BOX_CORNER_RADIUS) - footTopArea(params, feet);
  return Math.max(0, around * RIDGE_RELIEF_MM - narrowed(0, RIDGE_RELIEF_MM));
}

/**
 * A tray bin's lid skirt, with its retention magnets counted where the
 * generator places them, so an edge-magnet setting that a short wall cannot
 * take adds nothing here either. A solid nesting tray also keeps its plug's
 * interior.
 */
function trayBottomSkirt(
  params: BinParams,
  footprint: ShellFootprint,
  overhang: ResolvedOverhang
): number {
  const tray = resolveTrayBottomConfig(params.base.trayBottom, params.lid.retentionMagnet);
  const { floorZ } = binDimensions(params);
  const skirt =
    traySkirtVolume(footprint, tray, params.heightUnitMm, floorZ) +
    trayMagnetVolume(params, overhang);
  return params.base.solid && isNestingBase(params.base)
    ? skirt + nestingPlugFillVolume(footprint, floorZ)
    : skirt;
}

/**
 * The solid volume of the bin as the worker builds it: the body's shell, the
 * feet or the skirt under it, and each feature that adds or removes material.
 * Cutouts in walls and handles are left out.
 *
 * Its core is what of that is thick. Each term here that adds or removes a thick
 * part changes both.
 */
function computeBinVolume(params: BinParams, sideMm: number): PrintVolume {
  const wallThickness =
    Number.isFinite(params.wallThickness) && params.wallThickness > 0
      ? params.wallThickness
      : GRIDFINITY.WALL_THICKNESS;
  // Y axis uses gridUnitMmY when set (non-square grid); otherwise it equals the
  // X pitch, so square bins are unchanged.
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const overhang = estimateOverhang(params);
  const growth = overhangExpansion(overhang);
  const outerW = params.width * params.gridUnitMm - GRIDFINITY.TOLERANCE + growth.addW;
  const outerD = params.depth * gridUnitMmY - GRIDFINITY.TOLERANCE + growth.addD;
  const totalH = params.height * params.heightUnitMm;
  const wallHeight = baseWallHeight(params.base, totalH);
  const floorThickness = resolveBinFloorMm({ ...params, wallThickness });
  const socketless = isSocketlessBase(params.base.style);
  const footprint = bodyFootprint(params, outerW, outerD);
  const feet = socketless ? null : socketFeet(params, overhang);

  // The geometry follows the PLAN, not the flag: with detachable feet requested
  // but no pocket-aligned whole cell to anchor one (a half-lattice 1-wide bin),
  // the plan places nothing and the pipeline keeps the integral socket.
  const detachablePlacements = hasDetachableFeet(params.base)
    ? resolveDetachableFeet(params).placements
    : [];
  const feetDetach = detachablePlacements.length > 0;
  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;
  const collarMm = Math.max(0, params.extraWallHeightMm ?? 0);
  // A pull tab thickens its wall, so the dividers stand in a smaller interior than the shell's.
  const interior: CompartmentInterior = {
    ...cutoutInterior({ ...params, wallThickness }),
    interiorHeight: computeInteriorHeight(
      wallHeight,
      params.base.stackingLip,
      GRIDFINITY.LIP_SMALL_TAPER
    ),
    collarHeight: collarMm,
  };
  const floorArea = footprint.section(0, GRIDFINITY.BOX_CORNER_RADIUS);
  const isTile = params.base.tile === true && !socketless;
  const floor = isTile ? resolveTileFloorThickness(params.wallThickness) : floorThickness;
  const floorCoreMm = isLiteFloorOpen(params) ? 0 : floor - PLATE_SHELLS_MM;
  /** A fill has the floor under it for its bottom shell, and makes up for one that is too thin. */
  let missingShellMm = Math.max(0, -floorCoreMm);
  let floorHoleCore = Math.max(0, floorCoreMm) / floor;
  let base = 0;
  let core = floorArea * Math.max(0, floorCoreMm);
  if (params.base.style === 'lid') {
    base = trayBottomSkirt(params, footprint, overhang);
    if (params.base.solid && isNestingBase(params.base)) {
      core += nestingPlugFillVolume(footprint, binDimensions(params).floorZ);
    }
  } else if (feetDetach) {
    base =
      detachableFeetVolume(detachablePlacements.map(footKind), params.gridUnitMm, gridUnitMmY) *
      (params.base.lowProfile === true ? LOW_PROFILE_DETACHABLE_FEET_SCALE : 1);
    core += base * DETACHABLE_FOOT_CORE;
  } else if (feet) {
    const holes = socketHoleVolume(params);
    base = socketBaseVolume(params, feet, floorThickness, interior) - holes;
    if (params.base.lightweight || params.base.spacer) {
      core += feetCoreVolume(params, feet.overhanging, floor, sideMm);
    } else {
      core = feetCoreVolume(params, [...feet.own, ...feet.overhanging], floor, sideMm);
      core -= holes * HOLE_CORE;
      missingShellMm = 0;
      floorHoleCore = FOOT_HOLE_CORE;
    }
  }

  const relief = (bodyHeight: number): number => {
    const walls = taperedWalls(overhang.taper, bodyHeight, wallThickness);
    const narrowed = (z0: number, z1: number): number => walls.relief(outerW, outerD, z0, z1);
    return (
      narrowed(0, bodyHeight) + (feet ? ridgeReliefVolume(params, feet, footprint, narrowed) : 0)
    );
  };

  // A base-only bin is a slab on its feet. Its `height` is inert, and the
  // constraint engine rules out each feature below.
  if (isTile) {
    const volumeMm3 = base + slabVolume(footprint, floor, params.base.stackingLip) - relief(floor);
    return { volumeMm3, coreMm3: Math.max(0, core) };
  }

  const wallTop = wallHeight + collarMm;
  const walls = taperedWalls(overhang.taper, wallTop, wallThickness);
  let volume =
    base +
    bodyShellVolume(
      footprint,
      wallTop,
      wallThickness,
      floorThickness,
      params.base.stackingLip,
      params.base.solid ? params.cutoutConfig.topOffset + collarMm : wallTop - floorThickness
    ) -
    relief(wallTop) +
    walls.relief(innerW, innerD, floorThickness, wallTop);

  const lowFront = resolveLowFront({ ...params, wallThickness });
  const opened = lowFront
    ? lowFrontShellCut(lowFront, walls, wallThickness, params.base.stackingLip)
    : null;
  if (opened) volume -= opened.volumeMm3;

  // A solid bin fills the cavity the shell model leaves empty. Without this
  // term every solid bin was priced as the hollow one it is not — measured at
  // 3.1x to 5.3x low across sizes, and completely unmoved by cutouts, so a
  // shadow board reported the same figure however much was carved out of it.
  const fill = solidFill(params, outerW, outerD, wallThickness, walls);
  volume += fill.volumeMm3;

  const dividerShare = wallCoreShare(params.compartments.thickness, sideMm);
  // Divider volumes (standard style only — slotted/solid don't use interior dividers)
  if (params.style === 'standard') {
    const dividers = computeDividerVolume(
      params,
      walls,
      interior,
      floorThickness,
      wallTop,
      lowFront
    );
    const raised = raisedFloors(params, outerW, outerD, wallThickness);
    const room = interior.interiorHeight - floorThickness;
    volume += dividers + raised.volumeMm3 + raisedShapesVolume(params, room);
    core += dividers * dividerShare;
    core += Math.max(0, raised.volumeMm3 - raised.areaMm2 * missingShellMm);
    core += raisedShapesCore(params, room, sideMm, missingShellMm);
  }

  // Label tabs (shelf + support structure)
  if (isFeatureActive(params, 'label')) {
    volume += computeLabelTabVolume(params, outerW, outerD, wallThickness);
  }

  // Scoop ramps are fused into the wall-floor corner of each compartment.
  if (isFeatureActive(params, 'scoop')) {
    const scoops = computeScoopVolume(params, outerW, outerD);
    volume += scoops;
    core += scoops * SCOOP_CORE;
  }

  if (isFeatureActive(params, 'interiorFillet')) {
    volume += computeInteriorFilletVolume(params, outerW, outerD);
  }

  // Wall pattern: perforation reduces wall material (all pattern types).
  const wallShare = wallCoreShare(wallThickness, sideMm);
  if (params.wallPattern.enabled) {
    const openings = computeWallPatternReduction(
      params,
      outerW,
      outerD,
      totalH,
      wallThickness,
      GRIDFINITY.BASE_HEIGHT
    );
    volume -= openings.wallsMm3 + openings.dividersMm3;
    core -= openings.wallsMm3 * wallShare * HOLE_CORE;
    core -= openings.dividersMm3 * dividerShare * HOLE_CORE;
  }

  const floorHoles = computeFloorPatternReduction(
    params,
    innerW,
    innerD,
    floorThickness,
    feet?.own ?? [],
    feetDetach
  );
  volume -= floorHoles;
  core -= floorHoles * floorHoleCore;

  const wallArea = floorArea - footprint.section(wallThickness, innerCornerRadius(wallThickness));
  const filledWall = wallArea * fill.heightMm;
  // The wall around a fill is one with it, so only its outside has a shell. Pockets
  // can leave no fill, but the wall has its own core all the same.
  core += Math.max(
    filledWall * wallShare,
    filledWall * (1 - sideMm / wallThickness) +
      fill.volumeMm3 -
      fill.areaMm2 * missingShellMm -
      fill.pocketWallMm2 * sideMm
  );
  core += wallArea * Math.max(0, wallTop - floorThickness - fill.heightMm) * wallShare;
  if (opened) core -= opened.wallMm3 * wallShare;
  return { volumeMm3: Math.max(0, volume), coreMm3: Math.max(0, core) };
}

/** Shares of a part's volume that are core. */
const DETACHABLE_FOOT_CORE = 0.32;
const SCOOP_CORE = 0.85;
/** A hole takes the shell around it from the core as well. */
const HOLE_CORE = 1.5;
/** The holes of a floor pattern through a foot are wider, with less shell for their size. */
const FOOT_HOLE_CORE = 1.1;

const innerCornerRadius = (wall: number): number =>
  Math.max(0, GRIDFINITY.BOX_CORNER_RADIUS - wall);

/** The core of the feet that are part of the bin, with the floor over them. */
function feetCoreVolume(
  params: BinParams,
  feet: readonly CellInfo[],
  floorThickness: number,
  sideMm: number
): number {
  const pitchX = params.gridUnitMm;
  const pitchY = params.gridUnitMmY ?? pitchX;
  const height = socketHeightMm(params.base.lowProfile) + floorThickness;
  return feet.reduce(
    (sum, { widthUnits, depthUnits }) =>
      sum + footCoreMm3(widthUnits * pitchX, depthUnits * pitchY, height, sideMm),
    0
  );
}
/**
 * Fraction of the nominal cavity prism a solid fill actually occupies.
 *
 * The prism overstates: the interior corners are rounded and the stacking lip's
 * taper eats the top of the fill. Fitted against generated geometry, never
 * derived from the profile — `printEstimates.solidFill.scenario`
 * regenerates 2x2x3u, 2x2x6u and 3x2x4u solid bins, with and without cutouts,
 * and takes `meshVolume`. At this value the worst residual is 0.6%; the raw
 * prism runs 2.4% high. Re-run that test before changing it.
 */
const SOLID_FILL_EFFICIENCY = 0.988;

interface SolidFill {
  readonly volumeMm3: number;
  readonly heightMm: number;
  /** Of its bottom, which a pocket does not reach. */
  readonly areaMm2: number;
  /** The walls of its pockets. */
  readonly pocketWallMm2: number;
}

const NO_FILL: SolidFill = { volumeMm3: 0, heightMm: 0, areaMm2: 0, pocketWallMm2: 0 };

/**
 * Material filling a solid bin's cavity, less whatever its cutouts carve back.
 *
 * The shell model this file is built on prices walls, base and lip — every bin
 * is a hollow box to it. A solid bin is that box with the cavity filled, and
 * nothing else here adds it, so before this term a solid bin was reported at
 * 19-35% of its real volume and a shadow board's estimate never moved however
 * many pockets were cut into it.
 *
 * The fill runs from the top of the floor slab to the fill surface, which
 * `cutoutConfig.topOffset` lowers. Cutout displacement comes from the fit-test
 * plan so the card and the bin it is compared against price a pocket the same
 * way.
 */
function solidFill(
  params: BinParams,
  outerW: number,
  outerD: number,
  wallThickness: number,
  walls: TaperedWalls
): SolidFill {
  // `base.solid` alone, as `deriveDimensions` reads it. The constraint engine
  // keeps `style` in lockstep, but a crafted design can carry `style: 'solid'`
  // without it, and that one exports hollow.
  if (!params.base.solid) return NO_FILL;

  const wallHeight = baseWallHeight(params.base, params.height * params.heightUnitMm);
  // From the FLOOR's top, not the wall's: the `base` component already prices
  // material up to `binFloorMm`, so a fill starting at `wallThickness` counts
  // the difference twice. Resolved from `params.wallThickness` rather than the
  // style constant above, because that is what the pipeline resolves it from —
  // they part company once a wall exceeds the spec floor.
  const floorThickness = resolveBinFloorMm(params);
  const fillHeight = wallHeight - floorThickness - Math.max(0, params.cutoutConfig.topOffset);
  if (fillHeight <= 0) return NO_FILL;

  const innerW = Math.max(0, outerW - 2 * wallThickness);
  const innerD = Math.max(0, outerD - 2 * wallThickness);
  let fill =
    (innerW * innerD * fillHeight -
      walls.relief(innerW, innerD, floorThickness, floorThickness + fillHeight)) *
    SOLID_FILL_EFFICIENCY;

  // The fill of a custom shape is its outline's share of the bounding box. An
  // overhang can take that share past 1.
  const mask = bodyMask(params);
  if (mask) {
    const area = maskToPolygon(mask).reduce((sum, loop) => sum + signedArea(loop), 0);
    fill *= area / (params.width * params.depth);
  }

  return {
    volumeMm3: Math.max(0, fill - cutoutDisplacementMm3(params, fillHeight)),
    heightMm: fillHeight,
    areaMm2: fill / fillHeight,
    pocketWallMm2: cutoutWallAreaMm2(params, fillHeight),
  };
}

/**
 * Volume of the slabs under raised compartments. Cell footprints rather than
 * cavity footprints: the divider insets are a couple of percent of a slab.
 */
function raisedFloors(
  params: BinParams,
  outerW: number,
  outerD: number,
  wallThickness: number
): { readonly volumeMm3: number; readonly areaMm2: number } {
  const raises = params.compartments.floorRaises;
  if (!raises) return { volumeMm3: 0, areaMm2: 0 };
  const ceiling = maxCompartmentFloorRaiseMm(params);
  const { cols, rows, cells } = params.compartments;
  const cellArea = ((outerW - 2 * wallThickness) / cols) * ((outerD - 2 * wallThickness) / rows);
  let volumeMm3 = 0;
  let areaMm2 = 0;
  for (const id of cells) {
    const raise = raises[id];
    if (typeof raise !== 'number' || raise <= 0) continue;
    volumeMm3 += cellArea * Math.min(raise, ceiling);
    areaMm2 += cellArea;
  }
  return { volumeMm3, areaMm2 };
}

/**
 * The dividers above the floor, cut off where a tapered wall comes in. The
 * dividers that the body is cut around reach the wall's top, past the interior
 * ceiling that `effectiveDividerHeight` stops at.
 */
function computeDividerVolume(
  params: BinParams,
  walls: TaperedWalls,
  interior: CompartmentInterior,
  floorThickness: number,
  wallTop: number,
  lowFront: LowFrontPlan | null
): number {
  const section = dividerSection(params, interior);
  if (!section) return 0;
  const { innerW, innerD } = interior;
  const top = compartmentsBakeIntoShell(params, interior)
    ? wallTop
    : effectiveDividerHeight(params);
  const sectionAt = (z: number): number => {
    const { left, right, front, back } = walls.insetsAt(z);
    const within = {
      x0: left - innerW / 2,
      x1: innerW / 2 - right,
      y0: front - innerD / 2,
      y1: innerD / 2 - back,
    };
    return section(lowFront ? behindLowFront(lowFront, within, z) : within, top - z);
  };
  const stops = lowFront ? lowFrontStops(lowFront, floorThickness, top) : [floorThickness, top];
  return stops
    .slice(1)
    .reduce((sum, stop, i) => sum + walls.overHeight(stops[i], stop, sectionAt), 0);
}

/**
 * Material the scoop ramps add: the wedge under each arc, spanning the merged
 * extent of every compartment the builder actually ramps. Mirrors
 * `buildScoopRamps` compartment by compartment: standard style only, one ramp
 * per rectangular, untilted compartment on the chosen side, placed on the
 * design's own wall thickness (the style constant above is what the shell model
 * was calibrated on; the pipeline builds `params.wallThickness`). A curved arc
 * leaves (1 − π/4)·run·height under it, a straight bevel half the rectangle;
 * a ramp with a lip filler also climbs to the wall top across `lipOffset`,
 * less the lip support it lands inside. A ramp on an interior
 * side starts on the divider's face, and its span ends on the side dividers'
 * centrelines, so the half-thickness it shares with each end divider is
 * already priced there and comes off here.
 */
function computeScoopVolume(params: BinParams, outerW: number, outerD: number): number {
  if (params.style !== 'standard') return 0;
  const { rows, cols, cells, thickness } = params.compartments;
  const wall = params.wallThickness;

  const innerW = outerW - 2 * wall;
  const innerD = outerD - 2 * wall;

  const hasLip = params.base.stackingLip;
  const totalH = params.height * params.heightUnitMm;
  const boxWallHeight = baseWallHeight(params.base, totalH);
  const floorZ = resolveBinFloorMm(params);
  const boxInteriorHeight = computeInteriorHeight(
    boxWallHeight,
    hasLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  const sides = resolveScoopSides(params.scoop);
  const grid = { cols, rows, innerW, innerD };

  let volume = 0;
  const seen = new Set<number>();
  for (const compId of cells) {
    if (seen.has(compId)) continue;
    seen.add(compId);
    if (!isRectangularCompartment(params.compartments, compId)) continue;
    const bounds = getCompartmentBounds(params.compartments, compId);
    if (!bounds) continue;
    const shifts = straightWallShifts(params.compartments, compId, bounds);
    if (!shifts) continue;
    const frame = scoopFrameHeights(
      boxWallHeight,
      boxInteriorHeight,
      floorZ + builtCompartmentFloorRaiseMm(params, compId)
    );

    // Summed per wall. Ramps on adjacent walls share the corner between them,
    // which this counts twice — under 1% of a bin's volume at the worst case
    // (all four walls), and well inside what an estimate built from wedge areas
    // and a void fraction already claims.
    for (const side of sides) {
      const { span, depth, isOuter } = resolveScoopPlacement(side, bounds, grid, shifts);
      const lipOffset = resolveScoopLipOffset(
        params.scoop,
        depth,
        isOuter,
        hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        wall
      );
      const profile = resolveScoopProfile(
        params.scoop,
        depth,
        isOuter,
        hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        lipOffset
      );
      if (!profile) continue;

      const wedge =
        profile.style === 'curved'
          ? (1 - Math.PI / 4) * profile.run * profile.height
          : 0.5 * profile.run * profile.height;
      const lipStrip = lipOffset > 0 ? lipOffset * frame.wallHeight - lipSupportArea(wall) : 0;
      const dividerEnds =
        side === 'front' || side === 'back'
          ? (bounds.minCol > 0 ? 1 : 0) + (bounds.maxCol < cols - 1 ? 1 : 0)
          : (bounds.minRow > 0 ? 1 : 0) + (bounds.maxRow < rows - 1 ? 1 : 0);
      const exposedSpan = Math.max(0, span - (thickness / 2) * dividerEnds);
      volume += (wedge + lipStrip) * exposedSpan;
    }
  }
  return volume;
}
