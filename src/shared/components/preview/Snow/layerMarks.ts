import type { BufferGeometry } from 'three';
import { BufferAttribute, DynamicDrawUsage } from 'three';
import { drawHeights } from './heightGrid';
import type { SnowCover, SnowHeights } from './snowCover';

const SAME_SURFACE_MM = 0.25;
const TINT_SECONDS = 0.12;
const MELT_SECONDS = 0.45;
const RETURN_SECONDS = 2.5;

export const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Tints and melts one sheet of snow where parts are marked. */
export class LayerMarks {
  private readonly shown: BufferAttribute;
  private readonly wanted: Uint8Array;
  private readonly heights: SnowHeights;
  private readonly position: Float32Array;
  private version = 0;
  private isMoving = false;

  constructor(geometry: BufferGeometry, heights: SnowHeights, position: Float32Array) {
    const count = heights.cells.length;
    this.heights = heights;
    this.position = position;
    this.shown = new BufferAttribute(new Float32Array(count * 2), 2).setUsage(DynamicDrawUsage);
    this.wanted = new Uint8Array(count * 2);
    geometry.setAttribute('aMark', this.shown);
  }

  /** False once the snow is as the marks want it. */
  advance(cover: SnowCover, seconds: number): boolean {
    if (cover.version !== this.version) {
      this.version = cover.version;
      this.read(cover);
      this.isMoving = true;
    }
    if (!this.isMoving) return false;
    this.isMoving = false;
    const values = this.shown.array;
    const { cells, melted } = this.heights;
    for (let i = 0; i < values.length; i++) {
      const target = this.wanted[i];
      if (values[i] === target) continue;
      this.isMoving = true;
      const isMelt = i % 2 === 1;
      const meltSeconds = target === 1 ? MELT_SECONDS : RETURN_SECONDS;
      const takes = isMelt ? meltSeconds : TINT_SECONDS;
      values[i] = approach(values[i], target, seconds / takes);
      if (isMelt) melted[cells[(i - 1) / 2]] = values[i];
    }
    if (this.isMoving) this.shown.needsUpdate = true;
    return this.isMoving;
  }

  private read(cover: SnowCover): void {
    const { grid, cells } = this.heights;
    this.wanted.fill(0);
    for (const { surface, liftMm, melts } of cover.marks) {
      const height = drawHeights(surface, grid);
      const slot = melts ? 1 : 0;
      cells.forEach((cell, i) => {
        const above = height[cell] + liftMm - this.position[i * 3 + 2];
        if (Math.abs(above) < SAME_SURFACE_MM) this.wanted[i * 2 + slot] = 1;
      });
    }
  }
}
