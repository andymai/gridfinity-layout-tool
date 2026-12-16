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

import { baseWallHeight } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams } from '@/features/bin-designer/types';
import {
  isNestingBase,
  isSocketlessBase,
  resolveTileFloorThickness,
  resolveTrayBottomConfig,
} from '@/features/bin-designer/types/base';
import { retentionBossRadius, retentionMagnetInset } from '@/features/bin-designer/types/lid';
import { retentionMagnetPositions } from '@/shared/utils/retentionMagnetPlacement';
import {
  hasOverhang,
  overhangExpansion,
  resolveOverhang,
  taperInsetAt,
  type ResolvedOverhang,
  type ResolvedTaper,
} from '@/shared/utils/overhang';
import { maskFootprint, rectFootprint, type ShellFootprint } from './printFootprint';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { builtCompartmentFloorRaiseMm, maxCompartmentFloorRaiseMm } from './compartmentFloorRaise';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import {
  getCompartmentBounds,
  straightWallShifts,
} from '@/features/bin-designer/utils/compartments';
import { isFeatureActive } from '@/shared/constraints';
import {
  PLA_DENSITY,
  FILAMENT_AREA_MM2,
  OVERHEAD_MINUTES,
  MINUTES_PER_METER,
  DEFAULT_PRINT_SETTINGS,
  scalePrintTime,
  LOW_PROFILE_DETACHABLE_FEET_SCALE,
  detachableFeetVolume,
  type PrintSettings,
} from '@/shared/printSettings';
import { costPerKg } from '@/shared/printSettings/currency';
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
import { countFilled, isPartialMask } from '@/shared/utils/cellMask';
import { compartmentsBakeIntoShell } from '@/shared/utils/compartmentCavities';
import { cutoutDisplacementMm3 } from '@/shared/utils/fitTestPlan';
import { computeLabelTabVolume, lipSupportArea } from './printLabelTabVolume';
import { computeInteriorFilletVolume } from './printInteriorFilletVolume';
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
import {
  computeWallPatternReduction,
  computeFloorPatternReduction,
  dividerCrossings,
  dividerSegments,
  effectiveDividerHeight,
} from './printPatternSavings';
export interface PrintEstimate {
  /** Estimated material volume in mm³ */
  readonly volumeMm3: number;
  /** Estimated filament mass in grams */
  readonly gramsFilament: number;
  /** Estimated filament length in meters */
  readonly metersFilament: number;
  /** Estimated print time in minutes */
  readonly printTimeMinutes: number;
  /** Estimated cost, in the currency of the print settings */
  readonly cost: number;
}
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
  return estimateFromVolume(computeBinVolume(params), printSettings);
}

/**
 * Filament, time and cost for a known material volume.
 *
 * Split out of {@link estimatePrint} for callers that measure a volume some
 * other way — the fit-test card is a slice of a bin, which `computeBinVolume`
 * has no way to describe. Scaling a bin's finished estimate by a mass ratio is
 * NOT equivalent: {@link OVERHEAD_MINUTES} is a flat 16 minutes of bed heat and
 * homing that does not shrink with the part, so a card at a fifth of a bin's
 * mass came out about 20% under its real time.
 */
export function estimateFromVolume(
  volumeMm3: number,
  printSettings: PrintSettings = DEFAULT_PRINT_SETTINGS
): PrintEstimate {
  const volumeCm3 = volumeMm3 / 1000; // mm³ → cm³
  const gramsFilament = volumeCm3 * PLA_DENSITY;
  const metersFilament = volumeMm3 / FILAMENT_AREA_MM2 / 1000; // mm³ → mm length → m

  // Scale only the extrusion portion; overhead (bed heat, etc.) is constant
  const baseExtrusionMinutes = metersFilament * MINUTES_PER_METER;
  const printTimeMinutes = OVERHEAD_MINUTES + scalePrintTime(baseExtrusionMinutes, printSettings);

  const cost = (gramsFilament / 1000) * costPerKg(printSettings);

  return {
    volumeMm3: Math.round(volumeMm3),
    gramsFilament: Math.round(gramsFilament * 10) / 10,
    metersFilament: Math.round(metersFilament * 100) / 100,
    printTimeMinutes: Math.round(printTimeMinutes),
    cost,
  };
}

