/**
 * The ground that the walls, the dividers and the open space of a bin take up,
 * as convex pieces in the frame of its mesh.
 */

import type { BinParams } from '@/features/bin-designer/types';
import type { Bound, Piece, Place } from '@/shared/components/preview/parts/clippedSurface';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { CompartmentConfig } from '@/shared/types/bin';
import { binDimensions, collarHeightMm } from '@/shared/utils/binDimensions';
import type { CellMask } from '@/shared/utils/cellMask';
import { isPartialMask } from '@/shared/utils/cellMask';
import { getCompartmentBounds, isRectangularCompartment } from '@/shared/utils/compartmentGrid';
import type { DividerJog, DividerRun } from '@/shared/utils/dividerRuns';
import { runFinder, runSlope } from '@/shared/utils/dividerRuns';
import { resolveOverhang, taperBandLevels, taperInsetAt } from '@/shared/utils/overhang';
import { planWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';

export type BinSide = 'front' | 'back' | 'left' | 'right';

/** Surfaces that meet at a bound belong to one side of it by this much. */
export const EDGE_MM = 0.05;
export const SIDES = ['front', 'back', 'left', 'right'] as const;
const CORNERS: readonly (readonly [BinSide, BinSide])[] = [
  ['front', 'left'],
  ['front', 'right'],
  ['back', 'left'],
  ['back', 'right'],
];

export const above = (z: number): Bound => [0, 0, 1, -z];
export const below = (z: number): Bound => [0, 0, -1, z];
export const turned = ([nx, ny, nz, d]: Bound): Bound => [-nx, -ny, -nz, -d];
export const moved = ([nx, ny, nz, d]: Bound, by: number): Bound => [nx, ny, nz, d + by];
const plus = (a: Bound, b: Bound): Bound => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];

const without = (piece: Piece, hole: Piece): Place =>
  hole.map((bound, i) => [...piece, ...hole.slice(0, i), turned(bound)]);

export interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** The ground beyond the inner face of each wall. */
type Walls = Readonly<Partial<Record<BinSide, Bound>>>;

export const wallsOf = ({ x0, x1, y0, y1 }: Rect): Readonly<Record<BinSide, Bound>> => ({
  front: [0, -1, 0, y0 + EDGE_MM],
  back: [0, 1, 0, -y1 + EDGE_MM],
  left: [-1, 0, 0, x0 + EDGE_MM],
  right: [1, 0, 0, -x1 + EDGE_MM],
});

/** What a rounded corner between two walls takes from the inside, up to the chord of its arc. */
const cornerOf = (a: Bound, b: Bound, radius: number): Bound => moved(plus(a, b), radius - EDGE_MM);

/** Everything between the walls and the rounded corners where two of them meet. */
export function roomWithin(walls: Walls, radius: number): Piece {
  const corners = CORNERS.flatMap(([a, b]) => {
    const [wallA, wallB] = [walls[a], walls[b]];
    return wallA && wallB && radius > 0 ? [turned(cornerOf(wallA, wallB, radius))] : [];
  });
  return [
    ...SIDES.flatMap((side) => {
      const wall = walls[side];
      return wall ? [turned(wall)] : [];
    }),
    ...corners,
  ];
}

/** One wall with its half of the corners, mitred against those of `others` beside it. */
export function wallPlace(
  walls: Readonly<Record<BinSide, Bound>>,
  side: BinSide,
  radius: number,
  others: readonly BinSide[] = SIDES
): Place {
  const face = walls[side];
  const beside = CORNERS.flatMap(([a, b]) => (a === side ? [b] : b === side ? [a] : []));
  const mitres = beside.flatMap((other) =>
    others.includes(other) ? [plus(face, turned(walls[other]))] : []
  );
  const corners = radius > 0 ? beside.map((other) => cornerOf(face, walls[other], radius)) : [];
  return [[face, ...mitres], ...corners.map((corner) => [corner, turned(face), ...mitres])];
}

/** A stretch of height in which every wall is one plane. */
export interface Storey {
  readonly span: Piece;
  readonly walls: Readonly<Record<BinSide, Bound>>;
}

