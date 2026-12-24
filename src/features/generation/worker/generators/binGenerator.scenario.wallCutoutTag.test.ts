// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, WallSide } from '@/shared/types/bin';
import { binDimensions } from '@/shared/utils/binDimensions';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';
import { FeatureTag } from './featureTags';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const D = DEFAULT_BIN_PARAMS;

function divided(...cut: WallSide[]): BinParams {
  const opening = { ...D.walls.left, width: 70, depth: 50 };
  const side = (key: WallSide) => ({ ...opening, enabled: cut.includes(key) });
  const walls = {
    ...D.walls,
    enabled: true,
    front: side('front'),
    back: side('back'),
    left: side('left'),
    right: side('right'),
    interior: side('interior'),
  };
  const compartments = { ...D.compartments, cols: 3, rows: 2, cells: [0, 1, 2, 3, 4, 5] };
  return { ...D, width: 3, depth: 2, height: 6, compartments, walls };
}

/** The tags of the level faces that an opening leaves in the front wall. */
function sillTags(params: BinParams): Set<number> {
  const { vertices, indices, faceGroups } = getGenerateBin()(params);
  const { outerD, totalH } = binDimensions(params);
  const tags = new Set<number>();
  for (const { start, count, tag } of faceGroups ?? []) {
    for (let i = start; i < start + count; i += 3) {
      const at = [0, 1, 2].map((k) =>
        Array.from(vertices.slice(indices[i + k] * 3, indices[i + k] * 3 + 3))
      );
      const level =
        Math.max(...at.map(([, , z]) => z)) - Math.min(...at.map(([, , z]) => z)) < 0.01;
      const inWall = at.every(([, y]) => y < -outerD / 2 + params.wallThickness + 0.01);
      const midway = at.every(([, , z]) => z > totalH * 0.3 && z < totalH * 0.8);
      if (level && inWall && midway) tags.add(tag);
    }
  }
  return tags;
}

describe('the edge that a wall cutout leaves', () => {
  it.each([
    ['one wall', divided('front')],
    ['two walls', divided('front', 'left')],
    ['a wall and the dividers', divided('front', 'interior')],
  ])('is that of the cutout, not of the dividers, with a cutout in %s', (_, params) => {
    expect([...sillTags(params)]).toEqual([FeatureTag.WALL_CUTOUT]);
  });
});
