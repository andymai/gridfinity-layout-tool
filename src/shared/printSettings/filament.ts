/**
 * From a print's volume to its plastic, time and cost.
 *
 * A slicer lays its shells solid and gives the rest, the core, infill. The walls
 * of a bin are all shell. Its feet and a solid fill are mostly core.
 *
 * The sizes here are fitted to slices of the app's own exports at two infills,
 * whose difference in weight is the core. `printEstimates.slicer.test.ts` has them.
 */

import { costPerKg } from './currency';
import { GRIDFINITY_SPEC } from './gridfinityGeometry';
import {
  DEFAULT_PRINT_SETTINGS,
  FILAMENT_AREA_MM2,
  MINUTES_PER_METER,
  OVERHEAD_MINUTES,
  PLA_DENSITY,
  scalePrintTime,
  type PrintSettings,
} from './printSettings';

export interface PrintVolume {
  /** All that is inside the surface of the model. */
  readonly volumeMm3: number;
  /** What the shells leave to the infill. */
  readonly coreMm3: number;
}

export interface PrintEstimate {
  /** The volume of the model, not of the plastic in it. */
  readonly volumeMm3: number;
  readonly gramsFilament: number;
  readonly metersFilament: number;
  readonly printTimeMinutes: number;
  /** In the currency of the print settings. */
  readonly cost: number;
}

/** The top and bottom shells of a flat plate, together. */
export const PLATE_SHELLS_MM = 1.8;

/** What a foot loses to its taper, and to its top and bottom shells. */
const FOOT_TAPER_MM = 2.98;
const FOOT_SHELLS_MM = 2.04;
/** The floor over the feet of a standard bin. */
const FLOOR_MM = GRIDFINITY_SPEC.BASE_HEIGHT - GRIDFINITY_SPEC.SOCKET_HEIGHT;

/** The wall lines at each side of a solid. A slicer's lines are a little wider than the nozzle. */
export const sideShellMm = (nozzleSizeMm: number): number => 2.055 * (nozzleSizeMm + 0.05);

const coreShare = (thicknessMm: number, shellsMm: number): number =>
  thicknessMm > shellsMm ? (thicknessMm - shellsMm) / thicknessMm : 0;

export const plateCoreShare = (thicknessMm: number): number =>
  coreShare(thicknessMm, PLATE_SHELLS_MM);
export const wallCoreShare = (thicknessMm: number, sideMm: number): number =>
  coreShare(thicknessMm, 2 * sideMm);

/** The core of a cell's foot with the floor over it. `heightMm` is for both. */
export function footCoreMm3(
  widthMm: number,
  depthMm: number,
  heightMm: number,
  sideMm: number
): number {
  const inside = (mm: number): number => Math.max(0, mm - FOOT_TAPER_MM - 2 * sideMm);
  return inside(widthMm) * inside(depthMm) * Math.max(0, heightMm - FOOT_SHELLS_MM);
}

export interface BinFootprint {
  /** In grid units. */
  readonly width: number;
  readonly depth: number;
  readonly gridUnitMm: number;
  readonly gridUnitMmY?: number;
}

/** The core of every foot under a standard bin. A part of a cell has a foot of its own. */
export function standardFeetCoreMm3(
  { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm }: BinFootprint,
  sideMm: number,
  socketHeight: number = GRIDFINITY_SPEC.SOCKET_HEIGHT
): number {
  const cells = (units: number, pitch: number): readonly (readonly [number, number])[] => [
    [Math.floor(units), pitch],
    [1, (units % 1) * pitch],
  ];
  let core = 0;
  for (const [cols, w] of cells(width, gridUnitMm)) {
    for (const [rows, d] of cells(depth, gridUnitMmY)) {
      core += cols * rows * footCoreMm3(w, d, socketHeight + FLOOR_MM, sideMm);
    }
  }
  return core;
}

export function estimateFilament(
  { volumeMm3, coreMm3 }: PrintVolume,
  settings: PrintSettings = DEFAULT_PRINT_SETTINGS
): PrintEstimate {
  const empty = 1 - Math.min(100, Math.max(0, settings.infillPercent)) / 100;
  const plasticMm3 = volumeMm3 - empty * Math.min(volumeMm3, Math.max(0, coreMm3));
  const gramsFilament = (plasticMm3 / 1000) * PLA_DENSITY;
  const metersFilament = plasticMm3 / FILAMENT_AREA_MM2 / 1000;
  const extrusionMinutes = scalePrintTime(metersFilament * MINUTES_PER_METER, settings);
  return {
    volumeMm3: Math.round(volumeMm3),
    gramsFilament: Math.round(gramsFilament * 10) / 10,
    metersFilament: Math.round(metersFilament * 100) / 100,
    printTimeMinutes: Math.round(OVERHEAD_MINUTES + extrusionMinutes),
    cost: (gramsFilament / 1000) * costPerKg(settings),
  };
}