export function storeysOf(params: BinParams, rect: Rect): readonly Storey[] {
  const { floorZ, wallHeight } = binDimensions(params);
  const upright = wallsOf(rect);
  const { taper } = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  if (!taper) return [{ span: [], walls: upright }];
  const height = wallHeight + collarHeightMm(params);
  const levels = taperBandLevels(taper, height, params.wallThickness);
  const lean = (side: BinSide, from: number, to: number): Bound => {
    const inset = taperInsetAt(taper, taper[side], from, height);
    const slope = (taperInsetAt(taper, taper[side], to, height) - inset) / (to - from);
    return plus(upright[side], [0, 0, slope, inset - slope * (floorZ + from)]);
  };
  // A floor can lie right at a level, and belongs to one storey.
  const seam = (level: number): number => floorZ + level + EDGE_MM;
  const leaning = levels.slice(1).map((to, i): Storey => {
    const from = levels[i];
    return {
      span: [above(seam(from)), below(seam(to))],
      walls: {
        front: lean('front', from, to),
        back: lean('back', from, to),
        left: lean('left', from, to),
        right: lean('right', from, to),
      },
    };
  });
  return [...leaning, { span: [above(seam(levels[levels.length - 1]))], walls: upright }];
}

/**
 * The inside of a custom shape and the ground of its walls. Each piece is a
 * stretch of one row of cells that has the same walls all along it.
 */
export function maskedGround(
  { cols, rows, cells }: CellMask,
  { x0, x1, y0 }: Rect,
  [cellW, cellD]: readonly [number, number],
  radius: number
): { readonly inside: Place; readonly walls: Place } {
  const filled = (col: number, row: number): boolean =>
    col >= 0 && col < cols && row >= 0 && row < rows && cells[row * cols + col] === 1;
  // Where only the cell across a corner is missing, the walls turn there.
  const turnsAt = (col: number, row: number): readonly (readonly [BinSide, BinSide])[] =>
    CORNERS.filter(([a, b]) => {
      const nextRow = row + (a === 'front' ? -1 : 1);
      const nextCol = col + (b === 'left' ? -1 : 1);
      return filled(col, nextRow) && filled(nextCol, row) && !filled(nextCol, nextRow);
    });
  const goesOn = (col: number, row: number): boolean =>
    filled(col, row) &&
    filled(col - 1, row) &&
    filled(col, row - 1) === filled(col - 1, row - 1) &&
    filled(col, row + 1) === filled(col - 1, row + 1) &&
    turnsAt(col, row).length === 0 &&
    turnsAt(col - 1, row).length === 0;
  // From the edge of the outermost cells to the inner face of the wall.
  const inset = (cols * cellW - (x1 - x0)) / 2;

  const inside: Piece[] = [];
  const walls: Piece[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!filled(col, row) || goesOn(col, row)) continue;
      let end = col + 1;
      while (goesOn(end, row)) end++;
      const ground: Rect = {
        x0: x0 - inset + col * cellW,
        x1: x0 - inset + end * cellW,
        y0: y0 - inset + row * cellD,
        y1: y0 - inset + (row + 1) * cellD,
      };
      const faces = wallsOf({
        x0: ground.x0 + inset,
        x1: ground.x1 - inset,
        y0: ground.y0 + inset,
        y1: ground.y1 - inset,
      });
      const room = roomWithin(
        {
          ...(filled(col, row - 1) ? {} : { front: faces.front }),
          ...(filled(col, row + 1) ? {} : { back: faces.back }),
          ...(filled(col - 1, row) ? {} : { left: faces.left }),
          ...(filled(end, row) ? {} : { right: faces.right }),
        },
        radius
      );
      const edges = Object.values(wallsOf(ground)).map((bound) => turned(moved(bound, -EDGE_MM)));
      const open = turnsAt(col, row).reduce<Place>(
        (pieces, [a, b]) => pieces.flatMap((piece) => without(piece, [faces[a], faces[b]])),
        [[...edges, ...room]]
      );
      inside.push(...open);
      walls.push(
        ...without(edges, room),
        ...turnsAt(col, row).flatMap(([a, b]) => {
          // The outer corner there is rounded, out into the missing cell.
          const beyond = wallsOf(ground);
          const reach = [a, b].map((side) =>
            moved(turned(beyond[side]), GRIDFINITY_SPEC.BOX_CORNER_RADIUS)
          );
          return [
            [...edges, faces[a], faces[b]],
            [beyond[a], beyond[b], ...reach],
          ];
        })
      );
    }
  }
  return { inside, walls };
}

