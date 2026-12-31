import { describe, expect, it } from 'vitest';
import { planeSection } from './planeSection';

/** A pyramid with a square base from -2 to 2 at z = 0 and its tip at z = 4. */
const PYRAMID = {
  positions: Float32Array.from([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0, 0, 0, 4]),
  indices: Uint32Array.from([0, 2, 1, 0, 3, 2, 0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]),
};
const straight = (x: number, y: number, z: number) => [x, y, z] as const;

/** An even number of edges meets at each corner of closed outlines. */
function openCorners(edges: readonly number[]): number {
  const seen = new Map<string, number>();
  for (let i = 0; i < edges.length; i += 2) {
    const key = `${edges[i]},${edges[i + 1]}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen.values()].filter((n) => n % 2 === 1).length;
}

describe('planeSection', () => {
  it('gives a closed outline at each depth', () => {
    const [low, high] = planeSection(PYRAMID, straight, [1, 3]);
    expect(low).toHaveLength(4 * 4);
    expect(low.every((n) => Math.abs(n) === 1.5)).toBe(true);
    expect(high.every((n) => Math.abs(n) === 0.5)).toBe(true);
    expect(openCorners(low)).toBe(0);
  });

  it('gives nothing beside the mesh', () => {
    expect(planeSection(PYRAMID, straight, [-0.1, 4, 5])).toEqual([[], [], []]);
  });

  it('stays closed where the plane goes through corners of the mesh', () => {
    const [foot] = planeSection(PYRAMID, straight, [0]);
    expect(foot.length).toBeGreaterThan(0);
    expect(openCorners(foot)).toBe(0);
  });

  it('measures in the frame that it gets', () => {
    const [side] = planeSection(PYRAMID, (x, y, z) => [y, z, x], [0]);
    const heights = side.filter((_, i) => i % 2 === 1);
    expect([Math.min(...heights), Math.max(...heights)]).toEqual([0, 4]);
    expect(openCorners(side)).toBe(0);
  });
});
