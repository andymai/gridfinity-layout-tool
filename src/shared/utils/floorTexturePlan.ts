/**
 * Where the floor of a bin carries a texture, and how tall the relief is.
 *
 * Kernel-free, because the worker, the print estimate and the panel must agree.
 * The frame is the interior's own: mm from its middle, X right and Y back.
 */

import type { BinParams, TextureConfig } from '@/shared/types/bin';
import { compartmentExtents, DEFAULT_TEXTURE_SCALE, TEXTURE_PATTERNS } from '@/shared/types/bin';
import { CLEARANCE } from '@/shared/generation/generatorConstants';
import { MASK_CELLS_PER_UNIT, isPartialMask } from '@/shared/utils/cellMask';
import { cavityOutline, fourSidedCavities } from '@/shared/utils/cavityCorners';
import {
  dividedInterior,
  dividerConstruction,
  interiorOutline,
  type CompartmentInterior,
} from '@/shared/utils/compartmentCavities';
import type { ConvexRegion, RegionBounds } from '@/shared/utils/convexRegion';
import { resolveFloorRaises } from '@/shared/utils/floorRaisePlan';
import { raisedShapesFloor } from '@/shared/utils/raisedShapes';

/** Smooth border between the texture and a wall, a divider or an obstacle (mm). */
export const TEXTURE_BORDER_MM = 1.5;

/** Pad under the relief. It keeps the valleys off the plane of the floor. */
export const TEXTURE_PAD_MM = 0.2;

const LEAST_SIZE_MM = 2;
const SIZE_RANGE_MM = 2;
const LAYER_MM = 0.2;
/** Slope of each face as a rise for each mm of square, before the layers round it. */
const RISE = 0.27;

export interface TextureShape {
  /** Side of one square of the lattice (mm). */
  readonly sizeMm: number;
  /** Height above the floor, pad included (mm). */
  readonly heightMm: number;
}

export function textureShape(config: TextureConfig): TextureShape {
  const scale = Math.min(1, Math.max(0, config.scale ?? DEFAULT_TEXTURE_SCALE));
  const sizeMm = LEAST_SIZE_MM + SIZE_RANGE_MM * scale;
  const layers = Math.round((RISE * sizeMm) / LAYER_MM);
  return { sizeMm, heightMm: TEXTURE_PAD_MM + layers * LAYER_MM };
}

/** A stored texture in the current shape, or undefined where none can be read. */
export function migrateTexture(raw: unknown): TextureConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { pattern, scale } = raw as { readonly pattern?: unknown; readonly scale?: unknown };
  const known = TEXTURE_PATTERNS.find((p) => p === pattern);
  if (!known) return undefined;
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return { pattern: known };
  return { pattern: known, scale: Math.min(1, Math.max(0, scale)) };
}

/** The texture of the floor, or null where the bin has no closed floor to carry it. */
export function resolveFloorTexture(params: BinParams): TextureConfig | null {
  return params.floorTexture && raisedShapesFloor(params) ? params.floorTexture : null;
}

export interface TextureRegion {
  readonly outline: ConvexRegion;
  /** How far this compartment's floor stands above the floor of the bin (mm). */
  readonly raiseMm: number;
}

const rectangle = ({ x0, x1, y0, y1 }: RegionBounds): ConvexRegion => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** One region for each compartment, so that each has a texture of its own. */
export function floorTextureRegions(
  params: BinParams,
  interior: CompartmentInterior,
  floorMm: number
): readonly TextureRegion[] {
  const whole: TextureRegion = { outline: interiorOutline(interior), raiseMm: 0 };
  if (dividerConstruction(params, interior) === 'none') return [whole];
  const { innerW, innerD, interiorHeight } = interior;
  const { compartments } = params;
  const raises = resolveFloorRaises(params, floorMm, interiorHeight);
  const cavities = fourSidedCavities(compartments, innerW, innerD);
  const divided = dividedInterior(params, interior);
  return [...new Set(compartments.cells)].flatMap((id): TextureRegion[] => {
    const raiseMm = raises.get(id) ?? 0;
    const corners = cavities?.get(id);
    if (corners) return [{ outline: cavityOutline(corners), raiseMm }];
    const open = compartmentExtents(compartments, id, divided);
    if (!open || open.xMax <= open.xMin || open.yMax <= open.yMin) return [];
    const { xMin: x0, xMax: x1, yMin: y0, yMax: y1 } = open;
    return [{ outline: rectangle({ x0, x1, y0, y1 }), raiseMm }];
  });
}

/** The cells that a custom shape leaves out, grown to the inner face of their wall. */
export function maskedFloorRects(params: BinParams): readonly RegionBounds[] {
  const mask = params.cellMask;
  if (!isPartialMask(mask)) return [];
  const sizeX = params.gridUnitMm / MASK_CELLS_PER_UNIT;
  const sizeY = (params.gridUnitMmY ?? params.gridUnitMm) / MASK_CELLS_PER_UNIT;
  const wall = CLEARANCE / 2 + params.wallThickness;
  return mask.cells.flatMap((filled, i) => {
    if (filled) return [];
    const x = ((i % mask.cols) - mask.cols / 2) * sizeX;
    const y = (Math.floor(i / mask.cols) - mask.rows / 2) * sizeY;
    return [{ x0: x - wall, x1: x + sizeX + wall, y0: y - wall, y1: y + sizeY + wall }];
  });
}
