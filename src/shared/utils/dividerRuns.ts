/**
 * Where the dividers of a compartment grid stand in plan, in mm from the middle
 * of the interior. A divider follows a grid line, apart from its offsets.
 */

import type { CompartmentConfig } from '@/shared/types/bin';
import type { ConvexRegion, PlanPoint } from '@/shared/utils/convexRegion';
import {
  buildOverrideLookup,
  dividerFootDrift,
  findPairAwareRuns,
  overrideKey,
} from '@/shared/utils/dividerOverrides';

type Axis = 'x' | 'y';

/** The divider between two compartments, as far as they are neighbours without a break. */
export interface DividerRun {
  /** The axis that its grid line runs along. */
  readonly axis: Axis;
  /** The cell that its grid line lies before. */
  readonly boundary: number;
  /** The cells along the line that it spans, as `[start, end)`. */
  readonly start: number;
  readonly end: number;
  /** Its grid line, and where it starts and ends along it. */
  readonly line: number;
  readonly from: number;
  readonly to: number;
  /** How far its two ends stand off the line. */
  readonly offsetStart: number;
  readonly offsetEnd: number;
  readonly rakeDeg: number;
}

interface GridSide {
  readonly count: number;
  readonly length: number;
}

const gridLine = ({ count, length }: GridSide, cell: number): number =>
  -length / 2 + (cell * length) / count;

const isStraight = ({ offsetStart, offsetEnd, rakeDeg }: DividerRun): boolean =>
  offsetStart === offsetEnd && rakeDeg === 0;

/** Those along Y first, then those along X. */
export function dividerRuns(
  { cols, rows, cells, dividerOverrides }: CompartmentConfig,
  innerW: number,
  innerD: number
): readonly DividerRun[] {
  const overrides = buildOverrideLookup(dividerOverrides);
  const along = (
    axis: Axis,
    count: number,
    length: number,
    across: GridSide,
    cellAt: (pos: number, side: number) => number
  ): DividerRun[] =>
    Array.from({ length: across.count - 1 }, (_, i) => i + 1).flatMap((boundary) =>
      findPairAwareRuns(count, (pos) => {
        const before = cellAt(pos, boundary - 1);
        const after = cellAt(pos, boundary);
        return before === after ? null : overrideKey(before, after);
      }).map(({ start, end, pairKey }) => {
        const { offsetStart = 0, offsetEnd = 0, rakeDeg = 0 } = overrides.get(pairKey) ?? {};
        return {
          axis,
          boundary,
          start,
          end,
          line: gridLine(across, boundary),
          from: gridLine({ count, length }, start),
          to: gridLine({ count, length }, end),
          offsetStart,
          offsetEnd,
          rakeDeg,
        };
      })
    );
  const columns = { count: cols, length: innerW };
  const lines = { count: rows, length: innerD };
  return endedAtThroughDividers(
    [
      ...along('y', rows, innerD, columns, (row, col) => cells[row * cols + col]),
      ...along('x', cols, innerW, lines, (col, row) => cells[row * cols + col]),
    ],
    { x: innerW / cols, y: innerD / rows }
  );
}

function endedAtThroughDividers(
  runs: readonly DividerRun[],
  cellSize: Readonly<Record<Axis, number>>
): readonly DividerRun[] {
  const runAt = runFinder(runs);
  const throughOffset = (run: DividerRun, cell: number): number => {
    const { axis, boundary, offsetStart } = run;
    const acrossAxis = axis === 'x' ? 'y' : 'x';
    const before = runAt(acrossAxis, cell, boundary - 1);
    const after = runAt(acrossAxis, cell, boundary);
    const isCrossing = runAt(axis, boundary, cell === run.start ? cell - 1 : cell) !== undefined;
    if (!before || !after || isCrossing) return 0;
    const offset = before.offsetStart;
    const holds =
      [run, before, after].every(isStraight) &&
      after.offsetStart === offset &&
      Math.abs(offset) < cellSize[axis] &&
      Math.abs(offsetStart) < cellSize[acrossAxis];
    return holds ? offset : 0;
  };
  return runs.map((run) => {
    const from = run.from + throughOffset(run, run.start);
    const to = run.to + throughOffset(run, run.end);
    return to > from ? { ...run, from, to } : run;
  });
}

export function joinedRuns(runs: readonly DividerRun[]): readonly DividerRun[] {
  return runs.reduce<DividerRun[]>((done, run) => {
    const last = done.at(-1);
    if (last?.axis !== run.axis || last.boundary !== run.boundary || last.end !== run.start) {
      return [...done, run];
    }
    return [...done.slice(0, -1), { ...last, end: run.end, to: run.to }];
  }, []);
}

/** How far a run moves across its grid line for each mm along it. */
export function runSlope({ offsetStart, offsetEnd, from, to }: DividerRun): number {
  return (offsetEnd - offsetStart) / (to - from);
}

