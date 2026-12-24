/**
 * Exact-size edits for one compartment, expressed as divider shifts.
 *
 * A compartment's width or depth in mm is not stored. It follows from the grid
 * and from the `dividerOverrides` that move its walls off their grid lines, so
 * setting a size means moving one side's wall by the difference.
 *
 * Only a side with ONE neighbour that spans the same rows (for width) or
 * columns (for depth) can move. The generator keeps every perpendicular wall
 * on its grid endpoints and adds only the jog that closes a gap
 * (`dividerJogs`), so a moved wall that meets one at a T-junction can leave a
 * stub inside a pocket. For the same reason, every other wall at the moved
 * wall's ends must still sit on its grid line.
 *
 * A leaning wall's foot is not part of the cavity, so a side whose compartment
 * or neighbour has one cannot move.
 */

import type { CompartmentConfig, DividerOverride } from '../types';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { getCompartmentBounds } from '@/shared/utils/compartmentGrid';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import { compartmentCavityExact } from './compartmentDimensions';
import type { DividerGeometry } from './dividerAngle';
import type { EligibleDivider } from './compartments';

export type ResizeAxis = 'width' | 'depth';

export interface ResizeWall extends EligibleDivider {
  readonly geometry: DividerGeometry | null;
}

type MovableWall = ResizeWall & { readonly geometry: DividerGeometry };