export interface DividerFrame {
  readonly thickness: number;
  readonly top: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly innerW: number;
  readonly innerD: number;
}

/** The two faces of a divider, each with the ground on the divider's side of it. */
function dividerFaces(run: DividerRun, frame: DividerFrame): { low: Bound; high: Bound } {
  const { axis, line, from, offsetStart, rakeDeg } = run;
  const { thickness, top, offsetX, offsetY } = frame;
  const slope = runSlope(run);
  const lean = Math.tan((rakeDeg * Math.PI) / 180);
  // How far a point stands off the middle of the divider, square to it in plan.
  const square = Math.hypot(1, slope);
  const half = (thickness / 2) * Math.hypot(1, lean / square) + EDGE_MM;
  const [ox, oy] = axis === 'y' ? [offsetX, offsetY] : [offsetY, offsetX];
  const across = 1 / square;
  const along = -slope / square;
  const up = lean / square;
  const d = -across * (line + offsetStart + ox) - along * (from + oy) - up * top;
  const face = (sign: 1 | -1): Bound => {
    const [a, b] = [sign * across, sign * along];
    return axis === 'y' ? [a, b, sign * up, sign * d + half] : [b, a, sign * up, sign * d + half];
  };
  return { low: face(1), high: face(-1) };
}

export function dividerPiece(run: DividerRun, frame: DividerFrame): Piece {
  const { axis, from, to } = run;
  const { thickness, offsetX, offsetY, innerW, innerD } = frame;
  const { low, high } = dividerFaces(run, frame);
  // At a junction it reaches the far side of the divider it meets, so a corner is whole.
  const length = axis === 'y' ? innerD : innerW;
  const start = from <= -length / 2 + EDGE_MM ? from : from - thickness / 2;
  const end = to >= length / 2 - EDGE_MM ? to : to + thickness / 2;
  const ends: Piece =
    axis === 'y'
      ? [
          [0, 1, 0, -(start + offsetY)],
          [0, -1, 0, end + offsetY],
        ]
      : [
          [1, 0, 0, -(start + offsetX)],
          [-1, 0, 0, end + offsetX],
        ];
  return [low, high, ...ends];
}

/** The wall that joins the end of a moved divider to its line, if this one does. */
export function jogPiece(jog: DividerJog, run: DividerRun, frame: DividerFrame): Piece | null {
  const upright = run.axis === 'y';
  const across = upright ? [jog.x0, jog.x1] : [jog.y0, jog.y1];
  const [at, other] = upright ? [jog.y0, jog.y1] : [jog.x0, jog.x1];
  if (at !== other) return null;
  const offset = at === run.from ? run.offsetStart : at === run.to ? run.offsetEnd : 0;
  const [near, far] = [Math.min(0, offset), Math.max(0, offset)].map((by) => run.line + by);
  const joins = across.every((v) => v >= near - EDGE_MM && v <= far + EDGE_MM);
  if (offset === 0 || !joins) return null;
  const { low, high } = dividerFaces(run, frame);
  return [...jogBounds(jog, frame), turned(offset > 0 ? low : high)];
}

function jogBounds(jog: DividerJog, { thickness, offsetX, offsetY }: DividerFrame): Piece {
  const half = thickness / 2;
  return [
    [1, 0, 0, -(Math.min(jog.x0, jog.x1) + offsetX) + half + EDGE_MM],
    [-1, 0, 0, Math.max(jog.x0, jog.x1) + offsetX + half + EDGE_MM],
    [0, 1, 0, -(Math.min(jog.y0, jog.y1) + offsetY) + half + EDGE_MM],
    [0, -1, 0, Math.max(jog.y0, jog.y1) + offsetY + half + EDGE_MM],
  ];
}

