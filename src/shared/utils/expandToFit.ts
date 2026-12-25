/**
 * "Expand to Fit": grow the selected bins until they fill the empty space
 * around them, with no gaps between them.
 *
 * A bin's footprint is locked to 0.5-unit multiples, so it can never be a size
 * the grid cannot express — the reason three equal columns across a 7-unit
 * drawer (98mm each, 2⅓ units) were previously unbuildable. `Bin.overhang`
 * grows a body outward in mm while the feet stay at the nominal footprint, and
 * this module computes the positions and overhangs that make a selection tile
 * a span exactly.
 *
 * Footprints are never changed. The design owns width/depth (they sync design →
 * bin), so resizing here would desynchronise linked bins from the geometry that
 * actually gets printed. Position and overhang only.
 *
 * The invariant that makes this safe: for slice `[sliceStart, sliceEnd]` and a
 * socket at `p`, `L = p - sliceStart` and `R = sliceEnd - (p + w)`, so the body
 * spans `sliceStart..sliceEnd` for ANY legal `p`. Zero gaps are structural, not
 * a rounding accident — which also frees `p` to be chosen for the best foot
 * placement rather than to make the arithmetic work.
 */

import type { Bin, BinId, Layout, StoredBaseplateParams } from '@/core/types';
import { effectiveGridUnitMmY, gridUnits } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { createFootprintCellSet } from '@/shared/utils/fill';
import { isShapedFootprint } from '@/shared/utils/binShape';
import { bodiesOverlap, grownRects, placedBodyRects } from '@/shared/utils/placedBody';
import type { BodyRect } from '@/shared/utils/placedBody';
import { getRestingStack, newViolations, resolveRestingStack } from '@/shared/utils/restingStack';
import { isBinLocked } from '@/shared/utils/binLocation';
import type { OverhangConfig } from '@/core/types';

/** Placement granularity. Always half-unit: an expansion may produce fractional
 *  positions (and enables half-grid mode as a consequence), so scanning at whole
 *  units would mis-detect a bin already parked at x.5 from an earlier run. */
const STEP = 0.5;

/** Outward-only per-side ceiling (mm), half a 42mm grid unit. Deliberately below
 *  the designer's `MAX_OVERHANG`: a layout bin can grow by half a unit instead,
 *  so beyond this the honest answer is "your bins are too small for this span",
 *  not a longer cantilever. */
const MAX_SIDE_MM = 21;

/** Grid-unit slack for boundary comparisons. */
const EPS = 1e-6;

export type ExpandBlockedReason =
  /** Selection isn't a clean row/column/grid, spans layers, or is all staging. */
  | 'ragged'
  /** Nothing to absorb — the bins already meet their neighbours. */
  | 'no-slack'
  /** A selected bin is size-locked, and the plan is all-or-nothing. */
  | 'locked'
  /** A share of the slack exceeds what an overhang may cover. */
  | 'slack-exceeds-overhang'
  /**
   * A slice has slack, but too little to contain a legal (half-unit) socket
   * origin, so the bodies can't tile without a socket poking outside its slice.
   * Reachable with sub-millimetre baseplate padding on an exactly-filled grid:
   * the span starts off-grid and the share is a fraction of a half-unit.
   */
  | 'no-grid-alignment'
  /** A shifted socket would lift a bin stacked above past the drawer top. */
  | 'lifts-stack'
  /** A shift would leave a bin stacked above resting on another bin's clearance. */
  | 'rests-on-clearance';

export interface ExpandPlacement {
  readonly binId: BinId;
  readonly x: number;
  readonly y: number;
  readonly overhang: OverhangConfig;
}

export type ExpandResult =
  | { readonly ok: true; readonly placements: readonly ExpandPlacement[] }
  | { readonly ok: false; readonly reason: ExpandBlockedReason };

/** One axis of the problem, in mm, with the selection's lanes along it. */
interface AxisPlan {
  /** Per-bin slice bounds (mm), index-aligned with the lane's bins. */
  readonly slices: readonly { readonly start: number; readonly end: number }[];
}

