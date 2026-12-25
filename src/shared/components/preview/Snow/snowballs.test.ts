import { BufferGeometry, Color, Vector3 } from 'three';
import type { Object3D } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { Dents } from './dents';
import { SnowCover } from './snowCover';
import { Snowballs } from './snowballs';

/** Snow up to 10 mm high from x 1 to 39, between walls of 60 mm. */
const NX = 41;
const cells = (value: (x: number) => number): Float32Array =>
  Float32Array.from({ length: NX * NX }, (_, k) => value(k % NX));
const isFloor = (x: number): boolean => x > 0 && x < NX - 1;
const heightsOf = () => ({
  grid: { cell: 0.5, nx: NX, ny: NX, ox: 0, oy: 0 },
  top: cells((x) => (isFloor(x) ? 6 : 60)),
  depth: cells((x) => (isFloor(x) ? 4 : 0)),
  late: cells(() => 0),
  melted: cells(() => 0),
  lack: cells(() => 0),
  cells: Uint32Array.from({ length: NX * NX }, (_, k) => k),
  loose: 1,
});
const AT = new Vector3(10, 10, 10);

describe('Snowballs', () => {
  let balls: Snowballs;
  let ball: Object3D;
  let puffs: Object3D[];
  let make: MockInstance<Dents['make']>;
  beforeEach(() => {
    const heights = heightsOf();
    const cover = new SnowCover();
    cover.lay([heights]);
    Object.assign(cover, { fill: 1, hidden: false });
    const value = new Color();
    balls = new Snowballs(cover, {
      tones: { uLit: { value }, uMid: { value }, uDeep: { value } },
      pixels: { value: 400 },
      flake: { value },
      order: 1,
    });
    const dents = new Dents(new BufferGeometry(), heights);
    make = vi.spyOn(dents, 'make');
    balls.lieOn(dents);
    [ball, ...puffs] = balls.group.children;
  });
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.02) balls.advance(0.02);
  };
  const pickUp = (): void => balls.pickUp({ at: AT, distance: 50, scale: 1 });

  it('leaves a hole and a puff where it is picked up', () => {
    expect(balls.advance(0.1)).toBe(false);
    pickUp();
    expect(ball.visible).toBe(true);
    expect(make.mock.lastCall?.[3]).toBeGreaterThan(0.5);
    expect(puffs.filter(({ visible }) => visible)).toHaveLength(1);
    run(1);
    expect(puffs.some(({ visible }) => visible)).toBe(false);
    expect(ball.visible).toBe(true);
    expect(balls.advance(0.1)).toBe(false);
  });

  it('stays out of the floor and the ground while it is held', () => {
    pickUp();
    balls.carry(new Vector3(18, 10, -20));
    // The hole that it came from ends near there.
    expect(ball.position.z).toBeGreaterThan(12.5);
    balls.carry(new Vector3(200, 10, -20));
    expect(ball.position.z).toBeCloseTo(3);
  });

  it('drops back into the snow, and leaves a mound there', () => {
    pickUp();
    balls.carry(new Vector3(18, 10, 40));
    balls.letGo(new Vector3());
    expect(balls.flies).toBe(true);
    run(1);
    expect(balls.flies).toBe(false);
    expect(ball.visible).toBe(false);
    expect(make).toHaveBeenCalledTimes(2);
    const [x, y, , amount] = make.mock.lastCall ?? [];
    expect([x, y]).toEqual([18, 10]);
    expect(amount).toBeLessThan(0);
  });

  it('breaks on the side of a wall, however fast it is', () => {
    pickUp();
    balls.carry(new Vector3(10, 10, 30));
    balls.letGo(new Vector3(9000, 0, 0));
    balls.advance(0.1);
    expect(ball.visible).toBe(false);
    expect(ball.position.x).toBeGreaterThan(18);
    expect(ball.position.x).toBeLessThan(21);
    expect(make).toHaveBeenCalledOnce();
  });

  it.each([
    ['a small model', 0.2, 1],
    ['a large one', 0.8, 4],
  ])('breaks on a divider one cell thick in %s', (_, cell, scale) => {
    const thin = 25;
    const heights = {
      ...heightsOf(),
      grid: { cell, nx: NX, ny: NX, ox: 0, oy: 0 },
      top: cells((x) => (x === thin ? 60 * scale : 6)),
      depth: cells(() => 0),
    };
    const cover = new SnowCover();
    cover.lay([heights]);
    const value = new Color();
    const tones = { uLit: { value }, uMid: { value }, uDeep: { value } };
    const paints = { tones, pixels: { value: 400 }, flake: { value }, order: 1 };
    // Each start puts the steps at other places in the cells.
    for (let shift = 0; shift < 1; shift += 0.1) {
      balls = new Snowballs(cover, paints);
      [ball] = balls.group.children;
      balls.pickUp({ at: new Vector3((10 + shift) * cell, 10 * cell, 40), distance: 1, scale });
      balls.letGo(new Vector3(9000, 0, 0));
      balls.advance(0.1);
      expect(ball.visible).toBe(false);
      expect(ball.position.x).toBeCloseTo(thin * cell, 0);
    }
  });

  it('is gone once the snow is', () => {
    pickUp();
    balls.lieOn(null);
    balls.letGo(new Vector3(0, 0, 100));
    expect(ball.visible).toBe(false);
    expect(balls.advance(0.1)).toBe(false);
  });
});
