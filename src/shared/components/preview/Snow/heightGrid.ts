/** A square grid over the model, seen from above. */
export interface Grid {
  readonly cell: number;
  readonly nx: number;
  readonly ny: number;
  readonly ox: number;
  readonly oy: number;
}

export interface HeightGrid extends Grid {
  /** The highest surface in each cell, or `EMPTY`. */
  readonly top: Float32Array;
  /** Half the size of the model, and its middle. */
  readonly half: readonly [x: number, y: number];
  readonly center: readonly [x: number, y: number];
}

export const EMPTY = -1e6;

/** The finest grid for the snow on floors. */
export const DRIFT_CELL_MM = 0.5;

const FLAT_AREA = 1e-6;
/** A triangle edge that two triangles share must not leave a gap between them. */
const EDGE_SLACK = 1e-5;
/** Past this size the cells grow with the model, so a large bin costs no more than a small one. */
const FINEST_UP_TO_MM = 125;

export const cellAt = ({ cell, nx, ny, ox, oy }: Grid, x: number, y: number): number => {
  const i = Math.round((x - ox) / cell);
  const j = Math.round((y - oy) / cell);
  return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i;
};

/** The steps from a cell to the four beside it. */
export const besides = (nx: number): readonly number[] => [1, -1, nx, -nx];

export const xOf = ({ cell, nx, ox }: Grid, k: number): number => ox + (k % nx) * cell;
export const yOf = ({ cell, nx, oy }: Grid, k: number): number => oy + Math.floor(k / nx) * cell;

/** Draws triangles from above into a grid, and keeps the highest point of each cell. */
export function drawHeights(positions: Float32Array, grid: Grid): Float32Array {
  const { cell, nx, ny, ox, oy } = grid;
  const top = new Float32Array(nx * ny).fill(EMPTY);
  for (let t = 0; t < positions.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(t, t + 9);
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < FLAT_AREA) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - ox) / cell));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - ox) / cell));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - oy) / cell));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - oy) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const px = ox + i * cell - ax;
        const py = oy + j * cell - ay;
        const u = (px * (cy - ay) - (cx - ax) * py) / area;
        const v = ((bx - ax) * py - px * (by - ay)) / area;
        if (u < -EDGE_SLACK || v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) continue;
        const z = az + u * (bz - az) + v * (cz - az);
        const k = j * nx + i;
        if (z > top[k]) top[k] = z;
      }
    }
  }
  return top;
}

/** The model from above. Null for a model with nothing in it. */
export function heightGrid(positions: Float32Array, finest: number): HeightGrid | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    x0 = Math.min(x0, positions[i]);
    x1 = Math.max(x1, positions[i]);
    y0 = Math.min(y0, positions[i + 1]);
    y1 = Math.max(y1, positions[i + 1]);
  }
  const span = Math.max(x1 - x0, y1 - y0);
  if (!Number.isFinite(span) || span <= 0) return null;
  const cell = finest * Math.max(1, span / FINEST_UP_TO_MM);
  const grid: Grid = {
    cell,
    nx: Math.ceil((x1 - x0) / cell) + 3,
    ny: Math.ceil((y1 - y0) / cell) + 3,
    ox: x0 - cell,
    oy: y0 - cell,
  };
  return {
    ...grid,
    top: drawHeights(positions, grid),
    half: [(x1 - x0) / 2, (y1 - y0) / 2],
    center: [(x0 + x1) / 2, (y0 + y1) / 2],
  };
}

/** Grows each value to its neighbours by distance, where `joins` lets it. */
export function spreadDistance(
  distance: Float32Array,
  { cell, nx }: Grid,
  joins: (a: number, b: number) => boolean
): void {
  const n = distance.length;
  const steps = [
    [1, cell],
    [nx, cell],
    [nx + 1, cell * Math.SQRT2],
    [nx - 1, cell * Math.SQRT2],
  ];
  for (const way of [1, -1]) {
    for (let k = way > 0 ? 0 : n - 1; k >= 0 && k < n; k += way) {
      for (const [offset, length] of steps) {
        const from = k - offset * way;
        if (from < 0 || from >= n || !joins(from, k)) continue;
        if (distance[from] + length < distance[k]) distance[k] = distance[from] + length;
      }
    }
  }
}

export const smooth = (t: number): number => t * t * (3 - 2 * t);

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth noise from 0 to 1. */
export function noise(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const s = smooth(x - i);
  const t = smooth(y - j);
  const near = hash(i, j) * (1 - s) + hash(i + 1, j) * s;
  const far = hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s;
  return near * (1 - t) + far * t;
}
