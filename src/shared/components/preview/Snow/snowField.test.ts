import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { SnowField, SnowLayer } from './snowField';
import { buildSnowField, NEAR_GROUND, NEAR_RIM } from './snowField';

type Box = readonly [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];

function boxes(...all: readonly Box[]): Float32Array {
  return Float32Array.from(
    all.flatMap(([x0, x1, y0, y1, z0, z1]) => {
      const box = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed();
      box.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      return Array.from(box.attributes.position.array);
    })
  );
}

/** An open bin, 40 mm wide, with its floor at 6 mm on a foot that is 3 mm narrower all round. */
const BIN = boxes(
  [-17, 17, -17, 17, 0, 5],
  [-20, 20, -20, 20, 5, 6],
  [-20, -18.5, -20, 20, 6, 21],
  [18.5, 20, -20, 20, 6, 21],
  [-20, 20, -20, -18.5, 6, 21],
  [-20, 20, 18.5, 20, 6, 21]
);

function built(positions: Float32Array): SnowField {
  const field = buildSnowField(positions);
  if (!field) throw new Error('no field');
  return field;
}

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly depth: number;
}

const pointsOf = ({ position, depth }: SnowLayer): readonly Point[] =>
  Array.from(depth, (d, i) => ({
    x: position[i * 3],
    y: position[i * 3 + 1],
    z: position[i * 3 + 2],
    depth: d,
  }));

const layerNear = ({ layers }: SnowField, mark: number): readonly Point[] =>
  layers.filter(({ near }) => near[0] === mark).flatMap(pointsOf);

describe('buildSnowField', () => {
  const field = built(BIN);
  const ground = layerNear(field, NEAR_GROUND).filter(({ depth }) => depth > 0.01);
  const rim = layerNear(field, NEAR_RIM);
  const floor = field.layers
    .filter(({ near }) => near[0] !== NEAR_GROUND && near[0] !== NEAR_RIM)
    .flatMap(pointsOf);

  it('lays drifts on the floor that stay below the rim', () => {
    expect(field.floorZ).toBeCloseTo(6);
    expect(floor.length).toBeGreaterThan(1000);
    expect(Math.max(...floor.map(({ depth }) => depth))).toBeGreaterThan(1);
    for (const { z, depth } of floor) {
      expect(z).toBeCloseTo(6);
      expect(z + depth).toBeLessThan(21);
    }
  });

  it('caps the rim', () => {
    expect(rim.length).toBeGreaterThan(100);
    for (const { z, depth } of rim) {
      expect(z).toBeCloseTo(21);
      expect(depth).toBeLessThan(1.5);
    }
  });

  it('banks snow up to the feet, and none under them', () => {
    const across = ground.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)));
    expect(Math.min(...across)).toBeGreaterThan(16.5);
    expect(Math.min(...across)).toBeLessThan(19);
    expect(Math.max(...across)).toBeGreaterThan(24);
  });

  it('writes only finite numbers, and triangles of points that exist', () => {
    for (const { index, near, heights: _heights, ...rest } of field.layers) {
      expect(Math.max(...Array.from(index.slice(0, 5000)))).toBeLessThan(near.length);
      for (const values of [near, ...Object.values(rest)]) {
        expect(values.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('has the snow on the floor and on the rim as heights, and not the ground', () => {
    const tops = field.layers.map(({ heights }) => {
      if (!heights) return null;
      const { top, depth } = heights;
      return Math.min(...top.filter((_, k) => depth[k] > 0));
    });
    expect(tops[0]).toBeCloseTo(6);
    expect(tops[1]).toBeCloseTo(21);
    expect(tops[2]).toBeNull();
  });

  it('keeps ground bare below a part that hangs over it', () => {
    const wing: Box = [20, 34, -20, 20, 15, 17];
    const withWing = built(Float32Array.from([...BIN, ...boxes(wing)]));
    const below = layerNear(withWing, NEAR_GROUND).filter(
      ({ x, y, depth }) => depth > 0.01 && x > 21 && x < 30 && Math.abs(y) < 16
    );
    expect(below).toEqual([]);
  });

  it('puts the snow where the model stands', () => {
    const moved = BIN.map((value, i) => (i % 3 === 0 ? value + 100 : value));
    expect(built(moved).center[0]).toBeCloseTo(100);
  });

  it('has no field for an empty model', () => {
    expect(buildSnowField(new Float32Array(0))).toBeNull();
  });
});
