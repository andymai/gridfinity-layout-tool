import type { Grid, HeightGrid } from './heightGrid';
import { cellAt, EMPTY, heightGrid, noise, spreadDistance, xOf, yOf } from './heightGrid';
import type { SnowHeights } from './snowCover';
import { LIGHT } from './snowLight';

/** One sheet of snow, ready to draw. Heights are of its underside, in mm. */
export interface SnowLayer {
  readonly position: Float32Array;
  readonly index: Uint32Array;
  /** The slope of what is under the snow, then the slope that the snow adds. */
  readonly slope: Float32Array;
  /** How much of the sky a point sees, then how much of the lamp. */
  readonly light: Float32Array;
  readonly depth: Float32Array;
  /** From 0 to 1, where snow comes later. */
  readonly late: Float32Array;
  /** The distance to the wall beside it, in mm, or one of the marks below. */
  readonly near: Float32Array;
  /** Null on the ground, which is no part. */
  readonly heights: SnowHeights | null;
}

export interface SnowField {
  readonly layers: readonly SnowLayer[];
  readonly half: readonly [x: number, y: number];
  readonly center: readonly [x: number, y: number];
  /** The lowest floor inside the outline of the model. */
  readonly floorZ: number;
}

/** On the ground, with no wall to hold it. */
export const NEAR_GROUND = 99;
/** On top of a rim or a divider. */
export const NEAR_RIM = 50;
/** How much of the snow on a rim a shake takes along. */
export const RIM_LOOSE = 0.4;

const DRIFT_CELL_MM = 0.5;
const CAP_CELL_MM = 0.2;
const GROUND_CELL_MM = 0.6;
/** A surface with less room than this from its middle to its edge is a rim. */
const RIM_MM = 3;
/** Under the lip and into the walls, which hide the edge of the sheet. */
const TUCK_MM = 1.9;
const GROUND_REACH_MM = 22;
/** Snow blows this far in under the body, which is wider than its feet. */
const BLOWN_UNDER_MM = 3;
/** How far a cell can step up and still be the same surface. */
const STEP = 1.2;
/** Higher than the lamp, so that the shadow of a wall leaves room for light. */
const LAMP_LIFT = 1.45;