/**
 * Legal socket origin (a multiple of `STEP`, in units) whose footprint of
 * `wUnits` fits inside `[startMm, endMm]`, snapped to whichever step sits
 * closest to the slice centre and clamped into range — so the feet end up as
 * centrally under the body as the grid allows, minimising the larger of the
 * two overhangs. Returns null when no legal origin fits.
 */
function centredOrigin(
  startMm: number,
  endMm: number,
  wUnits: number,
  pitchMm: number
): number | null {
  const startU = startMm / pitchMm;
  const endU = endMm / pitchMm;
  const lo = Math.ceil((startU - EPS) / STEP) * STEP;
  const hi = Math.floor((endU - wUnits + EPS) / STEP) * STEP;
  if (hi < lo - EPS) return null;

  // Ideal (unsnapped) origin centres the socket in its slice.
  const ideal = startU + (endU - startU - wUnits) / 2;
  const snapped = Math.round(ideal / STEP) * STEP;
  return Math.min(hi, Math.max(lo, snapped));
}

interface Slice {
  readonly start: number;
  readonly end: number;
}

/** Every legal socket origin in the slice whose two overhangs stay under the ceiling. */
function legalOrigins(slice: Slice, units: number, pitchMm: number): number[] {
  const out: number[] = [];
  // `+ 0` turns the -0 that Math.ceil gives here into 0, which a layout can store.
  const first = Math.ceil((slice.start / pitchMm - EPS) / STEP) * STEP + 0;
  for (let o = first; (o + units) * pitchMm <= slice.end + EPS; o += STEP) {
    const before = o * pitchMm - slice.start;
    const after = slice.end - (o + units) * pitchMm;
    if (before <= MAX_SIDE_MM + EPS && after <= MAX_SIDE_MM + EPS) out.push(o);
  }
  return out;
}

/** Whether any of these walls reaches an occupied cell or the walls of another bin. */
function hitsNeighbour(
  body: readonly BodyRect[],
  occupied: ReadonlySet<string>,
  neighbours: readonly BodyRect[],
  pitchX: number,
  pitchY: number
): boolean {
  return body.some((r) => {
    if (neighbours.some((n) => bodiesOverlap(r, n))) return true;
    for (
      let cx = Math.floor((r.x0 / pitchX + EPS) / STEP) * STEP;
      cx < r.x1 / pitchX - EPS;
      cx += STEP
    ) {
      for (
        let cy = Math.floor((r.y0 / pitchY + EPS) / STEP) * STEP;
        cy < r.y1 / pitchY - EPS;
        cy += STEP
      ) {
        if (occupied.has(`${cx},${cy}`)) return true;
      }
    }
    return false;
  });
}

const NO_SIDES = { left: 0, right: 0, front: 0, back: 0 };
const NO_CELLS: ReadonlySet<string> = new Set();

interface MmSpan {
  readonly start: number;
  readonly end: number;
}

/**
 * The span cut back to the walls of the bins beside it, which can stand out past
 * their cells. `across` is the extent that the selection takes on the other
 * axis. The span never drops below the selection's own sockets.
 */
function clipToWalls(
  span: MmSpan,
  sockets: MmSpan,
  across: MmSpan,
  walls: readonly { readonly along: MmSpan; readonly across: MmSpan }[]
): MmSpan {
  let { start, end } = span;
  for (const wall of walls) {
    if (wall.across.start >= across.end - EPS || wall.across.end <= across.start + EPS) continue;
    const middle = (wall.along.start + wall.along.end) / 2;
    if (middle >= sockets.end) end = Math.max(sockets.end, Math.min(end, wall.along.start));
    else if (middle <= sockets.start)
      start = Math.min(sockets.start, Math.max(start, wall.along.end));
  }
  return { start, end };
}

/** Distinct sorted coordinates, treating near-equal values as one lane. */
function lanesOf(values: readonly number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    if (out.length === 0 || Math.abs(out[out.length - 1] - v) > EPS) out.push(v);
  }
  return out;
}

/**
 * Grow `[lo, hi]` (units) outward along one axis until it meets an occupied cell
 * or the drawer edge. `otherLo`/`otherHi` bound the perpendicular extent that
 * must be clear for a step to be taken, so growth stops at anything the
 * selection would actually collide with.
 */
