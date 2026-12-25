import type { BufferGeometry } from 'three';
import { BufferAttribute, DynamicDrawUsage, MathUtils } from 'three';
import { approach } from './layerMarks';
import { besides, cellAt } from './heightGrid';
import type { SnowHeights } from './snowCover';

/** New snow fills a hole that goes down to the floor in this time. */
const FILL_SECONDS = 20;
/** The most that lands on top of the snow, as a part of its depth. */
const HIGHEST_MOUND = 0.35;
const SAME_SURFACE_MM = 1.2;

/** Holes and mounds in one sheet of snow. New snow evens them out again. */
export class Dents {
  private readonly heights: SnowHeights;
  /** What is missing at each point, then its slope. */
  private readonly shown: BufferAttribute;
  private isChanged = false;
  private isUneven = false;

  constructor(geometry: BufferGeometry, heights: SnowHeights) {
    this.heights = heights;
    const values = new Float32Array(heights.cells.length * 3);
    this.shown = new BufferAttribute(values, 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aDent', this.shown);
  }

  /** Takes snow away, or adds some where `amount` is below 0. A wall round the place stops it. */
  make(x: number, y: number, reachMm: number, amount: number): void {
    const { grid, depth, top, lack } = this.heights;
    const start = cellAt(grid, x, y);
    if (start < 0 || depth[start] === 0) return;
    const reach = reachMm / grid.cell;
    const [i0, j0] = [start % grid.nx, Math.floor(start / grid.nx)];
    const open = [start];
    const seen = new Set(open);
    for (let k = open.pop(); k !== undefined; k = open.pop()) {
      const from = Math.hypot((k % grid.nx) - i0, Math.floor(k / grid.nx) - j0) / reach;
      const change = (1 - MathUtils.smoothstep(from, 0, 1)) * amount;
      lack[k] = amount > 0 ? Math.max(lack[k], change) : Math.max(-HIGHEST_MOUND, lack[k] + change);
      for (const offset of besides(grid.nx)) {
        const to = k + offset;
        const away = Math.hypot((to % grid.nx) - i0, Math.floor(to / grid.nx) - j0);
        if (away >= reach || seen.has(to) || !(depth[to] > 0)) continue;
        if (Math.abs(top[to] - top[start]) > SAME_SURFACE_MM) continue;
        seen.add(to);
        open.push(to);
      }
    }
    this.isChanged = true;
  }

  /** False once the snow is even again. */
  advance(seconds: number): boolean {
    if (!this.isChanged && !this.isUneven) return false;
    this.isChanged = false;
    const { lack } = this.heights;
    this.isUneven = false;
    for (let k = 0; k < lack.length; k++) {
      if (lack[k] === 0) continue;
      lack[k] = approach(lack[k], 0, seconds / FILL_SECONDS);
      this.isUneven = true;
    }
    this.draw();
    return this.isUneven;
  }

  private draw(): void {
    const { grid, cells, depth, lack } = this.heights;
    const { cell, nx } = grid;
    const { array } = this.shown;
    let first = Infinity;
    let last = -1;
    cells.forEach((k, i) => {
      const at = (other: number): number => (depth[other] > 0 ? lack[other] : lack[k]);
      const [x0, x1, y0, y1] = [at(k - 1), at(k + 1), at(k - nx), at(k + nx)];
      const next = [lack[k], (x1 - x0) / (2 * cell), (y1 - y0) / (2 * cell)];
      if (next.every((value, j) => value === 0 && array[i * 3 + j] === 0)) return;
      array.set(next, i * 3);
      first = Math.min(first, i);
      last = i;
    });
    if (last < 0) return;
    this.shown.clearUpdateRanges();
    this.shown.addUpdateRange(first * 3, (last - first + 1) * 3);
    this.shown.needsUpdate = true;
  }
}