/** The part of a jog's footprint that lies in one cell of the grid, by the bounds that cut the cell. */
function jogInCell(jog: DividerJog, cell: Rect, frame: DividerFrame): Piece | null {
  const reach = frame.thickness / 2 + EDGE_MM;
  const x0 = Math.min(jog.x0, jog.x1) + frame.offsetX - reach;
  const x1 = Math.max(jog.x0, jog.x1) + frame.offsetX + reach;
  const y0 = Math.min(jog.y0, jog.y1) + frame.offsetY - reach;
  const y1 = Math.max(jog.y0, jog.y1) + frame.offsetY + reach;
  if (x0 >= cell.x1 || x1 <= cell.x0 || y0 >= cell.y1 || y1 <= cell.y0) return null;
  return [
    ...(x0 > cell.x0 ? [[1, 0, 0, -x0] as const] : []),
    ...(x1 < cell.x1 ? [[-1, 0, 0, x1] as const] : []),
    ...(y0 > cell.y0 ? [[0, 1, 0, -y0] as const] : []),
    ...(y1 < cell.y1 ? [[0, -1, 0, y1] as const] : []),
  ];
}

const isMoved = ({ offsetStart, offsetEnd, rakeDeg }: DividerRun): boolean =>
  offsetStart !== 0 || offsetEnd !== 0 || rakeDeg !== 0;

const STEPS = [-1, 0, 1] as const;
type Step = (typeof STEPS)[number];

interface Share {
  readonly step: Step;
  readonly bounds: Piece;
}

/**
 * The ground of each compartment between its dividers. A divider that moved into
 * a cell leaves the strip behind it to the compartment across, so each cell is
 * shared out between its own compartment and those round it.
 */
export function openingsOf(
  config: CompartmentConfig,
  runs: readonly DividerRun[],
  jogs: readonly DividerJog[],
  frame: DividerFrame
): ReadonlyMap<number, Place> {
  const { cols, rows, cells } = config;
  const { innerW, innerD, offsetX, offsetY } = frame;
  const runAt = runFinder(runs);
  const x = (col: number): number => offsetX - innerW / 2 + (col * innerW) / cols;
  const y = (row: number): number => offsetY - innerD / 2 + (row * innerD) / rows;

  /** The stretches of a block along one axis, each with the step to the cell that owns it. */
  const shared = (
    before: DividerRun | undefined,
    after: DividerRun | undefined,
    edges: Piece
  ): readonly Share[] => {
    const low = before && dividerFaces(before, frame);
    const high = after && dividerFaces(after, frame);
    const own = [...(low ? [turned(low.high)] : []), ...(high ? [turned(high.low)] : [])];
    return [
      { step: 0, bounds: [...edges, ...own] },
      ...(low && isMoved(before)
        ? [{ step: -1, bounds: [...edges, turned(low.low)] } as const]
        : []),
      ...(high && isMoved(after)
        ? [{ step: 1, bounds: [...edges, turned(high.high)] } as const]
        : []),
    ];
  };

  const runInto = (
    axis: DividerRun['axis'],
    boundary: number,
    cell: number,
    step: Step
  ): DividerRun | undefined => {
    const own = runAt(axis, boundary, cell);
    if (step === 0) return own;
    const run = own ?? runAt(axis, boundary, cell + step);
    if (!run) return undefined;
    const edge = step > 0 ? cell + 1 : cell;
    const line = axis === 'x' ? x(edge) - offsetX : y(edge) - offsetY;
    if (own) return (step > 0 ? own.to - line : line - own.from) > -EDGE_MM ? own : undefined;
    return (step > 0 ? line - run.from : run.to - line) > EDGE_MM ? run : undefined;
  };

  const openings = new Map<number, Piece[]>();
  const share = (minCol: number, minRow: number, maxCol: number, maxRow: number): void => {
    const block: Rect = { x0: x(minCol), x1: x(maxCol + 1), y0: y(minRow), y1: y(maxRow + 1) };
    const across = (step: Step): readonly Share[] =>
      shared(runInto('y', minCol, minRow, step), runInto('y', maxCol + 1, minRow, step), [
        ...(minCol > 0 ? [[1, 0, 0, -block.x0] as const] : []),
        ...(maxCol < cols - 1 ? [[-1, 0, 0, block.x1] as const] : []),
      ]);
    const along = (step: Step): readonly Share[] =>
      shared(runInto('x', minRow, minCol, step), runInto('x', maxRow + 1, minCol, step), [
        ...(minRow > 0 ? [[0, 1, 0, -block.y0] as const] : []),
        ...(maxRow < rows - 1 ? [[0, -1, 0, block.y1] as const] : []),
      ]);
    const walls = jogs.flatMap((jog) => {
      const piece = jogInCell(jog, block, frame);
      return piece ? [piece] : [];
    });
    for (const stepX of STEPS) {
      for (const stepY of STEPS) {
        const a = across(stepY).find(({ step }) => step === stepX);
        const b = along(stepX).find(({ step }) => step === stepY);
        if (!a || !b) continue;
        const owner = cells[(minRow + b.step) * cols + minCol + a.step];
        const place = walls.reduce<Place>(
          (pieces, wall) => pieces.flatMap((piece) => without(piece, wall)),
          [[...a.bounds, ...b.bounds]]
        );
        openings.set(owner, [...(openings.get(owner) ?? []), ...place]);
      }
    }
  };

  const whole = !runs.some(isMoved);
  for (const id of new Set(cells)) {
    const bounds = getCompartmentBounds(config, id);
    if (whole && bounds && isRectangularCompartment(config, id)) {
      share(bounds.minCol, bounds.minRow, bounds.maxCol, bounds.maxRow);
      continue;
    }
    cells.forEach((cell, i) => {
      const [col, row] = [i % cols, Math.floor(i / cols)];
      if (cell === id) share(col, row, col, row);
    });
  }
  return openings;
}

