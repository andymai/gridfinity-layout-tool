import { Ray, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Grid } from './heightGrid';
import { SnowCover } from './snowCover';
import type { SnowHeights, SnowMark } from './snowCover';

/** A floor at 6 mm from x 1 to 19, between walls that end at 20 mm. */
const GRID: Grid = { cell: 1, nx: 21, ny: 21, ox: 0, oy: 0 };
const isFloor = (k: number): boolean => k % 21 > 0 && k % 21 < 20;
const cells = (value: (k: number) => number): Float32Array =>
  Float32Array.from({ length: 21 * 21 }, (_, k) => value(k));
const FLOOR: SnowHeights = {
  grid: GRID,
  top: cells((k) => (isFloor(k) ? 6 : 20)),
  depth: cells((k) => (isFloor(k) ? 4 : 0)),
  late: cells(() => 0),
  melted: cells(() => 0),
  lack: cells(() => 0),
  cells: new Uint32Array(0),
  loose: 1,
};
const square = (x0: number, x1: number, z: number): Float32Array =>
  Float32Array.of(x0, 0, z, x1, 0, z, x1, 20, z, x0, 0, z, x1, 20, z, x0, 20, z);
const mark = (over: Partial<SnowMark>): SnowMark => ({
  surface: square(0, 10, 5.9),
  liftMm: 0.1,
  color: '#3b82f6',
  melts: true,
  ...over,
});
const rayTo = (from: Vector3, to: Vector3): Ray => new Ray(from, to.clone().sub(from).normalize());
const DOWN = rayTo(new Vector3(5, 10, 50), new Vector3(5, 10, 0));

describe('SnowCover', () => {
  let cover: SnowCover;
  beforeEach(() => {
    cover = new SnowCover();
    cover.lay([FLOOR]);
    Object.assign(cover, { fill: 1, hidden: false });
  });

  it('turns a ray that meets snow straight down', () => {
    // Without snow, this one goes on to the wall at x 20.
    const from = new Vector3(-10, 10, 40);
    const reached = cover.through(rayTo(from, new Vector3(17, 10, 9.5)));
    expect(reached?.ray.direction.toArray()).toEqual([0, 0, -1]);
    expect(reached?.ray.origin.x).toBeGreaterThan(15);
    expect(reached?.ray.origin.x).toBeLessThan(18);
    expect(reached?.distance).toBeCloseTo(from.distanceTo(new Vector3(17, 10, 9.5)), -1);
  });

  it.each([
    ['a wall that stands in front', rayTo(new Vector3(-10, 10, 12), new Vector3(10, 10, 7))],
    ['the view from below', rayTo(new Vector3(10, 10, -30), new Vector3(10, 10, 7))],
    ['a ray beside the model', rayTo(new Vector3(60, 10, 30), new Vector3(60, 10, 0))],
  ])('leaves %s alone', (_, ray) => {
    expect(cover.through(ray)).toBeNull();
  });

  it('is in the way only while enough snow shows', () => {
    expect(cover.through(DOWN)).not.toBeNull();
    cover.fill = 0.05;
    expect(cover.through(DOWN)).toBeNull();
    cover.fill = 1;
    cover.lying = 0.05;
    expect(cover.through(DOWN)).toBeNull();
    cover.lying = 1;
    cover.hidden = true;
    expect(cover.through(DOWN)).toBeNull();
    cover.hidden = false;
    cover.lay([]);
    expect(cover.through(DOWN)).toBeNull();
  });

  it('gives snow for a ball from a floor, where there is enough of it', () => {
    const from = new Vector3(5, 10, 50);
    expect(cover.scoop(DOWN)?.at.toArray()).toEqual([5, 10, 10]);
    expect(cover.scoop(DOWN)?.distance).toBeCloseTo(from.z - 10, -1);
    // The cells here are twice the size of the finest ones.
    expect(cover.scoop(DOWN)?.scale).toBe(2);
    cover.lay([{ ...FLOOR, lack: cells(() => 0.85) }]);
    expect(cover.scoop(DOWN)).toBeNull();
    cover.lay([{ ...FLOOR, loose: 0.4 }]);
    expect(cover.scoop(DOWN)).toBeNull();
  });

  it('meets a thin layer on a large model, wherever the ray starts', () => {
    const grid: Grid = { ...GRID, cell: 4 };
    cover.lay([{ ...FLOOR, grid, lack: cells(() => 0.75) }]);
    for (let z = 50; z < 52; z += 0.1) {
      expect(cover.scoop(rayTo(new Vector3(20, 40, z), new Vector3(20, 40, 0)))).not.toBeNull();
    }
  });

  it('meets a mound where the ray meets it, not under it', () => {
    cover.lay([{ ...FLOOR, lack: cells(() => -0.35) }]);
    expect(cover.scoop(DOWN)?.at.z).toBeCloseTo(11.4);
    expect(cover.scoop(DOWN)?.distance).toBeLessThan(39.2);
  });

  it('knows the top of the snow, of a wall and of the ground', () => {
    expect(cover.surfaceAt(5, 10)).toBe(10);
    expect(cover.surfaceAt(0, 10)).toBe(20);
    expect(cover.surfaceAt(-40, 10)).toBe(0);
    cover.lay([{ ...FLOOR, lack: cells(() => 0.5) }]);
    expect(cover.surfaceAt(5, 10)).toBe(8);
  });

  it('is out of the way as far as a part has melted it', () => {
    const melted = cells(() => 0.5);
    cover.lay([{ ...FLOOR, melted }]);
    expect(cover.through(DOWN)).not.toBeNull();
    melted.fill(0.95);
    expect(cover.through(DOWN)).toBeNull();
  });

  it('meets the cap on a divider before the floor behind it', () => {
    // On a wall at x 10 that is one cell thin and 20 mm high.
    const onWall = (k: number): boolean => k % 21 === 10;
    const cap: SnowHeights = {
      ...FLOOR,
      top: cells((k) => (onWall(k) ? 20 : 6)),
      depth: cells((k) => (onWall(k) ? 1 : 0)),
      loose: 0.4,
    };
    const floor = { ...FLOOR, top: cap.top, depth: cells((k) => (onWall(k) ? 0 : 4)) };
    cover.lay([floor, cap]);
    const reached = cover.through(rayTo(new Vector3(0, 10, 40), new Vector3(10, 10, 20.7)));
    expect(reached?.ray.origin.x).toBe(10);
    cover.lying = 0.12;
    expect(cover.through(rayTo(new Vector3(0, 10, 40), new Vector3(10, 10, 20.3)))).not.toBeNull();
  });

  it('has one mark for each owner', () => {
    const owner = {};
    const first = cover.mark(owner, mark({}));
    first();
    cover.mark(owner, mark({ melts: false }));
    expect(cover.marks).toHaveLength(1);
    expect(cover.version).toBe(3);
  });
});
