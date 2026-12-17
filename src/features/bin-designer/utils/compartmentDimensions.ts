/**
 * Usable-cavity dimension math for interior compartments.
 *
 * "Cavity" = the open space a user can actually drop an object into, i.e. the
 * compartment footprint with the divider walls subtracted.
 *
 * Per-compartment cavities follow the GENERATOR model exactly (see
 * `cavityCorners` in `@/shared/utils/cavityCorners`): the interior is split
 * into `count` equal-pitch cells (`cellW = innerW / cols`); each compartment is
 * then inset by `thickness / 2` on its INTERIOR edges only — edges that meet the
 * bin wall are not inset. So edge compartments are slightly wider than interior
 * ones and are not centered within their grid cell. `compartmentCavity` returns
 * the true extents so the 2D readout and 3D lines match the printed geometry.
 *
 * `singleCellCavity` is a separate, coarser quantity: the AVERAGE cavity of a
 * uniform `count`-way split — `(inner − (count − 1) · thickness) / count`. It's
 * used only for the by-size solver and the uniform "≈" summary, where a single
 * representative value (not a specific compartment) is wanted.
 */

import type { CompartmentConfig } from '../types';
import { cavityExtents, cavityOutline, type CavityExtents } from '@/shared/utils/cavityCorners';
import { regionHolds } from '@/shared/utils/convexRegion';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import {
  getCompartmentBounds,
  getCompartmentCount,
  dividerShift,
  isRectangularCompartment,
} from './compartments';