/** Finds the run that stands on a grid line beside one cell along it. */
export function runFinder(
  runs: readonly DividerRun[]
): (axis: Axis, boundary: number, cell: number) => DividerRun | undefined {
  const found = new Map<string, DividerRun>();
  for (const run of runs) {
    for (let cell = run.start; cell < run.end; cell++) {
      found.set(`${run.axis}|${run.boundary}|${cell}`, run);
    }
  }
  return (axis, boundary, cell) => found.get(`${axis}|${boundary}|${cell}`);
}

/** A connecting wall, axis-aligned, between two ends of a moved divider run. Centre line in mm. */
export interface DividerJog {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * Four grid cells round a junction, seen along one of the two lines that cross
 * there: 0 is before the junction or the line, 1 is after it.
 */
interface Junction {
  readonly cellAt: (along: 0 | 1, across: 0 | 1) => number;
  /** The pieces of this line before and after the junction. */
  readonly pieces: readonly [DividerRun | undefined, DividerRun | undefined];
  /** The same for the line that crosses it. */
  readonly crossing: readonly [DividerRun | undefined, DividerRun | undefined];
  /** The cell after the junction along this line, and along the one that crosses it. */
  readonly cell: number;
  readonly crossingCell: number;
  /** How far the next grid lines beside this one are. */
  readonly cellAcross: number;
}

/** A part of a line, in mm from the junction on it. */
type Stretch = readonly [from: number, to: number];

/** How far a run stands off its line at a grid line that it meets. */
function offsetAt(run: DividerRun | undefined, cell: number): number {
  if (!run) return 0;
  if (cell === run.start) return run.offsetStart;
  if (cell === run.end) return run.offsetEnd;
  return (
    run.offsetStart +
    ((run.offsetEnd - run.offsetStart) * (cell - run.start)) / (run.end - run.start)
  );
}

/**
 * The stretches, across a line, where its two pieces at a junction need a wall
 * between them. Near the junction, each piece parts the two sides of its line
 * as far as the line that crosses it, and the other way round. So the two
 * pieces' ends are joined only where that leaves two compartments side by side.
 */
function jogStretches(junction: Junction): Stretch[] {
  const { cellAt, pieces, crossing, cell, crossingCell, cellAcross } = junction;
  const [before, after] = pieces;
  // One run through the junction is one wall: nothing to join.
  if (before && before === after) return [];
  // A leaning piece is a plane the box could not follow down to the floor.
  if (before?.rakeDeg || after?.rakeDeg) return [];
  const ends = [offsetAt(before, cell), offsetAt(after, cell)];
  if (ends.every((offset) => offset === 0)) return [];
  // A move past the next grid line crosses walls this cannot reason about.
  if (ends.some((offset) => Math.abs(offset) >= cellAcross)) return [];

  // An angled wall that crosses the line can pass the junction between the two ends.
  const passes = crossing.flatMap((run, side) => {
    if (!run) return [];
    const at = -offsetAt(run, crossingCell) / runSlope(run);
    return Number.isFinite(at) && at > 0 === (side === 1) ? [at] : [];
  });
  const low = Math.min(0, ...ends);
  const high = Math.max(0, ...ends);
  const stops = [...new Set([0, ...ends, ...passes.filter((at) => at > low && at < high)])].sort(
    (p, q) => p - q
  );

  const stretches: Stretch[] = [];
  for (let i = 1; i < stops.length; i++) {
    const [from, to] = [stops[i - 1], stops[i]];
    const middle = (from + to) / 2;
    const sides = ends.map((offset): 0 | 1 => (middle < offset ? 0 : 1));
    const wall = crossing[middle < 0 ? 0 : 1];
    let parted: readonly [0 | 1, 0 | 1] = [0, 1];
    if (wall) {
      const at = offsetAt(wall, crossingCell) + runSlope(wall) * middle;
      // It stands on the line, so it is the wall that the two ends need.
      if (at === 0) continue;
      parted = at < 0 ? [1, 1] : [0, 0];
    }
    if (cellAt(parted[0], sides[0]) === cellAt(parted[1], sides[1])) continue;
    if (wall?.rakeDeg) return [];
    stretches.push([from, to]);
  }
  return stretches;
}

/** Whether a stretch is the one that starts at the junction, on one side of it. */
const isFirst = ([from, to]: Stretch, side: -1 | 1): boolean => (side < 0 ? to : from) === 0;

/**
 * Two dividers that cross beyond the junction shut in the ground between them
 * where its other two sides get a wall too. Gives `stretches` without the one
 * on such a side, so that this ground belongs to a compartment.
 */
function withoutShutGround(
  stretches: readonly Stretch[],
  { pieces, crossing, cell, crossingCell }: Junction,
  crossingStretches: readonly Stretch[]
): readonly Stretch[] {
  const sides = [-1, 1] as const;
  const shut = sides.filter((side) =>
    sides.some(
      (end) =>
        offsetAt(pieces[end < 0 ? 0 : 1], cell) * side > 0 &&
        offsetAt(crossing[side < 0 ? 0 : 1], crossingCell) * end > 0 &&
        crossingStretches.some((stretch) => isFirst(stretch, end))
    )
  );
  return stretches.filter((stretch) => !shut.some((side) => isFirst(stretch, side)));
}

function joined(stretches: readonly Stretch[]): readonly Stretch[] {
  return stretches.reduce<Stretch[]>((done, [from, to]) => {
    const last = done.at(-1);
    if (last?.[1] !== from) return [...done, [from, to]];
    return [...done.slice(0, -1), [last[0], to]];
  }, []);
}

const endsOffLine = (
  pieces: readonly (DividerRun | undefined)[],
  cell: number,
  line: number
): boolean =>
  pieces.some(
    (run) =>
      run && ((run.start === cell && run.from !== line) || (run.end === cell && run.to !== line))
  );

/**
 * The walls that join a moved divider to the walls at its ends. Every wall
 * stands on its own grid line apart from its offset, so where two pieces of
 * one line sit at different offsets, the boundary between their compartments
 * jogs across the line, and without one of these the pockets on either side
 * meet through a gap.
 */
export function dividerJogs(
  config: CompartmentConfig,
  innerW: number,
  innerD: number,
  runs: readonly DividerRun[] = dividerRuns(config, innerW, innerD)
): DividerJog[] {
  const { cols, rows, cells } = config;
  if (runs.every(({ offsetStart, offsetEnd }) => offsetStart === 0 && offsetEnd === 0)) return [];
  const runAt = runFinder(runs);
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const along: DividerJog[] = [];
  const across: DividerJog[] = [];
  for (let row = 1; row < rows; row++) {
    for (let col = 1; col < cols; col++) {
      const x = gridLine({ count: cols, length: innerW }, col);
      const y = gridLine({ count: rows, length: innerD }, row);
      const cellAt = (right: 0 | 1, up: 0 | 1) => cells[(row - 1 + up) * cols + col - 1 + right];
      const level = [runAt('x', row, col - 1), runAt('x', row, col)] as const;
      const upright = [runAt('y', col, row - 1), runAt('y', col, row)] as const;
      if (endsOffLine(level, col, x) || endsOffLine(upright, row, y)) continue;
      const beside = jogStretches({
        cellAt,
        pieces: level,
        crossing: upright,
        cell: col,
        crossingCell: row,
        cellAcross: cellD,
      });
      for (const [a, b] of joined(beside)) along.push({ x0: x, y0: y + a, x1: x, y1: y + b });
      const column = {
        cellAt: (up: 0 | 1, right: 0 | 1) => cellAt(right, up),
        pieces: upright,
        crossing: level,
        cell: row,
        crossingCell: col,
        cellAcross: cellW,
      };
      for (const [a, b] of joined(withoutShutGround(jogStretches(column), column, beside))) {
        across.push({ x0: x + a, y0: y, x1: x + b, y1: y });
      }
    }
  }
  return [...along, ...across];
}

/**
 * The outline of one divider where it meets the floor, for a wall that is built
 * on its own. A leaning wall meets it off to the side of its top, and in a
 * wider strip. An angled one can reach past the interior.
 */
export function runFootprint(
  run: DividerRun,
  thickness: number,
  dividerHeight: number
): ConvexRegion {
  const drift = dividerFootDrift(run, dividerHeight);
  const length = run.to - run.from;
  const sideways = run.offsetEnd - run.offsetStart;
  const slant = Math.hypot(length, sideways);
  const lean = (dividerFootDrift(run, 1) * length) / slant;
  const reach = ((thickness / 2) * Math.hypot(1, lean)) / slant;
  const start = run.line + run.offsetStart + drift;
  const end = run.line + run.offsetEnd + drift;
  const corners: PlanPoint[] = [
    [run.from + sideways * reach, start - length * reach],
    [run.to + sideways * reach, end - length * reach],
    [run.to - sideways * reach, end + length * reach],
    [run.from - sideways * reach, start + length * reach],
  ];
  return run.axis === 'x' ? corners : corners.map(([a, b]): PlanPoint => [b, a]).reverse();
}

/** The footprints of all dividers and of the jogs between them. They overlap where the walls meet. */
export function dividerFootprints(
  config: CompartmentConfig,
  innerW: number,
  innerD: number,
  dividerHeight: number
): readonly ConvexRegion[] {
  const runs = dividerRuns(config, innerW, innerD);
  const half = config.thickness / 2;
  return [
    ...runs.map((run) => runFootprint(run, config.thickness, dividerHeight)),
    ...dividerJogs(config, innerW, innerD, runs).map(({ x0, y0, x1, y1 }): ConvexRegion => [
      [x0 - half, y0 - half],
      [x1 + half, y0 - half],
      [x1 + half, y1 + half],
      [x0 - half, y1 + half],
    ]),
  ];
}
