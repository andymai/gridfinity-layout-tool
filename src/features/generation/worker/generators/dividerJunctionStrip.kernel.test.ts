// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import {
  initBrepjs,
  getGenerateBin,
  getKernelName,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import type { BinParams } from '@/shared/types/bin';

const SHIFT = 5;
const ACROSS_DIVIDER = [-0.53, -0.27, 0.03, 0.27, 0.53];

type Wall = 'front' | 'back' | 'left' | 'right';

function patternedBin(alongY: boolean, shift: number): BinParams {
  return buildParams({
    width: 2,
    depth: 2,
    height: 6,
    wallPattern: { enabled: true, pattern: 'honeycomb' },
    compartments: {
      cols: alongY ? 2 : 1,
      rows: alongY ? 1 : 2,
      thickness: 1.2,
      cells: [0, 1],
      dividerOverrides:
        shift === 0
          ? []
          : [{ compartmentA: 0, compartmentB: 1, offsetStart: shift, offsetEnd: shift }],
    },
  });
}

function wallProbe(params: BinParams, forExport: boolean): (wall: Wall, along: number) => number {
  const mesh = getGenerateBin()(params, undefined, forExport);
  assertStructurallyValid(mesh);
  const dim = deriveDimensions(params, forExport);
  const lo = dim.baseOffsetZ + dim.floorThickness;
  const hi = dim.baseOffsetZ + dim.wallHeight;
  const midX = (dim.innerW + params.wallThickness) / 2 + 0.013;
  const midY = (dim.innerD + params.wallThickness) / 2 + 0.013;
  const columnSolid = (x: number, y: number): number => {
    const downward = columnCrossings(mesh, x, y).reverse();
    const solid = downward.reduce((sum, top, i) => {
      if (i % 2 === 1) return sum;
      const bottom = downward.at(i + 1) ?? lo;
      return sum + Math.max(0, Math.min(top, hi) - Math.max(bottom, lo));
    }, 0);
    return solid / (hi - lo);
  };
  return (wall, along) => {
    const shares = ACROSS_DIVIDER.map((across) => {
      const at = along + across;
      if (wall === 'front') return columnSolid(at, -midY);
      if (wall === 'back') return columnSolid(at, midY);
      return columnSolid(wall === 'left' ? -midX : midX, at);
    });
    return shares.reduce((sum, share) => sum + share, 0) / shares.length;
  };
}

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

describe(`solid wall behind a divider in a patterned bin on ${getKernelName()}`, () => {
  describe.each([
    ['draft', false],
    ['export', true],
  ])('%s', (_mode, forExport) => {
    it.each([
      ['between columns', true, ['front', 'back']],
      ['between rows', false, ['left', 'right']],
    ] as const)('follows a shifted divider %s', (_name, alongY, walls) => {
      const straight = wallProbe(patternedBin(alongY, 0), forExport);
      const shifted = wallProbe(patternedBin(alongY, SHIFT), forExport);
      for (const wall of walls) {
        expect(straight(wall, 0), `${wall}, straight`).toBeCloseTo(1, 3);
        expect(shifted(wall, SHIFT), `${wall}, shifted`).toBeCloseTo(1, 3);
        expect(shifted(wall, 0), `${wall}, grid line`).toBeLessThan(0.8);
      }
    });
  });
});