/**
 * Formats print time as human-readable string.
 */
export function formatPrintTime(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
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
  if (isPartialMask(params.cellMask)) {
    return maskFootprint(
      params.cellMask,
      params.gridUnitMm,
      params.gridUnitMmY ?? params.gridUnitMm
    );
  }
  return rectFootprint(outerW, outerD);
}

/**
 * The overhang the body is built with: none on a custom shape, as
 * `deriveDimensions` and `resolveLidInputs` resolve it.
 */
function estimateOverhang(params: BinParams): ResolvedOverhang {
  return isPartialMask(params.cellMask)
    ? resolveOverhang(undefined)
    : resolveOverhang(params.overhang);
}

const HEIGHT_STEPS = 16;

/** Sampled apart below and above the taper band, so a short band under a tall wall still counts. */
function overHeight(
  z0: number,
  z1: number,
  taper: ResolvedTaper | null,
  section: (z: number) => number
): number {
  const bandTop = Math.min(Math.max(taper?.bandHeight ?? z0, z0), z1);
  let volume = 0;
  for (const [from, to] of [
    [z0, bandTop],
    [bandTop, z1],
  ]) {
    const dz = (to - from) / HEIGHT_STEPS;
    for (let i = 0; i < HEIGHT_STEPS; i++) volume += section(from + (i + 0.5) * dz) * dz;
  }
  return volume;
}

/**
 * What a tapered overhang takes off a `w` by `d` column between `z0` and `z1`
 * above the body bottom. Each height is narrowed on both axes before the two
 * are multiplied: two adjacent tapered walls share their corner rather than
 * each taking it.
 */
function taperRelief(
  overhang: ResolvedOverhang,
  w: number,
  d: number,
  z0: number,
  z1: number,
  wallHeight: number
): number {
  const taper = overhang.taper;
  if (!taper || z1 <= z0) return 0;
  return overHeight(z0, z1, taper, (z) => {
    const inset = (side: number): number => taperInsetAt(taper, side, z, wallHeight);
    const narrowW = Math.max(0, w - inset(taper.left) - inset(taper.right));
    const narrowD = Math.max(0, d - inset(taper.front) - inset(taper.back));
    return w * d - narrowW * narrowD;
  });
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
  const { diameter, edgeMagnets } = tray.retentionMagnet;
  const magnets =
    tray.attachment === 'magnetic' && !footprint.polygon
      ? retentionMagnetPositions(
          params.width,
          params.depth,
          params.gridUnitMm,
          params.gridUnitMmY ?? params.gridUnitMm,
          retentionMagnetInset(diameter),
          edgeMagnets,
          retentionBossRadius(diameter),
          hasOverhang(overhang) ? overhangExpansion(overhang) : null
        ).length
      : 0;
  const skirt = traySkirtVolume(footprint, tray, magnets, params.heightUnitMm);
  return params.base.solid && isNestingBase(params.base)
    ? skirt + nestingPlugFillVolume(footprint, tray, params.heightUnitMm)
    : skirt;
}

/**
 * The solid volume of the bin as the worker builds it: the body's shell, the
 * feet or the skirt under it, and each feature that adds or removes material.
 * Cutouts in walls and handles are left out.
 */