function growSpan(
  lo: number,
  hi: number,
  otherLo: number,
  otherHi: number,
  limit: number,
  occupied: Set<string>,
  axis: 'x' | 'y'
): { lo: number; hi: number } {
  /** Is the whole perpendicular extent of the lane at `coord` unoccupied? */
  const laneIsClear = (coord: number): boolean => {
    for (let o = Math.floor((otherLo + EPS) / STEP) * STEP; o < otherHi - EPS; o += STEP) {
      const key = axis === 'x' ? `${coord},${o}` : `${o},${coord}`;
      if (occupied.has(key)) return false;
    }
    return true;
  };
  let newLo = lo;
  while (newLo - STEP >= -EPS && laneIsClear(newLo - STEP)) newLo -= STEP;
  let newHi = hi;
  while (newHi + STEP <= limit + EPS && laneIsClear(newHi)) newHi += STEP;
  return { lo: newLo, hi: newHi };
}

/**
 * Divide `[spanStartMm, spanEndMm]` among sockets of the given widths, giving
 * each bin an equal share of the leftover slack. Slices tile the span exactly.
 */
function planAxis(
  spanStartMm: number,
  spanEndMm: number,
  socketWidthsMm: readonly number[]
): AxisPlan {
  const totalSockets = socketWidthsMm.reduce((a, b) => a + b, 0);
  const slack = spanEndMm - spanStartMm - totalSockets;
  const share = slack / socketWidthsMm.length;
  const slices: { start: number; end: number }[] = [];
  let cursor = spanStartMm;
  for (const w of socketWidthsMm) {
    const start = cursor;
    const end = start + w + share;
    slices.push({ start, end });
    cursor = end;
  }
  return { slices };
}

/**
 * Compute positions + overhangs so the selected bins fill the space around them.
 *
 * Works on one bin (it absorbs its own surrounding gap) or many. The axis is
 * inferred: a row expands across, a column in depth, a grid on both. An axis
 * with no slack is left alone.
 */
