import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS, newPathPocket } from '@/agent/contract';
import type { NewPathPocket } from '@/agent/contract';
import { isErr } from '@/core/result';
import { expectOk } from '@/test/testUtils';
import { MAX_CUTOUT_HOLES, MAX_PATH_POINTS } from '../types';
import type { Cutout } from '../types';
import { pathPocketCutout } from './pathPocket';

const pocket = (value: unknown): NewPathPocket => newPathPocket.parse(value);
const cut = (value: unknown): Cutout => {
  return expectOk(pathPocketCutout(pocket(value), 'p'));
};
const reason = (value: unknown): string => {
  const made = pathPocketCutout(pocket(value), 'p');
  return isErr(made) ? made.error : 'cut';
};
const xy = (ring: Cutout['path']): [number, number][] => (ring ?? []).map((p) => [p.x, p.y]);

describe('pathPocketCutout', () => {
  it('holds the limits of a stored path', () => {
    expect(CUTOUT_CHANGE_LIMITS.PATH_POINTS).toBe(MAX_PATH_POINTS);
    expect(CUTOUT_CHANGE_LIMITS.PATH_HOLES).toBe(MAX_CUTOUT_HOLES);
  });

  it('places an outline of points with the corner of its box at x and y', () => {
    const made = cut({
      shape: 'path',
      x: 10,
      y: 20,
      points: [
        [0, 0],
        [30, 0],
        [30, 10],
        [0, 25],
      ],
      cutDepth: 8,
    });
    expect(made).toMatchObject({ id: 'p', shape: 'path', x: 10, y: 20, width: 30, depth: 25 });
    expect(made.cutDepth).toBe(8);
    expect(xy(made.path)).toEqual([
      [10, 20],
      [40, 20],
      [40, 30],
      [10, 45],
    ]);
  });

  it('keeps an island of points inside the outline', () => {
    const made = cut({
      shape: 'path',
      x: 5,
      y: 5,
      points: [
        [0, 0],
        [40, 0],
        [40, 40],
        [0, 40],
      ],
      holes: [
        [
          [10, 10],
          [20, 10],
          [20, 20],
          [10, 20],
        ],
      ],
    });
    expect(made.holes).toHaveLength(1);
    expect(xy(made.holes?.[0])).toContainEqual([15, 15]);
  });

  it('reads SVG path data with y down, with its curves and an island', () => {
    // A triangle with its point at the top of the SVG, so at the far side of the floor.
    const tri = cut({ shape: 'path', x: 0, y: 0, d: 'M 0 30 L 40 30 L 20 0 Z' });
    expect(tri).toMatchObject({ width: 40, depth: 30 });
    expect(xy(tri.path)).toContainEqual([20, 30]);

    const round = cut({
      shape: 'path',
      x: 4,
      y: 6,
      d: 'M 0 10 A 10 10 0 1 0 20 10 A 10 10 0 1 0 0 10 Z',
    });
    expect(round.width).toBeCloseTo(20, 1);
    expect(round.depth).toBeCloseTo(20, 1);
    expect(round.path?.some((p) => p.handleIn !== null)).toBe(true);
    expect(round.x).toBe(4);

    const ring = cut({
      shape: 'path',
      x: 0,
      y: 0,
      d: 'M0 0 H40 V40 H0 Z M10 10 V30 H30 V10 Z',
    });
    expect(ring.holes).toHaveLength(1);
  });

  it.each([
    [
      {
        points: [
          [0, 0],
          [30, 0],
          [0, 30],
          [30, 30],
        ],
      },
      /crosses itself/,
    ],
    [
      {
        points: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      },
      /from 2 to 1000 mm on each side/,
    ],
    [
      {
        points: [
          [0, 0],
          [30, 0],
          [60, 0],
        ],
      },
      /no area/,
    ],
    [{ d: 'M0 0 H20 V20 H0 Z M50 0 H70 V20 H50 Z' }, /gives 2 outlines/],
    [{ d: 'not a path' }, /not SVG path data|no outline/],
    [
      {
        points: [
          [0, 0],
          [10, 10],
          [20, 20],
        ],
      },
      /has no area/,
    ],
    [{ d: 'M0 0 L10 10 L20 20 Z' }, /has no area/],
    [
      {
        points: [
          [0, 0],
          [40, 0],
          [40, 40],
          [0, 40],
        ],
        holes: [
          [
            [10, 10],
            [15, 15],
            [20, 20],
          ],
        ],
      },
      /has no area/,
    ],
    [{ d: 'M0 0 C 1e9 0 1e9 30 0 30 Z' }, /Each number of d is in mm, from -1000 to 1000/],
    [{ d: 'M0 0 h1e308 h1e308 v9 Z' }, /Each number of d is in mm/],
    [{ d: 'M0 0h9v9z'.repeat(66) }, /d has 66 sub-paths/],
    [
      {
        points: [
          [0, 0],
          [40, 0],
          [40, 40],
          [0, 40],
        ],
        holes: [
          [
            [30, 30],
            [60, 30],
            [60, 60],
            [30, 60],
          ],
        ],
      },
      /islands cross or touch the outline/,
    ],
  ])('refuses %j', (outline, why) => {
    expect(reason({ shape: 'path', x: 0, y: 0, ...outline })).toMatch(why);
  });

  it('cuts a ring with a small area, which the pocket checks then name', () => {
    expect(
      cut({
        shape: 'path',
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [2, 2],
          [2, 1.5],
        ],
      }).width
    ).toBe(2);
  });

  it('takes points or d, and holes only with points', () => {
    const square = [
      [0, 0],
      [9, 0],
      [9, 9],
      [0, 9],
    ];
    expect(newPathPocket.safeParse({ shape: 'path', x: 0, y: 0 }).success).toBe(false);
    expect(
      newPathPocket.safeParse({ shape: 'path', x: 0, y: 0, points: square, d: 'M0 0' }).success
    ).toBe(false);
    expect(newPathPocket.safeParse({ shape: 'path', x: 0, y: 0, trace: '3f9a2c.t1' }).success).toBe(
      true
    );
    expect(
      newPathPocket.safeParse({ shape: 'path', x: 0, y: 0, trace: '3f9a2c.t1', points: square })
        .success
    ).toBe(false);
    expect(
      newPathPocket.safeParse({ shape: 'path', x: 0, y: 0, d: 'M0 0', holes: [square] }).success
    ).toBe(false);
    expect(
      newPathPocket.safeParse({
        shape: 'path',
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [1, 1],
        ],
      }).success
    ).toBe(false);
  });
});
