import { describe, expect, it } from 'vitest';
import fitCurve from 'fit-curve';
import { fitCubics, type Vec } from '@/shared/scanTrace/cubicFit';

function ring(count: number, radius: (angle: number, i: number) => number): Vec[] {
  const points = Array.from({ length: count }, (_, i): Vec => {
    const angle = (2 * Math.PI * i) / count;
    const r = radius(angle, i);
    return [300 + r * Math.cos(angle), 200 + 0.6 * r * Math.sin(angle)];
  });
  return [...points, points[0]];
}

function along(corners: readonly Vec[], steps: number): Vec[] {
  return corners.flatMap((a, i): Vec[] => {
    const b = corners[(i + 1) % corners.length];
    return Array.from({ length: steps }, (_, k): Vec => [
      a[0] + ((b[0] - a[0]) * k) / steps,
      a[1] + ((b[1] - a[1]) * k) / steps,
    ]);
  });
}

const closed = (points: readonly Vec[]): Vec[] => [...points, points[0]];

const SHAPES: [string, Vec[]][] = [
  ['an ellipse', ring(200, () => 120)],
  ['a wavering ring', ring(300, (a) => 120 + 9 * Math.sin(5 * a) + 3 * Math.cos(13 * a))],
  ['a jagged ring', ring(150, (_, i) => 100 + ((i * 7919) % 11))],
  [
    'a dense rectangle',
    closed(
      along(
        [
          [10, 10],
          [400, 10],
          [400, 90],
          [10, 90],
        ],
        60
      )
    ),
  ],
  [
    'a zigzag',
    closed(
      along(
        Array.from({ length: 21 }, (_, i): Vec => [i % 2 === 0 ? 10 : 950, 10 + i * 35]),
        40
      )
    ),
  ],
  [
    'a spur that runs out and straight back',
    [
      [0, 0],
      [10, 0],
      [20, 0],
      [20, 10],
      [20, 20],
      [20, 10],
      [20, 0],
      [30, 0],
      [30, 40],
      [0, 40],
      [0, 0],
    ],
  ],
  [
    'an open run',
    [
      [0, 0],
      [4, 3],
      [9, 4],
      [15, 2],
    ],
  ],
  [
    'two points',
    [
      [1, 2],
      [7, 10],
    ],
  ],
];

describe('fitCubics', () => {
  it.each(SHAPES)('gives the curves of fit-curve, to the last bit, for %s', (_, points) => {
    for (const maxError of [0.05, 0.3, 2, 9, 60]) {
      expect(fitCubics(points, maxError)).toEqual(fitCurve(points, maxError));
    }
  });
});
