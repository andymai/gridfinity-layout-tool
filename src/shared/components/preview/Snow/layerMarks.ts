import type { BufferGeometry } from 'three';
import { BufferAttribute, DynamicDrawUsage } from 'three';
import type { SnowCover } from './snowCover';
import { cellsUnder } from './snowCover';
import type { SnowLayer } from './snowField';

const TINT_SECONDS = 0.12;
const MELT_SECONDS = 0.45;
const RETURN_SECONDS = 2.5;

const near = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Tints and melts one sheet of snow where parts are marked. */
export class LayerMarks {
  private readonly shown: BufferAttribute;
  private readonly wanted: Uint8Array;
  private readonly layer: SnowLayer;
  private version = 0;
  private moves = false;

  constructor(geometry: BufferGeometry, layer: SnowLayer) {
    const count = layer.depth.length;
    this.layer = layer;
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
    for (let i = 0; i < values.length; i++) {
      const [from, to] = [values[i], this.wanted[i]];
      if (from === to) continue;
      const takes = i % 2 === 0 ? TINT_SECONDS : to === 1 ? MELT_SECONDS : RETURN_SECONDS;
      values[i] = near(from, to, seconds / takes);
      this.moves = true;
    }
    if (this.moves) this.shown.needsUpdate = true;
    return this.moves;
  }

  private read(cover: SnowCover): void {
    const { grid, cells, position } = this.layer;
    this.wanted.fill(0);
    if (!cells) return;
    const base = new Map<number, number>();
    cells.forEach((cell, i) => base.set(cell, position[i * 3 + 2]));
    for (const mark of cover.marks) {
      const isUnder = cellsUnder(mark, grid, (cell) => base.get(cell) ?? Infinity);
      const slot = mark.melts ? 1 : 0;
      cells.forEach((cell, i) => {
        if (isUnder(cell)) this.wanted[i * 2 + slot] = 1;
      });
    }
  }
}
