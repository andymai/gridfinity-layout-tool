/**
 * Label-tab span and eligibility geometry.
 *
 * The one place that answers "can a label tab exist here, and how wide is it".
 * The worker that cuts the socket, the ghost overlay that previews it and the
 * plate planner that ships a plate for it all gate on these predicates. A fourth
 * answer derived independently is how a preview stops matching the mesh, or a
 * plate ships with no socket to click into.
 */

import type { CompartmentConfig } from '../types';
import { cavityExtents, cornersBetweenDividers, cornersInBin } from '@/shared/utils/cavityCorners';
import type { CavityExtents } from '@/shared/utils/cavityCorners';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import { getCompartmentBounds, isRectangularCompartment } from '@/shared/utils/compartmentGrid';
import { dividerJogs, dividerRuns, runSlope } from '@/shared/utils/dividerRuns';
import type { DividerRun } from '@/shared/utils/dividerRuns';

const ON_LINE_MM = 1e-6;

/** Which wall of a row a label tab hangs from. */
export type TabAnchorSide = 'back' | 'front';

/** A compartment's usable X extent (mm, interior frame, origin at bin centre). */
export interface CompartmentTabSpan {
  readonly left: number;
  readonly right: number;
}

const isAngled = ({ offsetStart, offsetEnd }: DividerRun): boolean => offsetStart !== offsetEnd;

function standingDividers(config: CompartmentConfig, innerW: number, innerD: number) {
  const runs = dividerRuns(config, innerW, innerD);
  const angled = runs.some(isAngled);
  return {
    innerW,
    innerD,
    runs,
    jogs: angled ? dividerJogs(config, innerW, innerD, runs) : [],
    corners: angled ? cornersBetweenDividers(config, innerW, innerD) : null,
  };
}

/** The last answer for each grid: a size readout asks for every compartment in turn. */
const standing = new WeakMap<CompartmentConfig, ReturnType<typeof standingDividers>>();

function dividersOf(
  config: CompartmentConfig,
  innerW: number,
  innerD: number
): ReturnType<typeof standingDividers> {
  const known = standing.get(config);
  if (known?.innerW === innerW && known.innerD === innerD) return known;
  const dividers = standingDividers(config, innerW, innerD);
  standing.set(config, dividers);
  return dividers;
}

/**
 * The upright rectangle that a compartment leaves open all along, with its
 * dividers where `dividerOverrides` put them. Null for an id that isn't in the
 * grid.
 */
export function compartmentExtents(
  config: CompartmentConfig,
  compartmentId: number,
  { innerW, innerD, cavities }: DividedInterior
): CavityExtents | null {
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return null;
  const cut = config.dividerOverrides?.length ? cavities?.get(compartmentId) : undefined;
  if (cut) return cavityExtents(cut);

  const { minCol, maxCol, minRow, maxRow } = bounds;
  const { runs, jogs, corners } = dividersOf(config, innerW, innerD);
  const beside = (axis: DividerRun['axis'], boundary: number): DividerRun[] => {
    const [first, last] = axis === 'y' ? [minRow, maxRow] : [minCol, maxCol];
    return runs.filter(
      (run) =>
        run.axis === axis && run.boundary === boundary && run.start <= last && run.end > first
    );
  };
  const left = beside('y', minCol);
  const right = beside('y', maxCol + 1);
  const front = beside('x', minRow);
  const back = beside('x', maxRow + 1);
  const half = config.thickness / 2;
  /** How far in a divider stands, for a compartment on that side of it. */
  const face = (run: DividerRun, inward: 1 | -1): number => {
    const atEnd = run.offsetEnd * inward > run.offsetStart * inward;
    const across = run.line + (atEnd ? run.offsetEnd : run.offsetStart);
    const along = atEnd ? run.to : run.from;
    const [x, y] = run.axis === 'y' ? [across, along] : [along, across];
    // A connecting piece stands square round the end that it joins.
    const joined = jogs.some(
      ({ x0, y0, x1, y1 }) => Math.max(x0 - x, x - x1, y0 - y, y - y1) < ON_LINE_MM
    );
    return across + inward * (joined ? half : half / Math.hypot(1, runSlope(run)));
  };
  const built: CavityExtents = {
    xMin: Math.max(-innerW / 2, ...left.map((run) => face(run, 1))),
    xMax: Math.min(innerW / 2, ...right.map((run) => face(run, -1))),
    yMin: Math.max(-innerD / 2, ...front.map((run) => face(run, 1))),
    yMax: Math.min(innerD / 2, ...back.map((run) => face(run, -1))),
  };
  // Another divider can cover the end of an angled one, where that reaches furthest in.
  const meeting = corners?.get(compartmentId);
  if (!meeting || !cornersInBin(meeting, innerW, innerD)) return built;
  const crossed = cavityExtents(meeting);
  return {
    xMin: Math.min(built.xMin, crossed.xMin),
    xMax: Math.max(built.xMax, crossed.xMax),
    yMin: Math.min(built.yMin, crossed.yMin),
    yMax: Math.max(built.yMax, crossed.yMax),
  };
}

