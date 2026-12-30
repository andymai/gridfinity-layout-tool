/**
 * Dividers moved off their grid line, measured where a watertight check
 * cannot see them: column probes through the wall that joins a moved divider
 * to the wall it used to meet, and through the open pocket beside it.
 */
import { expect } from 'vitest';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import { columnCrossings } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';
import { gapBetween } from '@/shared/utils/convexRegion';
import type { ConvexRegion } from '@/shared/utils/convexRegion';
import { dividerFootprints } from '@/shared/utils/dividerRuns';
import type { BinParams, DividerOverride } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

const moved = (a: number, b: number, offset: number): DividerOverride => ({
  compartmentA: a,
  compartmentB: b,
  offsetStart: offset,
  offsetEnd: offset,
});

/** Whether the column at a point of the cavity frame is in material at mid wall height. */
function solidAt(mesh: MeshData, params: BinParams, x: number, y: number): boolean {
  const dim = deriveDimensions(params, true);
  const z = dim.baseOffsetZ + dim.floorThickness + dim.wallHeight / 2;
  // Counted from the open air above, where nothing but the wall's top is crossed.
  const above = columnCrossings(mesh, dim.innerOffsetX + x, dim.innerOffsetY + y).filter(
    (c) => c > z
  ).length;
  return above % 2 === 1;
}

export const movedWalls = [
  defineScenario('movedWalls', 'a wall moved under a merged row stays joined to the wall it met', {
    // Front row 0 | 1, back row one compartment, 2. The wall between 0 and 2 moves 5 mm back.
    params: {
      compartments: {
        cols: 2,
        rows: 2,
        cells: [0, 1, 2, 2],
        thickness: 1.2,
        dividerOverrides: [moved(0, 2, 5)],
      },
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      expect(solidAt(result, params, 0, 2.5)).toBe(true);
      expect(solidAt(result, params, 3, 2.5)).toBe(false);
      expect(solidAt(result, params, -3, 2.5)).toBe(false);
    },
  }),
  defineScenario('movedWalls', 'a wall moved between columns stays joined the same way', {
    // Left column 0 in front, 1 behind; right column one compartment, 2. The wall between 0 and 2 moves 4 mm right.
    params: {
      compartments: {
        cols: 2,
        rows: 2,
        cells: [0, 2, 1, 2],
        thickness: 1.2,
        dividerOverrides: [moved(0, 2, 4)],
      },
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      expect(solidAt(result, params, 2, 0)).toBe(true);
      expect(solidAt(result, params, 2, 3)).toBe(false);
    },
  }),
  ...([-4, 4] as const).flatMap((through) =>
    (['x', 'y'] as const).map((axis) =>
      defineScenario('movedWalls', `a wall along ${axis} ends at one moved by ${through} mm`, {
        params: {
          compartments: {
            cols: 2,
            rows: 2,
            cells: axis === 'x' ? [0, 1, 0, 2] : [0, 0, 1, 2],
            thickness: 1.2,
            dividerHeight: 12,
            dividerOverrides: [moved(0, 1, through), moved(0, 2, through), moved(1, 2, 3)],
          },
        },
        forExport: true,
        assert: 'structural',
        customAssert: (result, params) => {
          const at = (along: number, across: number): boolean =>
            axis === 'x'
              ? solidAt(result, params, along, across)
              : solidAt(result, params, across, along);
          for (let along = -8.05; along < 20; along += 0.5) {
            const inThrough = Math.abs(along - through) < 0.6;
            expect(at(along, 3.05), `${along} on the wall`).toBe(inThrough || along > through);
            expect(at(along, 1.55), `${along} beside the wall`).toBe(inThrough);
            expect(at(along, 0.05), `${along} on the grid line`).toBe(inThrough);
          }
        },
      })
    )
  ),
  defineScenario('movedWalls', 'an angled wall is as thick as set, square to the wall', {
    params: {
      compartments: {
        cols: 2,
        rows: 1,
        cells: [0, 1],
        thickness: 1.2,
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -30, offsetEnd: 30 }],
      },
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const slope = 60 / deriveDimensions(params, true).innerD;
      const cos = 1 / Math.hypot(1, slope);
      const across = (along: number, distance: number): boolean =>
        solidAt(result, params, slope * along + distance * cos, along - distance * slope * cos);
      for (const along of [-20, 1, 20]) {
        expect([-0.65, -0.55, 0.55, 0.65].map((d) => across(along, d))).toEqual([
          false,
          true,
          true,
          false,
        ]);
      }
    },
  }),
  ...(
    [
      [
        'four angles at one junction',
        [
          [0, 1, -9, 5],
          [2, 3, 5, -4],
          [0, 2, 6, -2],
          [1, 3, -2, 8],
        ],
      ],
      [
        'angles that turn a corner inwards',
        [
          [0, 1, -10.525, 9.401],
          [2, 3, 10.113, -8.294],
          [0, 2, 6.345, 2.043],
          [1, 3, -10.381, 13.929],
        ],
      ],
      [
        'walls of both directions moved at one junction',
        [
          [0, 1, 6, 6],
          [0, 2, 5, 5],
        ],
      ],
    ] as const
  ).map(([name, moves]) =>
    defineScenario('movedWalls', `${name} leave each compartment closed`, {
      params: {
        width: 1,
        depth: 1,
        compartments: {
          cols: 2,
          rows: 2,
          cells: [0, 1, 2, 3],
          thickness: 1.2,
          dividerOverrides: moves.map(([compartmentA, compartmentB, offsetStart, offsetEnd]) => ({
            compartmentA,
            compartmentB,
            offsetStart,
            offsetEnd,
          })),
        },
      },
      forExport: true,
      assert: 'structural',
      customAssert: (result, params) => {
        const { innerW, innerD } = deriveDimensions(params, true);
        const walls = dividerFootprints(params.compartments, innerW, innerD, 1);
        const point = (x: number, y: number): ConvexRegion =>
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([a, b]) => [x + a * 0.01, y + b * 0.01]);
        // Clear of the corners, which are rounded.
        for (let x = -16.03; x < 17; x += 1.1) {
          for (let y = -16.07; y < 17; y += 1.1) {
            const gap = Math.min(...walls.map((wall) => gapBetween(wall, point(x, y))));
            if (Math.abs(gap) < 0.05) continue;
            expect(solidAt(result, params, x, y), `${x}, ${y}`).toBe(gap < 0);
          }
        }
      },
    })
  ),
];
