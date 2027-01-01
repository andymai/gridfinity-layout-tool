import { describe, expect, it } from 'vitest';
import { binFaces, LABEL_PLACE, plateFaces, rimLine, SEAT, socketFaces } from './binDrawing';
import type { Face } from './binDrawing';

const MIDDLE = { column: 0, row: 0 } as const;
/** Three steps, each with a right face, a corner and a left face. */
const FOOT_FACES = 9;
type Point = readonly [x: number, y: number];

const pointsOf = (d: string): Point[] =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const topOf = (faces: readonly Face[]): number =>
  Math.min(...faces.flatMap(({ d }) => pointsOf(d).map(([, y]) => y)));

describe('the drawing of a bin', () => {
  it('has the steps of a foot only when it is asked for', () => {
    const bin = { ...MIDDLE, units: 5 };
    const seated = binFaces(bin);
    const lowest = Math.max(...pointsOf(SEAT).map(([, y]) => y));
    for (const [, y] of seated.flatMap(({ d }) => pointsOf(d))) {
      expect(y).toBeLessThanOrEqual(lowest);
    }
    const inTheAir = binFaces(bin, true);
    expect(inTheAir).toHaveLength(seated.length + FOOT_FACES);
    expect(inTheAir.slice(FOOT_FACES)).toEqual(seated);
  });

  it('hides the whole foot once the bin is in its socket', () => {
    const faces = binFaces({ ...MIDDLE, units: 5 }, true);
    const walls = faces.slice(-4, -1);
    expect(walls.map(({ tone }) => tone)).toEqual(['right', 'corner', 'left']);
    const foot = faces.slice(0, FOOT_FACES).flatMap(({ d }) => pointsOf(d));
    // The cut goes along the bottom of the front walls: they cover what it leaves of the foot above it.
    const cut = pointsOf(SEAT).slice(0, -1);
    const wallPoints = walls.flatMap(({ d }) => pointsOf(d)).map(String);
    for (const point of cut) expect(wallPoints).toContain(String(point));
    const reach = Math.max(...cut.map(([x]) => x));
    const highest = Math.min(...cut.map(([, y]) => y));
    for (const [x, y] of foot) {
      expect(Math.abs(x)).toBeLessThanOrEqual(reach);
      expect(y).toBeGreaterThanOrEqual(highest);
    }
  });

  it.each([2, 4, 6])('is as tall as its %i units', (units) => {
    const one = topOf(binFaces({ ...MIDDLE, units: 1 }));
    expect(one - topOf(binFaces({ ...MIDDLE, units }))).toBeCloseTo((units - 1) * 7, 1);
  });

  it('has a lip: an opening in its rim', () => {
    const rim = binFaces({ ...MIDDLE, units: 3 }).at(-1);
    expect(rim?.tone).toBe('rim');
    expect(rim?.d.match(/M/g)).toHaveLength(2);
  });

  it('has no broken numbers', () => {
    const wide = { column: -1, row: -1, columns: 2, rows: 2, units: 4 };
    const drawn = [
      ...[binFaces(wide, true), plateFaces(3), socketFaces(MIDDLE)].flat().map(({ d }) => d),
      rimLine(MIDDLE, null),
      rimLine(wide, 4),
      SEAT,
      LABEL_PLACE,
    ];
    for (const d of drawn) {
      expect(d).not.toMatch(/NaN|Infinity|undefined/);
      expect(d.length).toBeGreaterThan(10);
    }
  });
});