/**
 * The X span a compartment's label tab may occupy: the compartment's column
 * range, less half a divider on each side that has one, shifted to follow any
 * `dividerOverrides` on those dividers.
 *
 * The single source of truth for that span, shared by the worker that builds
 * the shelf, the ghost overlay that previews it and the socket planner that
 * sizes its plate. Deriving it from the nominal grid line instead left the
 * shelf floating off its wall and overhanging into the neighbour whenever a
 * divider was shifted.
 *
 * Returns null for an id that isn't in the grid.
 */
export function compartmentTabXSpan(
  config: CompartmentConfig,
  compartmentId: number,
  interior: DividedInterior
): CompartmentTabSpan | null {
  const extents = compartmentExtents(config, compartmentId, interior);
  if (!extents) return null;
  const { tabRoom } = interior;
  return {
    left: Math.max(extents.xMin, tabRoom?.minX ?? -Infinity),
    right: Math.min(extents.xMax, tabRoom?.maxX ?? Infinity),
  };
}

/** The X span of a tab that runs the whole width of the bin. */
export function spanningTabXSpan({ innerW, tabRoom }: DividedInterior): CompartmentTabSpan {
  return {
    left: Math.max(-innerW / 2, tabRoom?.minX ?? -Infinity),
    right: Math.min(innerW / 2, tabRoom?.maxX ?? Infinity),
  };
}

/**
 * True when a divider wall runs the FULL inner width at `row`'s anchor edge
 * (or that edge is the bin's own outer wall).
 *
 * Full-width label tabs hang off that wall, so a boundary where any
 * column's compartment continues straight through has nothing to carry the
 * shelf across its whole length. Shared by the worker, the ghost overlay and
 * the label-plate export so the three can't disagree about which rows get a
 * tab.
 */
export function rowHasFullWidthWall(
  config: CompartmentConfig,
  row: number,
  anchor: TabAnchorSide
): boolean {
  const { cols, rows, cells } = config;
  if (anchor === 'back' ? row === rows - 1 : row === 0) return true;
  const neighborRow = anchor === 'back' ? row + 1 : row - 1;
  for (let col = 0; col < cols; col++) {
    if (cells[row * cols + col] === cells[neighborRow * cols + col]) return false;
  }
  return true;
}

/**
 * Depth (mm) of the open region a spanning tab's body protrudes into: from
 * `row`'s anchor wall to the next full-width wall in the opposite direction.
 *
 * That — not the compartment the tab happens to start in — is what the body
 * has to fit inside, because a spanning tab crosses every column.
 */
export function spanRegionDepth(
  config: CompartmentConfig,
  row: number,
  anchor: TabAnchorSide,
  cellD: number
): number {
  const step = anchor === 'back' ? -1 : 1;
  let far = row;
  while (
    far + step >= 0 &&
    far + step < config.rows &&
    !rowHasFullWidthWall(config, far + step, anchor)
  ) {
    far += step;
  }
  return (Math.abs(row - far) + 1) * cellD;
}

/** Inputs a label tab's eligibility depends on, beyond the grid itself. */
export interface LabelTabFit {
  /** `label.depth` — how far the shelf body protrudes from its wall. */
  readonly tabDepth: number;
  /** `label.inset` — extra inward offset from the anchor wall. */
  readonly inset: number;
  /** Interior depth of one grid row (mm). */
  readonly cellD: number;
  /** True when `label.edges === 'both'`, which can make a front tab collide. */
  readonly bothEdges: boolean;
  /** `DividedInterior.tabRoom`: where the walls that a tab hangs from keep their height. */
  readonly tabRoom: DividedInterior['tabRoom'];
}

/**
 * Whether a tab on the wall at grid line `boundary` stands clear of a low front.
 * Lowered under the wall, the shelf would be left hanging in the air; under the
 * shelf alone, it would lose the front of its caption or its plate socket.
 */
