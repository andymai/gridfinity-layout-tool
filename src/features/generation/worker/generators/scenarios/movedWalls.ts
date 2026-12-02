/**
 * Dividers moved off their grid line, measured where a watertight check
 * cannot see them: column probes through the wall that joins a moved divider
 * to the wall it used to meet, and through the open pocket beside it.
 */
import { expect } from 'vitest';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import { columnCrossings } from '../__kernel-tests__/meshAssertions';
import { deriveDimensions } from '../pipeline/context';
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
];