interface Sheet extends Grid {
  readonly laid: Uint8Array;
  /** The open cell that snow tucked into a wall belongs to. */
  readonly source: Uint32Array;
  readonly base: Float32Array;
  readonly depth: Float32Array;
  readonly late: Float32Array;
  readonly near: Float32Array;
  readonly sky: Float32Array;
  readonly lamp: Float32Array;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const besides = (nx: number): readonly number[] => [1, -1, nx, -nx];

function sheetOn(grid: Grid): Sheet {
  const n = grid.nx * grid.ny;
  const { cell, nx, ny, ox, oy } = grid;
  return {
    ...{ cell, nx, ny, ox, oy },
    laid: new Uint8Array(n),
    source: Uint32Array.from({ length: n }, (_, k) => k),
    base: new Float32Array(n),
    depth: new Float32Array(n),
    late: new Float32Array(n),
    near: new Float32Array(n),
    sky: new Float32Array(n).fill(1),
    lamp: new Float32Array(n).fill(1),
  };
}

interface Surfaces {
  readonly region: Int32Array;
  readonly toWall: Float32Array;
  readonly toDrop: Float32Array;
  /** How high the walls round each region are. */
  readonly wallHeight: readonly number[];
  /** From the middle of each region to its nearest edge. */
  readonly reach: Float32Array;
}

/** Splits the model as seen from above into surfaces that snow can lie on. */
function surfacesOf(grid: HeightGrid): Surfaces {
  const { top, cell, nx } = grid;
  const n = top.length;
  const step = cell * STEP;
  const region = new Int32Array(n).fill(-1);
  const toWall = new Float32Array(n).fill(Infinity);
  const toDrop = new Float32Array(n).fill(Infinity);
  const wallHeight: number[] = [];
  for (let start = 0; start < n; start++) {
    if (region[start] >= 0 || top[start] === EMPTY) continue;
    const id = wallHeight.length;
    const open = [start];
    const walls: number[] = [];
    region[start] = id;
    for (let c = open.pop(); c !== undefined; c = open.pop()) {
      for (const offset of besides(nx)) {
        const to = c + offset;
        const rise = top[to] - top[c];
        if (Math.abs(rise) <= step) {
          if (region[to] < 0) {
            region[to] = id;
            open.push(to);
          }
        } else if (rise > 0) {
          toWall[c] = 0;
          if (rise > RIM_MM) walls.push(rise);
        } else {
          toDrop[c] = 0;
        }
      }
    }
    walls.sort((a, b) => a - b);
    wallHeight.push(walls.at(Math.floor(walls.length * 0.1)) ?? 0);
  }
  const sameRegion = (a: number, b: number): boolean => region[a] === region[b];
  spreadDistance(toWall, grid, sameRegion);
  spreadDistance(toDrop, grid, sameRegion);
  const reach = new Float32Array(wallHeight.length);
  for (let k = 0; k < n; k++) {
    const edge = Math.min(toWall[k], toDrop[k]);
    if (region[k] >= 0 && edge < Infinity) reach[region[k]] = Math.max(reach[region[k]], edge);
  }
  return { region, toWall, toDrop, wallHeight, reach };
}

const lampAcross = Math.hypot(LIGHT[0], LIGHT[1]);
const LAMP_X = LIGHT[0] / lampAcross;
const LAMP_Y = LIGHT[1] / lampAcross;
const LAMP_RISE = (LAMP_LIFT * LIGHT[2]) / lampAcross;

/** How much of the lamp reaches a point, with softer shadows from walls further away. */
function lampAt(
  heightAt: (x: number, y: number) => number,
  [x, y, z]: readonly [number, number, number],
  cell: number,
  reachMm: number
): number {
  let lit = 1;
  for (let t = cell; t < reachMm; t += cell) {
    const over = heightAt(x + LAMP_X * t, y + LAMP_Y * t) - z - t * LAMP_RISE;
    lit = Math.min(lit, 0.5 - over / (0.9 + t * 0.16));
  }
  return Math.max(0, lit);
}

function skyAt(
  heightAt: (x: number, y: number) => number,
  [x, y, z]: readonly [number, number, number]
): number {
  const ways = 10;
  let seen = 0;
  for (let a = 0; a < ways; a++) {
    const dx = Math.cos((a * 2 * Math.PI) / ways);
    const dy = Math.sin((a * 2 * Math.PI) / ways);
    let steepest = 0;
    for (let t = 1; t < 24; t *= 1.5) {
      steepest = Math.max(steepest, (heightAt(x + dx * t, y + dy * t) - z) / t);
    }
    seen += 1 / (1 + steepest * steepest);
  }
  return seen / ways;
}

/** Averages each laid cell with its laid neighbours. */
function soften(values: Float32Array, { laid, nx }: Sheet, times: number, own = 1): void {
  for (let pass = 0; pass < times; pass++) {
    const from = values.slice();
    for (let k = nx; k < values.length - nx; k++) {
      if (!laid[k]) continue;
      let sum = from[k] * own;
      let count = own;
      for (const offset of besides(nx)) {
        if (!laid[k + offset]) continue;
        sum += from[k + offset];
        count += 1;
      }
      values[k] = sum / count;
    }
  }
}

/** The drifts on floors and other wide surfaces. */
function driftsOn(grid: HeightGrid, found: Surfaces): { sheet: Sheet; floorZ: number } {
  const { top, cell, nx } = grid;
  const { region, toWall, toDrop, wallHeight, reach } = found;
  const sheet = sheetOn(grid);
  const { laid, source, base, depth, late, near, sky, lamp } = sheet;
  let floorZ = Infinity;
  for (let k = 0; k < top.length; k++) {
    const id = region[k];
    if (id < 0 || reach[id] < RIM_MM) continue;
    const x = xOf(grid, k);
    const y = yOf(grid, k);
    const wall = wallHeight[id];
    const mound = noise(x / 26 + 3, y / 26 + 8) * 0.8 + noise(x / 11 + 5, y / 11) * 0.2;
    const bank = Math.exp(-toWall[k] / 4.5);
    const full = Math.min(8, 1.5 + 0.36 * wall) * (0.45 + 0.75 * mound + 0.24 * bank);
    laid[k] = 1;
    base[k] = top[k];
    near[k] = Math.min(toWall[k], RIM_MM * 3);
    depth[k] = Math.min(0.62 * wall + 1.5, full) * smooth(Math.min(1, toDrop[k] / 6));
    late[k] = 0.75 * (1 - mound) + 0.25 * noise(x / 7 + 40, y / 7);
    floorZ = Math.min(floorZ, top[k]);
  }
  for (let pass = 0; pass < Math.round(TUCK_MM / cell); pass++) {
    const add: [to: number, from: number][] = [];
    for (let k = nx; k < top.length - nx; k++) {
      if (laid[k] || top[k] === EMPTY) continue;
      const from = besides(nx).find((offset) => laid[k + offset] && top[k] > base[k + offset]);
      if (from !== undefined) add.push([k, k + from]);
    }
    for (const [k, from] of add) {
      laid[k] = 1;
      for (const values of [base, depth, late, source]) values[k] = values[from];
    }
  }
  const wallOver = (x: number, y: number): number => {
    const k = cellAt(grid, x, y);
    return k < 0 || (laid[k] && top[k] <= base[k] + 0.01) ? EMPTY : top[k];
  };
  for (let k = 0; k < top.length; k++) {
    if (!laid[k]) continue;
    const at = [xOf(grid, k), yOf(grid, k), base[k] + depth[k] * 0.85] as const;
    sky[k] = skyAt(wallOver, at);
    lamp[k] = lampAt(wallOver, at, cell, 30);
  }
  soften(sky, sheet, 4);
  soften(lamp, sheet, 1);
  return { sheet, floorZ: Number.isFinite(floorZ) ? floorZ : 0 };
}

/** Rounded caps on the rim and the dividers. */
function capsOn(grid: HeightGrid, floorZ: number): Sheet {
  const { top, cell } = grid;
  const { region, toDrop, reach } = surfacesOf(grid);
  const sheet = sheetOn(grid);
  for (let k = 0; k < top.length; k++) {
    const id = region[k];
    if (id < 0 || reach[id] >= RIM_MM || reach[id] < cell * 1.5 || top[k] < floorZ + 4) continue;
    const x = xOf(grid, k);
    const y = yOf(grid, k);
    const width = Math.min(1.2, reach[id] + cell);
    const inward = 1 - Math.min(1, toDrop[k] / width);
    const height = Math.min(1.05, 0.45 + width * 0.5) * (0.7 + 0.5 * noise(x / 6, y / 6 + 30));
    sheet.laid[k] = 1;
    sheet.base[k] = top[k];
    sheet.near[k] = NEAR_RIM;
    sheet.late[k] = 0.25 + 0.6 * noise(x / 9 + 20, y / 9);
    sheet.depth[k] = height * Math.sqrt(1 - inward * inward);
  }
  soften(sheet.depth, sheet, 4, 2);
  return sheet;
}

/** Low drifts on the ground round the model. */
function groundRound(model: HeightGrid): Sheet {
  const pad = GROUND_REACH_MM + 4;
  const cell = Math.max(GROUND_CELL_MM, (model.cell * GROUND_CELL_MM) / DRIFT_CELL_MM);
  const grid: Grid = {
    cell,
    nx: Math.ceil((model.nx * model.cell + 2 * pad) / cell),
    ny: Math.ceil((model.ny * model.cell + 2 * pad) / cell),
    ox: model.ox - pad,
    oy: model.oy - pad,
  };
  const over = (x: number, y: number): number => {
    const k = cellAt(model, x, y);
    return k < 0 ? EMPTY : model.top[k];
  };
  const sheet = sheetOn(grid);
  const n = sheet.laid.length;
  const outside = new Float32Array(n).fill(Infinity);
  const inside = new Float32Array(n).fill(Infinity);
  for (let k = 0; k < n; k++) {
    const covered = over(xOf(grid, k), yOf(grid, k)) !== EMPTY;
    (covered ? outside : inside)[k] = 0;
  }
  spreadDistance(outside, grid, () => true);
  spreadDistance(inside, grid, () => true);
  for (let k = 0; k < n; k++) {
    /** From where the snow starts, under the edge of the body. */
    const from = outside[k] - inside[k] + BLOWN_UNDER_MM;
    if (from <= 0 || from > GROUND_REACH_MM) continue;
    const x = xOf(grid, k);
    const y = yOf(grid, k);
    const big = noise(x / 19 + 60, y / 19 + 11);
    const mid = noise(x / 7 + 31, y / 7 + 77);
    const small = noise(x / 2.6 + 9, y / 2.6 + 44);
    const reach = 4 + 9.5 * big * big + 2 * mid;
    const thin = Math.exp(-((from / reach) ** 2));
    const bank = 2.9 * thin * (0.25 + 0.85 * mid);
    const lumps = 0.8 * (small - 0.45) * Math.min(1, thin * 2.5);
    const loose = 0.2 * mid * Math.exp(-from / 9);
    const depth =
      (Math.max(0, bank + lumps - 0.12) + loose) * smooth(Math.min(1, from / BLOWN_UNDER_MM));
    sheet.laid[k] = 1;
    sheet.depth[k] = depth;
    sheet.near[k] = NEAR_GROUND;
    sheet.late[k] = 0.85 * (1 - Math.min(1, depth / 2.5));
    sheet.sky[k] = 1 - 0.4 * Math.exp(-from / 4);
    // Open ground gets light from most of the sky, so the shadow on it is soft.
    sheet.lamp[k] = 0.5 + 0.5 * lampAt(over, [x, y, depth], cell, 40);
  }
  soften(sheet.depth, sheet, 1, 2);
  return sheet;
}

const heightsOf =
  ({ cell, nx, ny, ox, oy, depth, late, source }: Sheet, top: Float32Array, loose: number) =>
  (cells: Uint32Array): SnowHeights => ({
    grid: { cell, nx, ny, ox, oy },
    top: top.slice(),
    // Snow that is tucked into a wall is out of reach.
    depth: depth.map((d, k) => (source[k] === k ? d : 0)),
    late: late.slice(),
    melted: new Float32Array(depth.length),
    ...{ cells, loose },
  });

/** The laid cells of a sheet as triangles. */
function layerOf(
  sheet: Sheet,
  heightsFrom: ((cells: Uint32Array) => SnowHeights) | null = null
): SnowLayer {
  const { laid, source, base, depth, late, near, sky, lamp } = sheet;
  const { cell, nx } = sheet;
  const place = new Int32Array(laid.length).fill(-1);
  const kept: number[] = [];
  for (let k = 0; k < laid.length; k++) if (laid[k]) place[k] = kept.push(k) - 1;
  const position = new Float32Array(kept.length * 3);
  const slope = new Float32Array(kept.length * 4);
  const light = new Float32Array(kept.length * 2);
  const index: number[] = [];
  const across = (values: Float32Array, a: number, b: number): number =>
    laid[a] && laid[b] ? (values[b] - values[a]) / (2 * cell) : 0;
  kept.forEach((k, i) => {
    position.set([xOf(sheet, k), yOf(sheet, k), base[k]], i * 3);
    light.set([sky[k], lamp[k]], i * 2);
    const addedX = (depth[k + 1] - depth[k - 1]) / (2 * cell);
    const addedY = (depth[k + nx] - depth[k - nx]) / (2 * cell);
    slope.set([across(base, k - 1, k + 1), across(base, k - nx, k + nx), addedX, addedY], i * 4);
    const corners = [k + 1, k + nx, k + nx + 1];
    if (!corners.every((c) => laid[c] && Math.abs(base[c] - base[k]) < cell * 3)) return;
    const [right, up, both] = corners.map((c) => place[c]);
    index.push(i, right, up, right, both, up);
  });
  const pick = (values: Float32Array): Float32Array => Float32Array.from(kept, (k) => values[k]);
  return {
    ...{ position, slope, light },
    index: Uint32Array.from(index),
    heights: heightsFrom?.(Uint32Array.from(kept, (k) => source[k])) ?? null,
    depth: pick(depth),
    late: pick(late),
    near: pick(near),
  };
}

/**
 * Where snow settles on a model and on the ground round it. `positions` are its
 * triangles where they are drawn, nine numbers each, with the ground at height 0.
 */
export function buildSnowField(positions: Float32Array): SnowField | null {
  const wide = heightGrid(positions, DRIFT_CELL_MM);
  const narrow = heightGrid(positions, CAP_CELL_MM);
  if (!wide || !narrow) return null;
  const { sheet, floorZ } = driftsOn(wide, surfacesOf(wide));
  const caps = capsOn(narrow, floorZ);
  const layers = [
    layerOf(sheet, heightsOf(sheet, wide.top, 1)),
    layerOf(caps, heightsOf(caps, narrow.top, RIM_LOOSE)),
    layerOf(groundRound(wide)),
  ];
  return {
    layers: layers.filter(({ index }) => index.length > 0),
    half: wide.half,
    center: wide.center,
    floorZ,
  };
}