export function tabHasRoom(
  rows: number,
  boundary: number,
  anchor: TabAnchorSide,
  { tabDepth, inset, cellD, tabRoom }: Omit<LabelTabFit, 'bothEdges'>
): boolean {
  if (!tabRoom) return true;
  const wallY = (boundary - rows / 2) * cellD;
  const tipY = wallY + (anchor === 'back' ? -1 : 1) * (inset + tabDepth);
  return Math.min(wallY, tipY) >= tabRoom.minY && Math.max(wallY, tipY) <= tabRoom.maxY;
}

/**
 * Whether a per-compartment label tab can actually exist at `compartmentId`'s
 * given edge — the counterpart of {@link spanningTabEligible} for the default
 * (non-full-width) layout.
 *
 * Compartments are enforced rectangles, so every one has both a front and a
 * back anchor edge; what varies is whether the shelf fits and whether the wall
 * it hangs from is axis-aligned.
 *
 * The single source of truth for that question, shared by the worker that cuts
 * the socket, the ghost overlay that previews it and the plate planner that
 * ships a plate for it. Issue was the plate planner answering it
 * independently — and never asking about `edges` at all, so a design with a tab
 * on both edges shipped half the plates it needed.
 */
export function compartmentTabEligible(
  config: CompartmentConfig,
  compartmentId: number,
  anchor: TabAnchorSide,
  fit: LabelTabFit
): boolean {
  if (config.labelTabsOff?.[compartmentId] === true) return false;
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return false;

  // The shelf spans the bounding box's anchor wall. On an L or U that wall is
  // partly open air over the neighbouring pocket.
  if (!isRectangularCompartment(config, compartmentId)) return false;

  // A tilted anchor wall breaks the axis-aligned wall the shelf and gusset
  // geometry assume.
  const hasTilt = anchor === 'back' ? compartmentHasTiltedBackWall : compartmentHasTiltedFrontWall;
  if (hasTilt(config, compartmentId)) return false;

  // The body would punch through the compartment's opposite wall.
  const compartmentDepth = (bounds.maxRow - bounds.minRow + 1) * fit.cellD;
  if (fit.tabDepth + fit.inset > compartmentDepth) return false;

  const boundary = anchor === 'back' ? bounds.maxRow + 1 : bounds.minRow;
  if (!tabHasRoom(config.rows, boundary, anchor, fit)) return false;

  // With tabs on both edges, the front one is dropped where the pair would meet.
  if (fit.bothEdges && anchor === 'front' && 2 * fit.tabDepth + 2 * fit.inset > compartmentDepth) {
    return false;
  }

  return true;
}

/**
 * Whether a full-width label tab can actually exist at `row`'s anchor
 * wall.
 *
 * The single source of truth for that question. The worker builds the shelf,
 * the ghost overlay previews it and the label-plate export ships a plate for
 * it — if any of the three answered differently, the user would get a preview
 * that doesn't match the mesh, or a printed plate with no socket to click into.
 */
export function spanningTabEligible(
  config: CompartmentConfig,
  row: number,
  anchor: TabAnchorSide,
  fit: LabelTabFit
): boolean {
  // Nothing to hang the shelf from.
  if (!rowHasFullWidthWall(config, row, anchor)) return false;

  // A tilt anywhere along the boundary breaks the axis-aligned anchor wall the
  // shelf and gusset geometry assume.
  const { cols, cells } = config;
  const hasTilt = anchor === 'back' ? compartmentHasTiltedBackWall : compartmentHasTiltedFrontWall;
  for (let col = 0; col < cols; col++) {
    if (hasTilt(config, cells[row * cols + col])) return false;
  }

  // The body would punch through the wall bounding the far side.
  const regionDepth = spanRegionDepth(config, row, anchor, fit.cellD);
  if (fit.tabDepth + fit.inset > regionDepth) return false;
  if (!tabHasRoom(config.rows, anchor === 'back' ? row + 1 : row, anchor, fit)) return false;

  // With tabs on both edges, the front one is dropped where the pair would meet.
  if (fit.bothEdges && anchor === 'front' && 2 * fit.tabDepth + 2 * fit.inset > regionDepth) {
    return false;
  }

  return true;
}

/**
 * True when the compartment's BACK wall is a tilted divider. Used by label
 * tabs which attach to the back wall and can't currently render on a tilt.
 *
 * "Back" = the +Y direction in interior coords (the higher-row neighbor in
 * the cell grid). A back wall is tilted when the compartment has a back
 * neighbor (not touching the bin's actual back wall) AND a divider override
 * pairs the two compartments.
 */