function computeBinVolume(params: BinParams): number {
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
  let base = 0;
  if (params.base.style === 'lid') {
    base = trayBottomSkirt(params, footprint, overhang);
  } else if (feetDetach) {
    base =
      detachableFeetVolume(detachablePlacements.map(footKind), params.gridUnitMm, gridUnitMmY) *
      (params.base.lowProfile === true ? LOW_PROFILE_DETACHABLE_FEET_SCALE : 1);
  } else if (feet) {
    base = socketBaseVolume(params, feet, floorThickness) - socketHoleVolume(params);
  }

  const relief = (bodyHeight: number): number => {
    const narrowed = (z0: number, z1: number): number =>
      taperRelief(overhang, outerW, outerD, z0, z1, bodyHeight);
    return (
      narrowed(0, bodyHeight) + (feet ? ridgeReliefVolume(params, feet, footprint, narrowed) : 0)
    );
  };

  // A base-only bin is a slab on its feet. Its `height` is inert, and the
  // constraint engine rules out each feature below.
  if (params.base.tile === true && !socketless) {
    const slab = resolveTileFloorThickness(params.wallThickness);
    return base + slabVolume(footprint, slab, params.base.stackingLip) - relief(slab);
  }

  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;
  const collarMm = Math.max(0, params.extraWallHeightMm ?? 0);
  const wallTop = wallHeight + collarMm;
  let volume =
    base +
    bodyShellVolume(footprint, wallTop, wallThickness, floorThickness, params.base.stackingLip) -
    relief(wallTop) +
    taperRelief(overhang, innerW, innerD, floorThickness, wallTop, wallTop);

  // A solid bin fills the cavity the shell model leaves empty. Without this
  // term every solid bin was priced as the hollow one it is not — measured at
  // 3.1x to 5.3x low across sizes, and completely unmoved by cutouts, so a
  // shadow board reported the same figure however much was carved out of it.
  volume += solidFillVolume(params, outerW, outerD, wallThickness, overhang, wallTop);

  // Divider volumes (standard style only — slotted/solid don't use interior dividers)
  if (params.style === 'standard') {
    volume += computeDividerVolume(params, overhang, innerW, innerD, floorThickness, wallTop);
    volume += raisedFloorVolume(params, outerW, outerD, wallThickness);
  }

  // Label tabs (shelf + support structure)
  if (isFeatureActive(params, 'label')) {
    volume += computeLabelTabVolume(params, outerW, outerD, wallThickness);
  }

  // Scoop ramps are fused into the wall-floor corner of each compartment.
  if (isFeatureActive(params, 'scoop')) {
    volume += computeScoopVolume(params, outerW, outerD);
  }

  if (isFeatureActive(params, 'interiorFillet')) {
    volume += computeInteriorFilletVolume(params, outerW, outerD);
  }

  // Wall pattern: perforation reduces wall material (all pattern types).
  if (params.wallPattern.enabled) {
    volume -= computeWallPatternReduction(
      params,
      outerW,
      outerD,
      totalH,
      wallThickness,
      GRIDFINITY.BASE_HEIGHT
    );
  }

  volume -= computeFloorPatternReduction(
    params,
    innerW,
    innerD,
    floorThickness,
    feet?.own ?? [],
    feetDetach
  );

  return Math.max(0, volume);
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
function solidFillVolume(
  params: BinParams,
  outerW: number,
  outerD: number,
  wallThickness: number,
  overhang: ResolvedOverhang,
  wallTop: number
): number {
  // `base.solid` alone, as `deriveDimensions` reads it. The constraint engine
  // keeps `style` in lockstep, but a crafted design can carry `style: 'solid'`
  // without it, and that one exports hollow.
  if (!params.base.solid) return 0;

  const wallHeight = baseWallHeight(params.base, params.height * params.heightUnitMm);
  // From the FLOOR's top, not the wall's: the `base` component already prices
  // material up to `binFloorMm`, so a fill starting at `wallThickness` counts
  // the difference twice. Resolved from `params.wallThickness` rather than the
  // style constant above, because that is what the pipeline resolves it from —
  // they part company once a wall exceeds the spec floor.
  const floorThickness = resolveBinFloorMm(params);
  const fillHeight = wallHeight - floorThickness - Math.max(0, params.cutoutConfig.topOffset);
  if (fillHeight <= 0) return 0;

  const innerW = Math.max(0, outerW - 2 * wallThickness);
  const innerD = Math.max(0, outerD - 2 * wallThickness);
  // Sampled over the band only: above it the inset is zero.
  const taperTop = Math.min(floorThickness + fillHeight, overhang.taper?.bandHeight ?? 0, wallTop);
  let fill =
    (innerW * innerD * fillHeight -
      taperRelief(overhang, innerW, innerD, floorThickness, taperTop, wallTop)) *
    SOLID_FILL_EFFICIENCY;

  // A partial mask carves whole cells out of the footprint, so the fill shrinks
  // with the cell count rather than with the bounding box.
  if (isPartialMask(params.cellMask)) {
    const { cols, rows } = params.cellMask;
    if (cols * rows > 0) fill *= countFilled(params.cellMask) / (cols * rows);
  }

  return Math.max(0, fill - cutoutDisplacementMm3(params, fillHeight));
}

/**
 * Volume of the slabs under raised compartments. Cell footprints rather than
 * cavity footprints: the divider insets are a couple of percent of a slab.
 */
function raisedFloorVolume(
  params: BinParams,
  outerW: number,
  outerD: number,
  wallThickness: number
): number {
  const raises = params.compartments.floorRaises;
  if (!raises) return 0;
  const ceiling = maxCompartmentFloorRaiseMm(params);
  const { cols, rows, cells } = params.compartments;
  const cellArea = ((outerW - 2 * wallThickness) / cols) * ((outerD - 2 * wallThickness) / rows);
  let volume = 0;
  for (const id of cells) {
    const raise = raises[id];
    if (typeof raise === 'number' && raise > 0) volume += cellArea * Math.min(raise, ceiling);
  }
  return volume;
}

/**
 * The dividers above the floor, cut off where a tapered wall comes in. The
 * dividers that the body is cut around reach the wall's top, past the interior
 * ceiling that `effectiveDividerHeight` stops at.
 */
function computeDividerVolume(
  params: BinParams,
  overhang: ResolvedOverhang,
  innerW: number,
  innerD: number,
  floorThickness: number,
  wallTop: number
): number {
  const { thickness } = params.compartments;
  const segments = dividerSegments(params, innerW, innerD);
  if (segments.length === 0) return 0;
  const collarHeight = Math.max(0, params.extraWallHeightMm ?? 0);
  const interiorHeight = computeInteriorHeight(
    wallTop - collarHeight,
    params.base.stackingLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  const interior = { innerW, innerD, interiorHeight, collarHeight };
  const top = compartmentsBakeIntoShell(params, interior)
    ? wallTop
    : effectiveDividerHeight(params);
  if (top <= floorThickness) return 0;

  const crossings = dividerCrossings(params) * thickness ** 2;
  const taper = overhang.taper;
  return overHeight(floorThickness, top, taper, (z) => {
    const inset = (side: number): number => (taper ? taperInsetAt(taper, side, z, wallTop) : 0);
    const x0 = -innerW / 2 + inset(taper?.left ?? 0);
    const x1 = innerW / 2 - inset(taper?.right ?? 0);
    const y0 = -innerD / 2 + inset(taper?.front ?? 0);
    const y1 = innerD / 2 - inset(taper?.back ?? 0);
    const length = segments.reduce((sum, { axis, at, from, to }) => {
      const [low, high, start, end] = axis === 'x' ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
      if (at <= low || at >= high) return sum;
      return sum + Math.max(0, Math.min(to, end) - Math.max(from, start));
    }, 0);
    return Math.max(0, length * thickness - crossings);
  });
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

export interface WallPatternSavings {
  readonly savingsPercent: number;
  readonly patternEstimate: PrintEstimate;
  readonly standardEstimate: PrintEstimate;
}
