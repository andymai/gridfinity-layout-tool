// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import type { MeshData } from '@/features/generation/bridge/types';

function genDivided(dividerHeight?: number): MeshData {
  const defaults = buildParams({});
  return getGenerateBin()(
    buildParams({
      width: 1,
      depth: 1,
      height: 3,
      base: { ...defaults.base, stackingLip: true },
      compartments: {
        ...defaults.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        ...(dividerHeight === undefined ? {} : { dividerHeight }),
      },
    }),
    undefined,
    true
  );
}

const dividerTop = (mesh: MeshData): number => {
  const crossings = columnCrossings(mesh, 0, 0);
  return crossings[crossings.length - 1] ?? NaN;
};

describe('a typed divider height on a lipped bin', () => {
  let reference: MeshData;
  let typed: MeshData;
  let tooTall: MeshData;

  beforeAll(async () => {
    await initBrepjs();
    reference = genDivided(14);
    typed = genDivided(15.7);
    tooTall = genDivided(40);
  }, 180_000);

  it('builds valid solids', () => {
    assertStructurallyValid(typed, 'typed divider height');
    assertStructurallyValid(tooTall, 'too-tall divider height');
  });

  it('stands the divider at the typed height above 15.5 mm', () => {
    expect(dividerTop(typed) - dividerTop(reference)).toBeCloseTo(1.7, 2);
  });

  it('never builds a divider above the wall top', () => {
    const auto = genDivided();
    expect(dividerTop(tooTall)).toBeLessThanOrEqual(dividerTop(auto) + 1e-3);
  });
});
