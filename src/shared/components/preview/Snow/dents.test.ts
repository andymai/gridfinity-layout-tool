import { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { Dents } from './dents';

/** Two floors of 9 cells side by side, with a wall between them at x 10. */
const NX = 21;
const cells = (value: (x: number) => number): Float32Array =>
  Float32Array.from({ length: NX * NX }, (_, k) => value(k % NX));
const isFloor = (x: number): boolean => x > 0 && x < NX - 1 && x !== 10;

function dentsOn() {
  const heights = {
    grid: { cell: 1, nx: NX, ny: NX, ox: 0, oy: 0 },
    top: cells((x) => (isFloor(x) ? 6 : 20)),
    depth: cells((x) => (isFloor(x) ? 4 : 0)),
    late: cells(() => 0),
    melted: cells(() => 0),
    lack: cells(() => 0),
    cells: Uint32Array.from({ length: NX * NX }, (_, k) => k),
    loose: 1,
  };
  const geometry = new BufferGeometry();
  const dents = new Dents(geometry, heights);
  const at = (x: number, y: number): number => heights.lack[y * NX + x];
  const drawn = (x: number, y: number): number[] =>
    Array.from(geometry.getAttribute('aDent').array).slice((y * NX + x) * 3, (y * NX + x) * 3 + 3);
  return { dents, at, drawn };
}

describe('Dents', () => {
  it('leaves a round hole that the wall beside it stops', () => {
    const { dents, at, drawn } = dentsOn();
    dents.make(8, 10, 6, 0.95);
    dents.advance(0);
    expect(at(8, 10)).toBeCloseTo(0.95);
    expect(at(5, 10)).toBeGreaterThan(0.1);
    expect(at(5, 10)).toBeLessThan(0.8);
    expect(at(2, 10)).toBe(0);
    expect(at(12, 10)).toBe(0);
    const [lack, slopeX, slopeY] = drawn(5, 10);
    expect(lack).toBeCloseTo(at(5, 10));
    expect(slopeX).toBeGreaterThan(0);
    expect(slopeY).toBeCloseTo(0);
  });

  it('piles up only so high', () => {
    const { dents, at } = dentsOn();
    for (let i = 0; i < 5; i++) dents.make(5, 10, 4, -0.3);
    expect(at(5, 10)).toBeCloseTo(-0.35);
  });

  it('does nothing beside the snow', () => {
    const { dents } = dentsOn();
    dents.make(10, 10, 6, 0.95);
    dents.make(-50, 10, 6, 0.95);
    expect(dents.advance(1)).toBe(false);
  });

  it('evens out, and then has nothing left to draw', () => {
    const { dents, at, drawn } = dentsOn();
    dents.make(5, 10, 4, 0.95);
    expect(dents.advance(5)).toBe(true);
    expect(at(5, 10)).toBeCloseTo(0.7);
    dents.advance(20);
    expect(dents.advance(1)).toBe(false);
    for (let x = 0; x < NX; x++) expect(drawn(x, 10)).toEqual([0, 0, 0]);
  });
});