/** Format a millimeter value compactly: nearest 0.1mm, dropping a trailing `.0`. */
export function formatCompactMm(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export interface CompartmentCavity {
  readonly id: number;
  /** Usable cavity width in mm (X axis). */
  readonly width: number;
  /** Usable cavity depth in mm (Y axis). */
  readonly depth: number;
  /** Cavity extents in mm, centered on the bin (origin at center) — matches the
   *  generator's coordinate frame so 3D dimension lines sit on the real opening. */
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

/**
 * Smallest usable cavity in a uniform `count`-way split along an axis — i.e. the
 * size of the tightest compartment. Interior cells lose a full wall (half on
 * each side); edge cells lose only a half. So for `count >= 3` the minimum is an
 * interior cell (`pitch - thickness`); for `count === 2` both cells are edges
 * (`pitch - thickness/2`); for `count <= 1` there are no dividers (full span).
 * This is the value a "fits my object" guarantee must be measured against.
 */
export function minUniformCavity(innerDim: number, count: number, thickness: number): number {
  if (count <= 1) return innerDim;
  const pitch = innerDim / count;
  return count >= 3 ? pitch - thickness : pitch - thickness / 2;
}

/**
 * Fit-guarantee solver: the LARGEST count in `[minCount, maxCount]` whose
 * tightest compartment is still `>= targetCavity`. Packs as many compartments as
 * fit while keeping every one at least the requested size. Falls back to
 * `minCount` when even that can't reach the target (target larger than the
 * interior). `minUniformCavity` decreases monotonically in `count`, so we can
 * stop at the first count that drops below the target.
 */
export function solveCountForMinCavity(
  innerDim: number,
  thickness: number,
  targetCavity: number,
  minCount: number,
  maxCount: number
): number {
  let best = minCount;
  for (let count = minCount; count <= maxCount; count++) {
    if (minUniformCavity(innerDim, count, thickness) >= targetCavity) best = count;
    else break;
  }
  return best;
}

/**
 * Exact cavity extents + size of a single compartment, matching the generator's
 * `cavityCorners`. Returns `null` if the id is absent. Extents are centered on
 * the bin (origin at center), in millimeters.
 */
export function compartmentCavity(
  config: CompartmentConfig,
  compartmentId: number,
  innerW: number,
  innerD: number
): CompartmentCavity | null {
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return null;
  const { cols, rows, thickness } = config;
  const { minCol, maxCol, minRow, maxRow } = bounds;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const half = thickness / 2;
  // Inset half a wall only on edges that border another compartment, never on
  // edges that meet the bin wall (minCol/minRow === 0 or maxCol/maxRow at limit).
  const xMin = -innerW / 2 + minCol * cellW + (minCol > 0 ? half : 0);
  const xMax = -innerW / 2 + (maxCol + 1) * cellW - (maxCol < cols - 1 ? half : 0);
  const yMin = -innerD / 2 + minRow * cellD + (minRow > 0 ? half : 0);
  const yMax = -innerD / 2 + (maxRow + 1) * cellD - (maxRow < rows - 1 ? half : 0);
  return {
    id: compartmentId,
    width: xMax - xMin,
    depth: yMax - yMin,
    xMin,
    xMax,
    yMin,
    yMax,
    ...bounds,
  };
}

/**
 * {@link compartmentCavity} with `dividerOverrides` applied, so the extents
 * follow walls that have been moved off their grid line. Every size readout
 * uses this one: the Bento workspace, the grid editor and the 3D preview.
 * A wall moved with Shift changes the part, so a nominal size there would
 * describe a part nobody is going to get.
 */
export function compartmentCavityExact(
  config: CompartmentConfig,
  compartmentId: number,
  { innerW, innerD, cavities }: DividedInterior
): CompartmentCavity | null {
  const base = compartmentCavity(config, compartmentId, innerW, innerD);
  if (!base || !config.dividerOverrides?.length) return base;
  const corners = cavities?.get(compartmentId);
  if (corners) return withExtents(base, cavityExtents(corners));

  const { cols, rows } = config;
  const bounds = {
    minCol: base.minCol,
    maxCol: base.maxCol,
    minRow: base.minRow,
    maxRow: base.maxRow,
  };
  const hasLeft = base.minCol > 0;
  const hasRight = base.maxCol < cols - 1;
  const hasBottom = base.minRow > 0;
  const hasTop = base.maxRow < rows - 1;

  const cellW = innerW / cols;
  const cellD = innerD / rows;
  // Sign handling mirrors `compartmentTabXSpan`: a near edge moves WITH the
  // shift, a far edge moves against it.
  const shift = (side: 'left' | 'right' | 'bottom' | 'top', cellAlongMm: number): number =>
    dividerShift(config, compartmentId, bounds, side, cellAlongMm);
  const xMin = base.xMin + (hasLeft ? shift('left', cellD) : 0);
  const xMax = base.xMax + (hasRight ? shift('right', cellD) : 0);
  const yMin = base.yMin + (hasBottom ? shift('bottom', cellW) : 0);
  const yMax = base.yMax + (hasTop ? shift('top', cellW) : 0);

  return withExtents(base, { xMin, xMax, yMin, yMax });
}

function withExtents(base: CompartmentCavity, extents: CavityExtents): CompartmentCavity {
  const { xMin, xMax, yMin, yMax } = extents;
  const width = Math.max(0, xMax - xMin);
  const depth = Math.max(0, yMax - yMin);
  return { ...base, ...extents, width, depth };
}

/** The pinned compartment, while the grid it was pinned on is still the one in the design. */
export function livePin(
  ui: {
    readonly pinnedCompartmentId: number | null;
    readonly pinnedCompartmentCells: readonly number[] | null;
  },
  compartments: CompartmentConfig
): number | null {
  return ui.pinnedCompartmentCells === compartments.cells ? ui.pinnedCompartmentId : null;
}

/**
 * The compartments whose sizes show: every one while Show all sizes is on,
 * else the one pinned by a click, else the one under the pointer.
 */
export function shownCompartmentIds(
  ui: {
    readonly showAllCompartmentSizes: boolean;
    readonly pinnedCompartmentId: number | null;
    readonly pinnedCompartmentCells: readonly number[] | null;
    readonly hoveredCompartmentId: number | null;
  },
  compartments: CompartmentConfig
): readonly number[] {
  if (getCompartmentCount(compartments) <= 1) return [];
  if (ui.showAllCompartmentSizes) return [...new Set(compartments.cells)];
  const id = livePin(ui, compartments) ?? ui.hoveredCompartmentId;
  return id === null ? [] : [id];
}

/**
 * The compartment whose opening holds the point (x, y), in the frame of
 * {@link compartmentCavityExact}; null over a wall or outside the cavity. The
 * grid cell under the point is asked first, then its neighbours, since a moved
 * wall can hand part of a cell to the compartment next to it.
 */
export function compartmentAt(
  config: CompartmentConfig,
  interior: DividedInterior,
  x: number,
  y: number
): number | null {
  const { cols, rows, cells } = config;
  const { innerW, innerD } = interior;
  const col = Math.floor(((x + innerW / 2) / innerW) * cols);
  const row = Math.floor(((y + innerD / 2) / innerD) * rows);
  const holds = (id: number) => {
    const corners = interior.cavities?.get(id);
    // Beside an angled wall, the extents leave out a part of the opening.
    if (corners) return regionHolds(cavityOutline(corners), [x, y]);
    const cavity = compartmentCavityExact(config, id, interior);
    return !!cavity && x >= cavity.xMin && x <= cavity.xMax && y >= cavity.yMin && y <= cavity.yMax;
  };
  const candidates: number[] = [];
  for (const [dc, dr] of [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const c = col + dc;
    const r = row + dr;
    if (c >= 0 && c < cols && r >= 0 && r < rows) candidates.push(cells[r * cols + c]);
  }
  // An L, S or U reports its bounding box, which reaches over its notch: only
  // the cell under the point speaks for one.
  const near = candidates.find(
    (id, i) => (i === 0 || isRectangularCompartment(config, id)) && holds(id)
  );
  if (near !== undefined) return near;
  // A wall moved past the next grid line hands a compartment more than a neighbour's cell.
  for (const id of new Set(cells)) {
    if (!candidates.includes(id) && isRectangularCompartment(config, id) && holds(id)) return id;
  }
  return null;
}
