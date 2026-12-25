import { MathUtils, Ray, Vector3 } from 'three';
import type { Grid } from './heightGrid';
import { cellAt, DRIFT_CELL_MM, EMPTY, xOf, yOf } from './heightGrid';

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
  /** How much of it is missing in a hole. Below 0 on a mound. */
  readonly lack: Float32Array;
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

/** Snow that a hand can take. */
export interface Scoop {
  /** On top of the snow. */
  readonly at: Vector3;
  /** How far along the ray that is. */
  readonly distance: number;
  /** How much coarser the snow is than on a small model. */
  readonly scale: number;
}

/** Less snow than this still shows what it lies on. */
const HIDES_MM = 0.4;
/** It takes this much to make a ball. */
const SCOOP_MM = 0.8;
/** The most that a snowball adds where it lands, as a part of the depth there. */
export const HIGHEST_MOUND = 0.35;
const MOST_STEPS = 4000;
const DOWN = new Vector3(0, 0, -1);

/** How much of the snow has come where it comes this late. The shader has the same sum. */
const arrived = (fill: number, late: number): number =>
  MathUtils.smoothstep(fill, late * 0.4, late * 0.4 + 0.6);

interface Met {
  readonly snow: SnowHeights;
  readonly k: number;
  readonly distance: number;
  readonly highest: number;
}

interface Sheet {
  readonly snow: SnowHeights;
  /** Between these heights a ray can meet the snow. */
  readonly highest: number;
  readonly lowest: number;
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
  private sheets: readonly Sheet[] = [];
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
      let highest = 0;
      let lowest = Infinity;
      snow.depth.forEach((depth, k) => {
        if (depth === 0) return;
        highest = Math.max(highest, snow.top[k] + depth * (1 + HIGHEST_MOUND));
        lowest = Math.min(lowest, snow.top[k]);
      });
      return { snow, highest, lowest };
    });
  }

  /** Null where the ray meets the model first, or no snow at all. */
  through(ray: Ray): Reached | null {
    const met = this.nearest(ray);
    if (!met) return null;
    const { snow, k, distance, highest } = met;
    // The middle of the cell is on what holds the snow, however thin that is.
    const over = new Vector3(xOf(snow.grid, k), yOf(snow.grid, k), highest + 1);
    return { ray: new Ray(over, DOWN.clone()), distance };
  }

  /** The snow on a floor that the ray meets, where there is enough for a ball. */
  scoop(ray: Ray): Scoop | null {
    const met = this.nearest(ray);
    if (!met || met.snow.loose < 1) return null;
    const { snow, k, distance } = met;
    const deep = this.deepAt(snow, k);
    if (deep < SCOOP_MM) return null;
    const at = new Vector3(xOf(snow.grid, k), yOf(snow.grid, k), snow.top[k] + deep);
    return { at, distance, scale: snow.grid.cell / DRIFT_CELL_MM };
  }

  get finestCell(): number {
    return Math.min(...this.sheets.map(({ snow }) => snow.grid.cell));
  }

  /** The top of the snow, of the model or of the ground there. */
  surfaceAt(x: number, y: number): number {
    let highest = 0;
    for (const { snow } of this.sheets) {
      const k = cellAt(snow.grid, x, y);
      if (k >= 0) highest = Math.max(highest, snow.top[k] + this.deepAt(snow, k));
    }
    return highest;
  }

  private deepAt({ depth, late, melted, lack, loose }: SnowHeights, k: number): number {
    const lying = 1 - loose * (1 - this.lying);
    return depth[k] * arrived(this.fill, late[k]) * lying * (1 - melted[k]) * (1 - lack[k]);
  }

  private nearest(ray: Ray): Met | null {
    if (this.hidden || ray.direction.z >= 0) return null;
    let nearest: Met | null = null;
    for (const sheet of this.sheets) {
      const reached = this.meet(ray, sheet);
      if (reached && reached.distance < (nearest?.distance ?? Infinity)) nearest = reached;
    }
    return nearest;
  }

  private meet({ origin, direction }: Ray, { snow, highest, lowest }: Sheet): Met | null {
    const { grid, top } = snow;
    // Large cells must not let a steep ray step over a thin layer.
    const step = Math.min(grid.cell / 2, HIDES_MM / -direction.z);
    const at = new Vector3();
    let distance = Math.max(0, (highest - origin.z) / direction.z);
    for (let i = 0; i < MOST_STEPS; i++, distance += step) {
      at.copy(direction).multiplyScalar(distance).add(origin);
      if (at.z < lowest) return null;
      const k = cellAt(grid, at.x, at.y);
      if (k < 0 || top[k] === EMPTY) continue;
      const deep = this.deepAt(snow, k);
      if (deep > HIDES_MM && at.z <= top[k] + deep) return { snow, k, distance, highest };
      if (at.z <= top[k]) return null;
    }
    return null;
  }
}