type Stretch = readonly [from: number, to: number];
const beyond = (alongX: boolean, at: number): Bound => (alongX ? [1, 0, 0, -at] : [0, 1, 0, -at]);

/** What `taken` leaves of an endless line. */
function gapsBetween(taken: readonly Stretch[]): readonly Stretch[] {
  const gaps: Stretch[] = [];
  let at = -Infinity;
  for (const [from, to] of [...taken].sort((a, b) => a[0] - b[0])) {
    if (from > at + EDGE_MM) gaps.push([at, from]);
    at = Math.max(at, to);
  }
  return at < Infinity ? [...gaps, [at, Infinity]] : gaps;
}

/** The ground along the walls that label slots take up, and the rest. Null without slots. */
export function labelSlotGround(
  params: BinParams,
  rect: Rect
): { readonly own: Place; readonly rest: Place } | null {
  const { floorZ, wallHeight } = binDimensions(params);
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const plan = planWallLabelSlots(
    params,
    {
      wallHeightMm: wallHeight + collarHeightMm(params),
      gridUnitMmX: gridUnitMm,
      gridUnitMmY,
    },
    effectiveLabelSocketClearance(params.nozzleSizeMm, params.label.plateFitOffset)
  );
  if (plan.slots.length === 0) return null;
  const from = above(floorZ + plan.bossBottomZ - EDGE_MM);
  const depth = plan.bossDepthMm + EDGE_MM;
  const walls = wallsOf(rect);
  const slotted = SIDES.filter((side) => plan.slots.some((slot) => slot.side === side));
  const own: Piece[] = [];
  const rest: Piece[] = [[turned(from)]];
  const before: Bound[] = [];
  for (const side of slotted) {
    const alongX = side === 'front' || side === 'back';
    const half = (alongX ? gridUnitMm : gridUnitMmY) / 2;
    // A slot has its whole cell, as a channel can join it to the one round the corner.
    const taken = plan.slots
      .filter((slot) => slot.side === side)
      .map(({ offset }): Stretch => [offset - half, offset + half]);
    // The side walls leave their corners to this wall, and their slots reach into them.
    if (alongX && slotted.includes('left')) taken.push([-Infinity, rect.x0 + depth]);
    if (alongX && slotted.includes('right')) taken.push([rect.x1 - depth, Infinity]);
    const strip = moved(walls[side], depth);
    const within = ([start, end]: Stretch): Piece => [
      from,
      strip,
      ...before,
      ...(start > -Infinity ? [beyond(alongX, start)] : []),
      ...(end < Infinity ? [turned(beyond(alongX, end))] : []),
    ];
    const gaps = gapsBetween(taken);
    rest.push(...gaps.map(within));
    own.push(...gapsBetween(gaps).map(within));
    before.push(turned(strip));
  }
  return { own, rest: [...rest, [from, ...before]] };
}
