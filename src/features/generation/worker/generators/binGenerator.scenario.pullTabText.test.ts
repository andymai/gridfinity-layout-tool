// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTestFonts } from '@/test/loadTestFonts';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  assertWatertight,
  boundingBox,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { FeatureTag } from '@/features/generation/worker/generators/featureTags';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BinParams, PullTabConfig, TextMode, WallTextFace } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

const OUTER_Y = -(2 * 42 - 0.5) / 2;
const INNER_Y = OUTER_Y + DEFAULT_PULL_TAB.thickness;

function design(mode: TextMode, face: WallTextFace, tab: Partial<PullTabConfig> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 4,
    textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, depth: 0.6, mode, anchor: 'center' },
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true, ...tab },
    surfaceText: { walls: { front: 'LIT' }, wallFaces: { front: face } },
  };
}

function textYRange(mesh: MeshData): [number, number] {
  const ys = (mesh.faceGroups ?? [])
    .filter((group) => group.tag === FeatureTag.TEXT)
    .flatMap((group) =>
      [...mesh.indices.slice(group.start, group.start + group.count)].map(
        (index) => mesh.vertices[index * 3 + 1]
      )
    );
  expect(ys.length).toBeGreaterThan(0);
  return [Math.min(...ys), Math.max(...ys)];
}

describe('a pull tab and text on one wall', () => {
  it.each<{ mode: TextMode; face: WallTextFace; from: number; to: number }>([
    { mode: 'engrave', face: 'outside', from: OUTER_Y, to: OUTER_Y + 0.6 },
    { mode: 'emboss', face: 'outside', from: OUTER_Y - 0.6, to: OUTER_Y },
    { mode: 'through-cut', face: 'outside', from: OUTER_Y, to: INNER_Y },
    { mode: 'engrave', face: 'inside', from: INNER_Y - 0.6, to: INNER_Y },
    { mode: 'emboss', face: 'inside', from: INNER_Y, to: INNER_Y + 0.6 },
  ])('builds the tab and $mode text on the $face', ({ mode, face, from, to }) => {
    const params = design(mode, face);
    const mesh = getGenerateBin()(params, undefined, true);
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
    const { maxZ } = boundingBox(mesh.vertices);
    expect(maxZ).toBeCloseTo(4 * 7 + DEFAULT_PULL_TAB.height, 2);
    expect(assembledHeight(params).totalMm).toBeCloseTo(maxZ, 2);
    const [low, high] = textYRange(mesh);
    expect(low).toBeCloseTo(from, 1);
    expect(high).toBeCloseTo(to, 1);
  });

  it.each<TextMode>(['engrave', 'emboss', 'through-cut'])(
    'keeps both when %s text crosses a recess',
    (mode) => {
      const crossing = { recessHeight: 24, backRecess: true };
      const mesh = getGenerateBin()(design(mode, 'outside', crossing), undefined, true);
      assertStructurallyValid(mesh);
      expect(boundingBox(mesh.vertices).maxZ).toBeCloseTo(4 * 7 + DEFAULT_PULL_TAB.height, 2);
      textYRange(mesh);
    }
  );
});