export function resolveExpandToFit(
  bins: readonly Bin[],
  selectedIds: readonly BinId[],
  layout: Layout,
  baseplate: StoredBaseplateParams | undefined
): ExpandResult {
  const selectedSet = new Set(selectedIds);
  const selected = bins.filter((b) => selectedSet.has(b.id) && b.layerId !== STAGING_ID);
  if (selected.length === 0) return { ok: false, reason: 'ragged' };

  // Expansion grows the printed body, which is the size a lock freezes. Dropping
  // the locked bins and expanding the rest isn't an option: the plan divides one
  // span across the whole selection, so the survivors would tile over the very
  // bin that was meant to stay put.
  if (selected.some(isBinLocked)) return { ok: false, reason: 'locked' };

  // One layer only — each layer has its own grid, so a cross-layer selection has
  // no single span to divide.
  const layerId = selected[0].layerId;
  if (selected.some((b) => b.layerId !== layerId)) return { ok: false, reason: 'ragged' };

  const pitchX = layout.gridUnitMm;
  const pitchY = effectiveGridUnitMmY(layout);
  if (pitchX <= 0 || pitchY <= 0) return { ok: false, reason: 'ragged' };

  const cols = lanesOf(selected.map((b) => b.x));
  const rows = lanesOf(selected.map((b) => b.y));

  // A clean row, column, or full grid: every lane intersection is filled exactly
  // once, and each column shares a width / each row a depth. Anything else has
  // no unambiguous per-lane slice.
  if (cols.length * rows.length !== selected.length) return { ok: false, reason: 'ragged' };
  const laneOf = (v: number, lanes: readonly number[]): number =>
    lanes.findIndex((l) => Math.abs(l - v) <= EPS);
  const seen = new Set<string>();
  for (const b of selected) {
    const ci = laneOf(b.x, cols);
    const ri = laneOf(b.y, rows);
    if (ci < 0 || ri < 0) return { ok: false, reason: 'ragged' };
    const key = `${ci},${ri}`;
    if (seen.has(key)) return { ok: false, reason: 'ragged' };
    seen.add(key);
  }
  const widthOfCol = cols.map((c) => {
    const inCol = selected.filter((b) => Math.abs(b.x - c) <= EPS);
    return inCol[0].width;
  });
  const depthOfRow = rows.map((r) => {
    const inRow = selected.filter((b) => Math.abs(b.y - r) <= EPS);
    return inRow[0].depth;
  });
  if (selected.some((b) => Math.abs(b.width - widthOfCol[laneOf(b.x, cols)]) > EPS)) {
    return { ok: false, reason: 'ragged' };
  }
  if (selected.some((b) => Math.abs(b.depth - depthOfRow[laneOf(b.y, rows)]) > EPS)) {
    return { ok: false, reason: 'ragged' };
  }

  // Obstacles: same-layer bins (excluding the selection) and cells outside a
  // non-rectangular drawer outline. Where the shifted bins rest is checked
  // once the plan exists, against the stack as it stands, so a stack that is
  // already over the drawer can still expand without rising.
  const others = bins.filter((b) => !selectedSet.has(b.id));
  const occupied = createFootprintCellSet(others, layerId, layout, STEP);

  const selLoX = Math.min(...selected.map((b) => b.x));
  const selHiX = Math.max(...selected.map((b) => b.x + b.width));
  const selLoY = Math.min(...selected.map((b) => b.y));
  const selHiY = Math.max(...selected.map((b) => b.y + b.depth));

  const neighbours = others
    .filter((b) => b.layerId === layerId)
    .flatMap((b) => placedBodyRects(b, layout));

  // Baseplate padding sits OUTSIDE the grid extent, so a span that reached a
  // drawer edge also claims that edge's margin.
  const padAt = (reached: boolean, mm: number | undefined): number =>
    reached ? Math.max(0, mm ?? 0) : 0;
  const socketsX = { start: selLoX * pitchX, end: selHiX * pitchX };
  const socketsY = { start: selLoY * pitchY, end: selHiY * pitchY };
  const cellsX = growSpan(selLoX, selHiX, selLoY, selHiY, layout.drawer.width, occupied, 'x');
  const { start: startXmm, end: endXmm } = clipToWalls(
    {
      start: cellsX.lo * pitchX - padAt(cellsX.lo <= EPS, baseplate?.paddingLeft),
      end:
        cellsX.hi * pitchX +
        padAt(Math.abs(cellsX.hi - layout.drawer.width) <= EPS, baseplate?.paddingRight),
    },
    socketsX,
    socketsY,
    neighbours.map((n) => ({
      along: { start: n.x0, end: n.x1 },
      across: { start: n.y0, end: n.y1 },
    }))
  );
  // The depth grows over the full width that the bodies now take, so the corners
  // between the two directions stay clear as well.
  const cellsY = growSpan(
    selLoY,
    selHiY,
    startXmm / pitchX,
    endXmm / pitchX,
    layout.drawer.depth,
    occupied,
    'y'
  );
  const { start: startYmm, end: endYmm } = clipToWalls(
    {
      start: cellsY.lo * pitchY - padAt(cellsY.lo <= EPS, baseplate?.paddingFront),
      end:
        cellsY.hi * pitchY +
        padAt(Math.abs(cellsY.hi - layout.drawer.depth) <= EPS, baseplate?.paddingBack),
    },
    socketsY,
    { start: startXmm, end: endXmm },
    neighbours.map((n) => ({
      along: { start: n.y0, end: n.y1 },
      across: { start: n.x0, end: n.x1 },
    }))
  );

  const socketWmm = widthOfCol.map((w) => w * pitchX);
  const socketDmm = depthOfRow.map((d) => d * pitchY);
  const slackX = endXmm - startXmm - socketWmm.reduce((a, b) => a + b, 0);
  const slackY = endYmm - startYmm - socketDmm.reduce((a, b) => a + b, 0);
  if (slackX <= EPS && slackY <= EPS) return { ok: false, reason: 'no-slack' };

  const planX = planAxis(startXmm, endXmm, socketWmm);
  const planY = planAxis(startYmm, endYmm, socketDmm);

  const placements: ExpandPlacement[] = [];
  for (const b of selected) {
    const ci = laneOf(b.x, cols);
    const ri = laneOf(b.y, rows);
    const sx = planX.slices[ci];
    const sy = planY.slices[ri];

    let originX = centredOrigin(sx.start, sx.end, b.width, pitchX);
    let originY = centredOrigin(sy.start, sy.end, b.depth, pitchY);
    if (originX === null || originY === null) {
      return { ok: false, reason: 'no-grid-alignment' };
    }
    const centre = { x: originX, y: originY };
    // The spans clear what stands around the selection, not what reaches into a
    // gap inside it. A neighbour that the bin already meets does not count.
    if (!isShapedFootprint(b)) {
      const standing = grownRects(b, NO_SIDES, pitchX, pitchY);
      const meets = (n: BodyRect): boolean => standing.some((r) => bodiesOverlap(r, n));
      const onTaken = hitsNeighbour(standing, occupied, [], pitchX, pitchY);
      const hits = hitsNeighbour(
        [{ x0: sx.start, x1: sx.end, y0: sy.start, y1: sy.end }],
        onTaken ? NO_CELLS : occupied,
        neighbours.filter((n) => !meets(n)),
        pitchX,
        pitchY
      );
      if (hits) return { ok: false, reason: 'no-grid-alignment' };
    }
    // Another bin can stand in the cells that a custom shape leaves empty.
    if (isShapedFootprint(b)) {
      const xs = legalOrigins(sx, b.width, pitchX);
      const ys = legalOrigins(sy, b.depth, pitchY);
      if (xs.length === 0 || ys.length === 0) {
        return { ok: false, reason: 'slack-exceeds-overhang' };
      }
      const clear = xs
        .flatMap((x) => ys.map((y) => ({ x, y })))
        .sort(
          (p, q) =>
            Math.hypot(p.x - centre.x, p.y - centre.y) - Math.hypot(q.x - centre.x, q.y - centre.y)
        )
        .find((o) => {
          const sides = {
            left: o.x * pitchX - sx.start,
            right: sx.end - (o.x + b.width) * pitchX,
            front: o.y * pitchY - sy.start,
            back: sy.end - (o.y + b.depth) * pitchY,
          };
          const body = grownRects({ ...b, ...o }, sides, pitchX, pitchY);
          return !hitsNeighbour(body, occupied, neighbours, pitchX, pitchY);
        });
      if (!clear) return { ok: false, reason: 'no-grid-alignment' };
      originX = clear.x;
      originY = clear.y;
    }

    const left = originX * pitchX - sx.start;
    const right = sx.end - (originX + b.width) * pitchX;
    const front = originY * pitchY - sy.start;
    const back = sy.end - (originY + b.depth) * pitchY;

    if (
      left > MAX_SIDE_MM + EPS ||
      right > MAX_SIDE_MM + EPS ||
      front > MAX_SIDE_MM + EPS ||
      back > MAX_SIDE_MM + EPS
    ) {
      return { ok: false, reason: 'slack-exceeds-overhang' };
    }

    placements.push({
      binId: b.id,
      x: originX,
      y: originY,
      overhang: {
        enabled: true,
        left: Math.max(0, left),
        right: Math.max(0, right),
        front: Math.max(0, front),
        back: Math.max(0, back),
        feet: false,
      },
    });
  }

  const shifted = new Map(placements.map((p) => [p.binId, p]));
  const after = bins.map((b) => {
    const p = shifted.get(b.id);
    return p ? { ...b, x: gridUnits(p.x), y: gridUnits(p.y) } : b;
  });
  const restacked = newViolations(
    getRestingStack(bins, layout.layers),
    resolveRestingStack(after, layout.layers),
    layout.drawer.height
  );
  if (restacked.length > 0) {
    const overflows = restacked.some((v) => v.kind === 'exceeds_height');
    return { ok: false, reason: overflows ? 'lifts-stack' : 'rests-on-clearance' };
  }

  return { ok: true, placements };
}
