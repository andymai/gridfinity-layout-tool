/**
 * Analytical solid-volume estimation for standard gridfinity bins.
 *
 * Returns the SOLID material volume of a bin with default features
 * (perimeter walls + floor + base socket feet + stacking lip, single
 * compartment). Used by print-export to estimate filament for layout bins,
 * which only carry width/depth/height.
 *
 * The model is a three-term fit to ground-truth solid volumes measured from
 * the real OCCT generator (`measureVolume(getLastSolid())`):
 *
 *   V_solid ≈ perimeter · WALL_EFF · heightMm            (perimeter walls)
 *           + BASE_VOL_PER_CELL_AREA · cellArea · cells  (floor + base feet)
 *           + perimeter · LIP_AREA                        (stacking lip)
 *
 * It reproduces the generated geometry within ~2% across bins from 1×1×2u to
 * 4×4×6u (see standardBinVolume.test.ts for the documented ground-truth set).
 *
 * Two deliberate properties:
 * - The base term scales **per cell** (floor + feet), not per footprint-area-
 *   squared. An earlier `floor = innerArea × thickness` term over-grew with
 *   footprint and produced size-dependent error.
 * - Volume is **independent of nozzle size**. The bin's CAD wall is a fixed
 *   spec thickness; the user's nozzle changes how the slicer fills that wall
 *   and the print speed, never the part volume. Nozzle belongs to the time
 *   model only (see `scalePrintTime`).
 */

import { costPerKg } from './currency';
import {
  PLA_DENSITY,
  FILAMENT_AREA_MM2,
  OVERHEAD_MINUTES,
  MINUTES_PER_METER,
  scalePrintTime,
  type PrintSettings,
  DEFAULT_PRINT_SETTINGS,
} from './printSettings';
import { GRIDFINITY_SPEC } from './gridfinityGeometry';

/**
 * Effective solid wall cross-section thickness (mm) per unit of perimeter,
 * calibrated to OCCT geometry. Larger than the nominal spec wall (0.95mm)
 * because it absorbs outer corner rounding and the lip-region wall thickening.
 */
const WALL_EFF = 1.165;

/**
 * Floor + base socket feet material per unit of cell footprint area (mm³/mm²).
 * Per unit AREA so it scales to other grid pitches (half-pitch sockets, say)
 * without hardcoding the reference pitch.
 *
 * Re-derive by least squares over `OCCT_GROUND_TRUTH`, holding `WALL_EFF` and
 * `LIP_AREA`. Any change to the floor or the socket invalidates it.
 */
const BASE_VOL_PER_CELL_AREA = 6.1441;

/**
 * Volume of one detachable foot, per unit of cell footprint area (mm³/mm²), by
 * the solid it is: measured on the solids that `buildAssembledFeetSolids`
 * returns at spec pitch. `printEstimates.base.scenario` repeats the measurement.
 *
 * Per-area like every other term here, so it follows a custom pitch only
 * approximately: a foot is a strip and scales closer to a cell's SIDE.
 */
const DETACHABLE_FOOT_VOL_PER_CELL_AREA = {
  L: 0.9541,
  barEdge: 0.511,
  barCentred: 0.7171,
} as const;

/** Low-profile detachable feet against standard ones, by volume. */
export const LOW_PROFILE_DETACHABLE_FEET_SCALE = 0.793;

/** Material the detachable feet add back, by what each one actually is. */
export function detachableFeetVolume(
  kinds: readonly ('L' | 'barEdge' | 'barCentred')[],
  gridUnitMm: number,
  gridUnitMmY: number
): number {
  const area = gridUnitMm * gridUnitMmY;
  return kinds.reduce((sum, kind) => sum + DETACHABLE_FOOT_VOL_PER_CELL_AREA[kind] * area, 0);
}

/** Stacking-lip cross-sectional area (mm²) per unit of outer perimeter. */
const LIP_AREA = 0.223;

/**
 * Material a low-profile base removes, per unit of cell footprint area
 * (mm³/mm²). A single cell saves a little less than this: it has no shared foot
 * edge, so none of the underside relief.
 */
const LOW_PROFILE_SAVING_PER_CELL_AREA = 0.8162;

