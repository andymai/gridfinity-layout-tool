import type { BufferGeometry } from 'three';
import { BufferAttribute, DynamicDrawUsage } from 'three';
import type { SnowCover, SnowHeights } from './snowCover';
import { cellsUnder } from './snowCover';

const TINT_SECONDS = 0.12;
const MELT_SECONDS = 0.45;
const RETURN_SECONDS = 2.5;

const near = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Tints and melts one sheet of snow where parts are marked. */
export class LayerMarks {
  private readonly shown: BufferAttribute;
  private readonly wanted: Uint8Array;
  private readonly heights: SnowHeights;
  /** What the snow lies on, in each cell. */
  private readonly base = new Map<number, number>();
  private version = 0;
  private moves = false;

  constructor(geometry: BufferGeometry, heights: SnowHeights, position: Float32Array) {
    const count = heights.cells.length;
    this.heights = heights;
    heights.cells.forEach((cell, i) => this.base.set(cell, position[i * 3 + 2]));
    this.shown = new BufferAttribute(new Float32Array(count * 2), 2).setUsage(DynamicDrawUsage);
    this.wanted = new Uint8Array(count * 2);
    geometry.setAttribute('aMark', this.shown);
  }

  /** False once the snow is as the marks want it. */
  advance(cover: SnowCover, seconds: number): boolean {
    if (cover.version !== this.version) {
      this.version = cover.version;
      this.read(cover);
      this.moves = true;
    }
    if (!this.moves) return false;
    this.moves = false;
    const values = this.shown.array;
    const { cells, melted } = this.heights;
    for (let i = 0; i < values.length; i++) {
      const [from, to] = [values[i], this.wanted[i]];
      if (from === to) continue;
      const takes = i % 2 === 0 ? TINT_SECONDS : to === 1 ? MELT_SECONDS : RETURN_SECONDS;
      values[i] = near(from, to, seconds / takes);
      if (i % 2 === 1) melted[cells[(i - 1) / 2]] = values[i];
      this.moves = true;
    }
    if (this.moves) this.shown.needsUpdate = true;
    return this.moves;
  }

  private read(cover: SnowCover): void {
    const { grid, cells } = this.heights;
    this.wanted.fill(0);
    for (const mark of cover.marks) {
      const isUnder = cellsUnder(mark, grid, (cell) => this.base.get(cell) ?? Infinity);
      const slot = mark.melts ? 1 : 0;
      cells.forEach((cell, i) => {
        if (isUnder(cell)) this.wanted[i * 2 + slot] = 1;
      });
    }
  }
}
