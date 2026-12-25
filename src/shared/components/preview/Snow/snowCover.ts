import { Ray, Vector3 } from 'three';
import type { Grid } from './heightGrid';
import { cellAt, drawHeights, EMPTY, xOf, yOf } from './heightGrid';

/** A sheet of snow as heights, so that a ray can meet it. */
export interface SnowHeights {
  readonly grid: Grid;
  /** The highest surface of the model in each cell. */
  readonly top: Float32Array;
  /** Of all the snow that comes, 0 where none does. */
  readonly depth: Float32Array;
  readonly late: Float32Array;
  /** From 0 to 1, how much of it a part has melted. */
  readonly melted: Float32Array;
  /** The cell that the snow of each drawn point belongs to. */
  readonly cells: Uint32Array;
  /** From 0 to 1, how much a shake takes along. */
  readonly loose: number;
}

/** What a part under the snow does to it: tint it, or melt it. */
export interface SnowMark {
  /** Three corners a triangle, nine numbers each. */
  readonly surface: Float32Array;
  readonly liftMm: number;
  readonly color: string;
  readonly melts: boolean;
}

export interface Reached {
  /** Straight down onto the model where the first ray met snow. */
  readonly ray: Ray;
  /** How far along the first ray that is. */
  readonly distance: number;
}

const SAME_SURFACE_MM = 0.25;
/** Less snow than this still shows what it lies on. */
const HIDES_MM = 0.4;
const MOST_STEPS = 4000;
const DOWN = new Vector3(0, 0, -1);

/** The cells of a grid where a marked part is what the snow lies on. */
export function cellsUnder(
  { surface, liftMm }: SnowMark,
  grid: Grid,
  base: (cell: number) => number
): (cell: number) => boolean {
  const height = drawHeights(surface, grid);
  return (cell) =>
    height[cell] !== EMPTY && Math.abs(height[cell] + liftMm - base(cell)) < SAME_SURFACE_MM;
}

/** How much of the snow has come where it comes this late. The shader has the same sum. */
export function arrived(fill: number, late: number): number {
  const t = Math.min(1, Math.max(0, (fill - late * 0.4) / 0.6));
  return t * t * (3 - 2 * t);
}

/**
 * What the snow of a preview and its parts know about each other: the parts mark
 * their snow, and a pointer finds the part that is under it.
 */
export class SnowCover {
  /** From 0 to 1, how much of the snow lies there. */
  fill = 0;
  /** From 0 to 1, how much of that a shake leaves on the floors. */
  lying = 1;
  /** The snow is out of sight, so nothing lies in the way of a pointer. */
  hidden = true;
  /** Goes up with each change of the marks. */
  version = 0;
  private sheets: readonly {
    readonly snow: SnowHeights;
    readonly from: number;
    readonly to: number;
  }[] = [];
  private readonly marked = new Map<object, SnowMark>();

  get marks(): readonly SnowMark[] {
    return [...this.marked.values()];
  }

  /** Marks what `owner` stands for, and returns a function that takes the mark away. */
  mark(owner: object, mark: SnowMark): () => void {
    this.marked.set(owner, mark);
    this.version += 1;
    return () => {
      if (this.marked.delete(owner)) this.version += 1;
    };
  }

  lay(sheets: readonly SnowHeights[]): void {
    this.sheets = sheets.map((snow) => {
      let from = 0;
      let to = Infinity;
      snow.depth.forEach((depth, k) => {
        if (depth === 0) return;
        from = Math.max(from, snow.top[k] + depth);
        to = Math.min(to, snow.top[k]);
      });
      return { snow, from, to };
    });
  }

  /** Null where the ray meets the model first, or no snow at all. */
  through(ray: Ray): Reached | null {
    if (this.hidden || ray.direction.z >= 0) return null;
    let nearest: Reached | null = null;
    for (const sheet of this.sheets) {
      const reached = this.meet(ray, sheet);
      if (reached && reached.distance < (nearest?.distance ?? Infinity)) nearest = reached;
    }
    return nearest;
  }

  private meet(
    { origin, direction }: Ray,
    { snow, from, to }: { readonly snow: SnowHeights; readonly from: number; readonly to: number }
  ): Reached | null {
    const { grid, top, depth, late, melted, loose } = snow;
    const lying = 1 - loose * (1 - this.lying);
    const step = grid.cell / 2;
    const at = new Vector3();
    let distance = Math.max(0, (from - origin.z) / direction.z);
    for (let i = 0; i < MOST_STEPS; i++, distance += step) {
      at.copy(direction).multiplyScalar(distance).add(origin);
      if (at.z < to) return null;
      const k = cellAt(grid, at.x, at.y);
      if (k < 0 || top[k] === EMPTY) continue;
      const deep = depth[k] * arrived(this.fill, late[k]) * lying * (1 - melted[k]);
      if (deep > HIDES_MM && at.z <= top[k] + deep) {
        // The middle of the cell is on what holds the snow, however thin that is.
        at.set(xOf(grid, k), yOf(grid, k), from + 1);
        return { ray: new Ray(at, DOWN.clone()), distance };
      }
      if (at.z <= top[k]) return null;
    }
    return null;
  }
}