export interface StandardBinEstimate {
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
 * Estimate solid material volume (mm³) for a standard gridfinity bin.
 *
 * @param widthUnits - Bin width in grid units (e.g., 1, 1.5, 2)
 * @param depthUnits - Bin depth in grid units
 * @param heightUnits - Bin height in height units (includes base)
 * @param gridUnitMm - Grid unit size in mm (defaults to standard 42mm)
 * @param heightUnitMm - Height unit size in mm (defaults to standard 7mm)
 * @returns Solid volume in mm³
 */
export function estimateStandardBinVolume(
  widthUnits: number,
  depthUnits: number,
  heightUnits: number,
  gridUnitMm: number = GRIDFINITY_SPEC.GRID_SIZE,
  heightUnitMm: number = GRIDFINITY_SPEC.HEIGHT_UNIT,
  gridUnitMmY: number = gridUnitMm,
  lowProfile = false
): number {
  const outerW = widthUnits * gridUnitMm - GRIDFINITY_SPEC.TOLERANCE;
  const outerD = depthUnits * gridUnitMmY - GRIDFINITY_SPEC.TOLERANCE;
  const heightMm = heightUnits * heightUnitMm;
  if (outerW <= 0 || outerD <= 0 || heightMm <= 0) return 0;

  const perimeter = 2 * (outerW + outerD);
  const cellsArea = widthUnits * depthUnits * gridUnitMm * gridUnitMmY;
  const basePerArea = BASE_VOL_PER_CELL_AREA - (lowProfile ? LOW_PROFILE_SAVING_PER_CELL_AREA : 0);
  return perimeter * (WALL_EFF * heightMm + LIP_AREA) + basePerArea * cellsArea;
}

/**
 * Estimate full print details for a standard gridfinity bin.
 *
 * Convenience wrapper that converts the solid volume to filament length, mass,
 * print time, and cost. Volume (and therefore filament/mass/cost) is
 * independent of nozzle size; nozzle, layer height, and infill scale the print
 * TIME only.
 *
 * @param widthUnits - Bin width in grid units
 * @param depthUnits - Bin depth in grid units
 * @param heightUnits - Bin height in height units
 * @param settings - User print settings
 * @returns Full estimate with volume, mass, length, time, and cost
 */
export function estimateStandardBinFilament(
  widthUnits: number,
  depthUnits: number,
  heightUnits: number,
  settings: PrintSettings = DEFAULT_PRINT_SETTINGS,
  gridUnitMm: number = GRIDFINITY_SPEC.GRID_SIZE,
  heightUnitMm: number = GRIDFINITY_SPEC.HEIGHT_UNIT,
  gridUnitMmY: number = gridUnitMm,
  lowProfile = false
): StandardBinEstimate {
  const volumeMm3 = estimateStandardBinVolume(
    widthUnits,
    depthUnits,
    heightUnits,
    gridUnitMm,
    heightUnitMm,
    gridUnitMmY,
    lowProfile
  );

  return estimateFromVolume(volumeMm3, settings);
}

/**
 * Estimate filament from a MEASURED solid volume (mm³) — e.g. the Manifold
 * volume of an imported bin STL. More accurate than the standard-bin model
 * for arbitrary geometry: bin walls print solid, so measured solid volume ≈
 * extruded plastic (infill only matters for thick solid regions, which
 * Gridfinity bins barely have).
 */
export function estimateMeshFilament(
  volumeMm3: number,
  settings: PrintSettings = DEFAULT_PRINT_SETTINGS
): StandardBinEstimate {
  return estimateFromVolume(volumeMm3, settings);
}

function estimateFromVolume(volumeMm3: number, settings: PrintSettings): StandardBinEstimate {
  const volumeCm3 = volumeMm3 / 1000;
  const gramsFilament = volumeCm3 * PLA_DENSITY;
  const metersFilament = volumeMm3 / FILAMENT_AREA_MM2 / 1000;

  // Scale only the extrusion portion; overhead (bed heat, etc.) is constant.
  const baseExtrusionMinutes = metersFilament * MINUTES_PER_METER;
  const printTimeMinutes = OVERHEAD_MINUTES + scalePrintTime(baseExtrusionMinutes, settings);

  const cost = (gramsFilament / 1000) * costPerKg(settings);

  return {
    volumeMm3: Math.round(volumeMm3),
    gramsFilament: Math.round(gramsFilament * 10) / 10,
    metersFilament: Math.round(metersFilament * 100) / 100,
    printTimeMinutes: Math.round(printTimeMinutes),
    cost,
  };
}
