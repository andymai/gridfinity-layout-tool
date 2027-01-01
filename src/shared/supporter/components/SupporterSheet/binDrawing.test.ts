import { describe, expect, it } from 'vitest';
import { binFaces, LABEL_PLACE, plateFaces, rimLine, SEAT, socketFaces } from './binDrawing';
import type { Face } from './binDrawing';

const MIDDLE = { column: 0, row: 0 } as const;
type Point = readonly [x: number, y: number];

const pointsOf = (d: string): Point[] =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const isFoot = ({ tone }: Face): boolean => tone.startsWith('under-');
const topOf = (faces: readonly Face[]): number =>
  Math.min(...faces.flatMap(({ d }) => pointsOf(d).map(([, y]) => y)));

describe('the drawing of a bin', () => {
  it('has the steps of a foot only when it is asked for', () => {
    const bin = { ...MIDDLE, units: 5 };
    expect(binFaces(bin).some(isFoot)).toBe(false);
    expect(binFaces(bin, true).filter(isFoot)).toHaveLength(6);
  });

  it('hides the whole foot once the bin is in its socket', () => {
    const faces = binFaces({ ...MIDDLE, units: 5 }, true);
    const walls = faces.slice(-4, -1);
    expect(walls.map(({ tone }) => tone)).toEqual(['right', 'corner', 'left']);
    const foot = faces.slice(0, faces.findLastIndex(isFoot) + 1);
    expect(foot).toHaveLength(9);
    // The cut goes along the bottom of the front walls: they cover what it leaves of the foot above it.
    const cut = pointsOf(SEAT).slice(0, -1);
    const wallPoints = walls.flatMap(({ d }) => pointsOf(d)).map(String);
    for (const point of cut) expect(wallPoints).toContain(String(point));
    const reach = Math.max(...cut.map(([x]) => x));
    for (const [x] of foot.flatMap(({ d }) => pointsOf(d)))
      expect(Math.abs(x)).toBeLessThanOrEqual(reach);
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