export interface CompartmentResizePlan {
  readonly currentMm: number;
  readonly minMm: number;
  readonly maxMm: number;
  readonly walls: readonly MovableWall[];
  /** +1 when the far side (right / back) moves, −1 when the near side does. */
  readonly direction: 1 | -1;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** The size control's precision: a side that moves less than this is no use. */
const SIZE_STEP_MM = 0.1;

/** What rounding the offsets to a micrometre can leave. */
const SIZE_ERROR_MM = 0.002;

interface MovableSide {
  readonly wall: MovableWall;
  readonly neighborId: number;
}

function isRectangle(config: CompartmentConfig, id: number): boolean {
  const b = getCompartmentBounds(config, id);
  if (!b) return false;
  const area = (b.maxCol - b.minCol + 1) * (b.maxRow - b.minRow + 1);
  return config.cells.filter((cell) => cell === id).length === area;
}

function overrideOf(
  config: CompartmentConfig,
  idA: number,
  idB: number
): DividerOverride | undefined {
  const a = Math.min(idA, idB);
  const b = Math.max(idA, idB);
  return config.dividerOverrides?.find((o) => o.compartmentA === a && o.compartmentB === b);
}

function isOffGrid(o: DividerOverride | undefined): boolean {
  return o !== undefined && (o.offsetStart !== 0 || o.offsetEnd !== 0 || (o.rakeDeg ?? 0) !== 0);
}

function touchesLeaningWall(config: CompartmentConfig, ids: readonly number[]): boolean {
  return (config.dividerOverrides ?? []).some(
    (o) => (o.rakeDeg ?? 0) !== 0 && (ids.includes(o.compartmentA) || ids.includes(o.compartmentB))
  );
}

/**
 * Whether every other wall that meets the moved wall's ends sits on its grid
 * line. `along` runs with the moved wall, `across` is the resized axis, and
 * the moved wall lies on across-boundary `boundary`, spanning `spanStart` to
 * `spanEnd` along it.
 */
function junctionsOnGrid(
  config: CompartmentConfig,
  axis: ResizeAxis,
  boundary: number,
  spanStart: number,
  spanEnd: number
): boolean {
  const { cols, rows, cells } = config;
  const isX = axis === 'width';
  const alongLimit = isX ? rows : cols;
  const at = (along: number, across: number): number =>
    isX ? cells[along * cols + across] : cells[across * cols + along];
  const offGrid = (idA: number, idB: number): boolean =>
    idA !== idB && isOffGrid(overrideOf(config, idA, idB));

  const ends = [spanStart, spanEnd + 1].filter((r) => r > 0 && r < alongLimit);
  return ends.every((r) => {
    const outside = r === spanStart ? r - 1 : r;
    return !(
      offGrid(at(r - 1, boundary - 1), at(r, boundary - 1)) ||
      offGrid(at(r - 1, boundary), at(r, boundary)) ||
      offGrid(at(outside, boundary - 1), at(outside, boundary))
    );
  });
}

interface Neighbor {
  readonly id: number;
  readonly bounds: NonNullable<ReturnType<typeof getCompartmentBounds>>;
  /** Its first or last row or column, the one that touches the compartment. */
  readonly index: number;
}

/** The compartment on that side, where one divider of the same length parts the two. */
function neighborBeside(
  config: CompartmentConfig,
  compartmentId: number,
  axis: ResizeAxis,
  far: boolean
): Neighbor | null {
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return null;
  const { cols, rows, cells } = config;
  const isX = axis === 'width';
  const neighborIndex = isX
    ? far
      ? bounds.maxCol + 1
      : bounds.minCol - 1
    : far
      ? bounds.maxRow + 1
      : bounds.minRow - 1;
  if (neighborIndex < 0 || neighborIndex >= (isX ? cols : rows)) return null;

  const spanStart = isX ? bounds.minRow : bounds.minCol;
  const neighborId = isX
    ? cells[spanStart * cols + neighborIndex]
    : cells[neighborIndex * cols + spanStart];
  const nb = getCompartmentBounds(config, neighborId);
  if (!nb || !isRectangle(config, neighborId)) return null;
  const sameSpan = isX
    ? nb.minRow === bounds.minRow && nb.maxRow === bounds.maxRow
    : nb.minCol === bounds.minCol && nb.maxCol === bounds.maxCol;
  return sameSpan ? { id: neighborId, bounds, index: neighborIndex } : null;
}

const wallBetween = (
  walls: readonly ResizeWall[],
  axis: ResizeAxis,
  idA: number,
  idB: number
): ResizeWall | undefined =>
  walls.find(
    (w) =>
      w.axis === (axis === 'width' ? 'vertical' : 'horizontal') &&
      w.compartmentA === Math.min(idA, idB) &&
      w.compartmentB === Math.max(idA, idB)
  );

/** Whether one of `walls` runs along a whole side of the compartment, and so could set its size. */
export function hasOwnWall(
  config: CompartmentConfig,
  compartmentId: number,
  axis: ResizeAxis,
  walls: readonly ResizeWall[]
): boolean {
  return [true, false].some((far) => {
    const neighbor = neighborBeside(config, compartmentId, axis, far);
    return neighbor !== null && wallBetween(walls, axis, compartmentId, neighbor.id) !== undefined;
  });
}

function movableSide(
  config: CompartmentConfig,
  compartmentId: number,
  axis: ResizeAxis,
  far: boolean,
  walls: readonly ResizeWall[]
): MovableSide | null {
  const neighbor = neighborBeside(config, compartmentId, axis, far);
  if (!neighbor) return null;
  const { id: neighborId, bounds, index: neighborIndex } = neighbor;
  const isX = axis === 'width';
  const spanStart = isX ? bounds.minRow : bounds.minCol;
  if (touchesLeaningWall(config, [compartmentId, neighborId])) return null;
  const boundary = far ? neighborIndex : neighborIndex + 1;
  const spanEnd = isX ? bounds.maxRow : bounds.maxCol;
  if (!junctionsOnGrid(config, axis, boundary, spanStart, spanEnd)) return null;

  const wall = wallBetween(walls, axis, compartmentId, neighborId);
  if (!wall?.geometry) return null;
  return { wall: { ...wall, geometry: wall.geometry }, neighborId };
}

/**
 * Which walls a size edit on `axis` moves, and the size range they allow.
 *
 * Only `walls` may move, so the caller decides which neighbours count (Bento
 * passes walls between two drawn compartments). The far side is preferred, so
 * sizing compartments left to right leaves each finished one alone. The range
 * also keeps both pockets at least `MIN_COMPARTMENT_SIZE` wide as they are
 * now, since the divider envelope only knows their grid footprints. Returns
 * null when neither side can move.
 */
export function planCompartmentResize(
  config: CompartmentConfig,
  compartmentId: number,
  axis: ResizeAxis,
  interior: DividedInterior,
  walls: readonly ResizeWall[]
): CompartmentResizePlan | null {
  const cavity = compartmentCavityExact(config, compartmentId, interior);
  if (!cavity) return null;
  const currentMm = axis === 'width' ? cavity.width : cavity.depth;

  const minSize = DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE;

  for (const far of [true, false]) {
    const side = movableSide(config, compartmentId, axis, far, walls);
    if (!side) continue;
    const { wall } = side;
    const neighbor = compartmentCavityExact(config, side.neighborId, interior);
    if (!neighbor) continue;
    const neighborMm = axis === 'width' ? neighbor.width : neighbor.depth;
    const lowest = Math.min(wall.offsetStart, wall.offsetEnd);
    const highest = Math.max(wall.offsetStart, wall.offsetEnd);
    const low = wall.geometry.offsetMin - lowest;
    const high = wall.geometry.offsetMax - highest;
    const envelopeMin = far ? currentMm + low : currentMm - high;
    const envelopeMax = far ? currentMm + high : currentMm - low;
    const minMm = Math.max(envelopeMin, Math.min(currentMm, minSize));
    const maxMm = Math.min(envelopeMax, currentMm + Math.max(0, neighborMm - minSize));
    if (maxMm - minMm < SIZE_STEP_MM) continue;
    return { currentMm, minMm, maxMm, walls: [wall], direction: far ? 1 : -1 };
  }
  return null;
}

/**
 * The full `dividerOverrides` array after resizing to `targetMm` (clamped to
 * the plan's range). An angle moves with the wall unchanged. `sizeOf` measures
 * the resized compartment in another grid of the same bin.
 */
export function resizedDividerOverrides(
  config: CompartmentConfig,
  plan: CompartmentResizePlan,
  targetMm: number,
  sizeOf: (config: CompartmentConfig) => number
): DividerOverride[] {
  const target = Math.min(plan.maxMm, Math.max(plan.minMm, targetMm));
  const shift = target - plan.currentMm;
  const moved = movedDividers(config, plan, shift);
  // A move can turn dividers that are cut from the bin into walls of their own,
  // or back, and an angled one then leaves a little more or less room.
  const missed = target - sizeOf({ ...config, dividerOverrides: moved });
  return Math.abs(missed) < SIZE_ERROR_MM ? moved : movedDividers(config, plan, shift + missed);
}

function movedDividers(
  config: CompartmentConfig,
  { walls, direction }: CompartmentResizePlan,
  sizeChangeMm: number
): DividerOverride[] {
  const next = [...(config.dividerOverrides ?? [])];
  for (const { compartmentA, compartmentB, offsetStart, offsetEnd, geometry } of walls) {
    const low = geometry.offsetMin - Math.min(offsetStart, offsetEnd);
    const high = geometry.offsetMax - Math.max(offsetStart, offsetEnd);
    const shift = Math.min(high, Math.max(low, sizeChangeMm * direction));
    const override: DividerOverride = {
      compartmentA,
      compartmentB,
      offsetStart: round3(offsetStart + shift),
      offsetEnd: round3(offsetEnd + shift),
    };
    const index = next.findIndex(
      (o) => o.compartmentA === compartmentA && o.compartmentB === compartmentB
    );
    if (index >= 0) next[index] = override;
    else next.push(override);
  }
  return next;
}