export function compartmentHasTiltedBackWall(
  config: CompartmentConfig,
  compartmentId: number
): boolean {
  const overrides = config.dividerOverrides;
  if (!overrides || overrides.length === 0) return false;
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return false;
  if (bounds.maxRow === config.rows - 1) return false;
  const backRow = bounds.maxRow + 1;
  // Scan the entire back edge from minCol..maxCol. A wide compartment can
  // border multiple different back-neighbors; any of them being tilted-pair
  // with this compartment counts as a tilted back wall.
  const overrideKeys = new Set<string>();
  for (const o of overrides) {
    const a = Math.min(o.compartmentA, o.compartmentB);
    const b = Math.max(o.compartmentA, o.compartmentB);
    overrideKeys.add(`${a}|${b}`);
  }
  for (let col = bounds.minCol; col <= bounds.maxCol; col++) {
    const neighborId = config.cells[backRow * config.cols + col];
    if (neighborId === compartmentId) continue;
    const a = Math.min(compartmentId, neighborId);
    const b = Math.max(compartmentId, neighborId);
    if (overrideKeys.has(`${a}|${b}`)) return true;
  }
  return false;
}

/**
 * True when the compartment's FRONT wall is a tilted divider. Mirror of
 * `compartmentHasTiltedBackWall` for front-anchored label tabs.
 *
 * "Front" = the -Y direction in interior coords (the lower-row neighbor in
 * the cell grid). A front wall is tilted when the compartment has a front
 * neighbor (not touching the bin's actual front wall) AND a divider override
 * pairs the two compartments.
 */
export function compartmentHasTiltedFrontWall(
  config: CompartmentConfig,
  compartmentId: number
): boolean {
  const overrides = config.dividerOverrides;
  if (!overrides || overrides.length === 0) return false;
  const bounds = getCompartmentBounds(config, compartmentId);
  if (!bounds) return false;
  if (bounds.minRow === 0) return false;
  const frontRow = bounds.minRow - 1;
  const overrideKeys = new Set<string>();
  for (const o of overrides) {
    const a = Math.min(o.compartmentA, o.compartmentB);
    const b = Math.max(o.compartmentA, o.compartmentB);
    overrideKeys.add(`${a}|${b}`);
  }
  for (let col = bounds.minCol; col <= bounds.maxCol; col++) {
    const neighborId = config.cells[frontRow * config.cols + col];
    if (neighborId === compartmentId) continue;
    const a = Math.min(compartmentId, neighborId);
    const b = Math.max(compartmentId, neighborId);
    if (overrideKeys.has(`${a}|${b}`)) return true;
  }
  return false;
}

/**
 * Each side's shift off its grid line for a rectangular compartment whose
 * walls only moved straight: every piece of wall along a side moved by the same distance, and
 * none tilts or leans. Its floor is then still a rectangle, just a different
 * one. Null otherwise, when a side jogs, tilts or leans.
 */
export function straightWallShifts(
  config: CompartmentConfig,
  compartmentId: number,
  bounds: { minCol: number; maxCol: number; minRow: number; maxRow: number }
): { left: number; right: number; bottom: number; top: number } | null {
  // An L, S or U has no one wall per side for anything to stand on.
  if (!isRectangularCompartment(config, compartmentId)) return null;
  const overrides = config.dividerOverrides ?? [];
  const { cols, rows, cells } = config;
  const sideShift = (side: 'left' | 'right' | 'bottom' | 'top'): number | null => {
    const isX = side === 'left' || side === 'right';
    const near = side === 'left' || side === 'bottom';
    const neighbor = isX
      ? near
        ? bounds.minCol - 1
        : bounds.maxCol + 1
      : near
        ? bounds.minRow - 1
        : bounds.maxRow + 1;
    if (neighbor < 0 || neighbor >= (isX ? cols : rows)) return 0;
    let shift: number | null = null;
    const [from, to] = isX ? [bounds.minRow, bounds.maxRow] : [bounds.minCol, bounds.maxCol];
    for (let i = from; i <= to; i++) {
      const other = isX ? cells[i * cols + neighbor] : cells[neighbor * cols + i];
      if (other === compartmentId) return null;
      const a = Math.min(compartmentId, other);
      const b = Math.max(compartmentId, other);
      const ov = overrides.find((o) => o.compartmentA === a && o.compartmentB === b);
      if (ov && (ov.offsetStart !== ov.offsetEnd || (ov.rakeDeg ?? 0) !== 0)) return null;
      const step = ov?.offsetStart ?? 0;
      if (shift !== null && step !== shift) return null;
      shift = step;
    }
    return shift ?? 0;
  };
  const left = sideShift('left');
  const right = sideShift('right');
  const bottom = sideShift('bottom');
  const top = sideShift('top');
  if (left === null || right === null || bottom === null || top === null) return null;
  return { left, right, bottom, top };
}
