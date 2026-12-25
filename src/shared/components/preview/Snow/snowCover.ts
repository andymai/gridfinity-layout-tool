import { Ray, Vector3 } from 'three';
import type { Grid } from './heightGrid';
import { cellAt, drawHeights, EMPTY } from './heightGrid';

/** The snow on the floors as heights, so that a ray can meet it. */
export interface FloorSnow {
  readonly grid: Grid;
  /** The highest surface of the model in each cell. */
  readonly top: Float32Array;
  /** Of all the snow that comes, 0 where none does. */
  readonly depth: Float32Array;
  readonly late: Float32Array;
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
  private snow: FloorSnow | null = null;
  private highest = 0;
  private readonly marked = new Map<object, SnowMark>();
  private melted: { readonly version: number; readonly at: (cell: number) => boolean } | null =
    null;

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

  lay(snow: FloorSnow | null): void {
    this.snow = snow;
    this.melted = null;
    this.highest = 0;
    snow?.top.forEach((top, k) => {
      this.highest = Math.max(this.highest, top + snow.depth[k]);
    });
  }

  /** Null where the ray meets the model first, or no snow at all. */
  through({ origin, direction }: Ray): Reached | null {
    const { snow, highest } = this;
    if (!snow || this.hidden || direction.z >= 0) return null;
    const { grid, top, depth, late } = snow;
    const isMelted = this.meltedCells(snow);
    const step = grid.cell / 2;
    const at = new Vector3();
    let distance = Math.max(0, (highest - origin.z) / direction.z);
    for (let i = 0; i < MOST_STEPS; i++, distance += step) {
      at.copy(direction).multiplyScalar(distance).add(origin);
      if (at.z < 0) return null;
      const k = cellAt(grid, at.x, at.y);
      if (k < 0 || top[k] === EMPTY) continue;
      const deep = isMelted(k) ? 0 : depth[k] * arrived(this.fill, late[k]) * this.lying;
      if (deep > HIDES_MM && at.z <= top[k] + deep) {
        return { ray: new Ray(at.setZ(highest + 1), DOWN.clone()), distance };
      }
      if (at.z <= top[k]) return null;
    }
    return null;
  }

  private meltedCells({ grid, top }: FloorSnow): (cell: number) => boolean {
    if (this.melted?.version !== this.version) {
      const masks = this.marks
        .filter(({ melts }) => melts)
        .map((mark) => cellsUnder(mark, grid, (cell) => top[cell]));
      this.melted = { version: this.version, at: (cell) => masks.some((mask) => mask(cell)) };
    }
    return this.melted.at;
  }
}
