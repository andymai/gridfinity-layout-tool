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
import { measure } from '@/features/generation/worker/generators/__kernel-tests__/geometryRows';
import { FeatureTag } from '@/features/generation/worker/generators/featureTags';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type {
  BinParams,
  PullTabConfig,
  TextMode,
  TextStyleDefaults,
  WallTextFace,
} from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

const OUTER_Y = -(2 * 42 - 0.5) / 2;
const INNER_Y = OUTER_Y + DEFAULT_PULL_TAB.thickness;

function design(mode: TextMode, face: WallTextFace, tab: Partial<PullTabConfig>): BinParams {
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

function textYRange(mesh: MeshData, part = (_x: number): boolean => true): [number, number] {
  const ys = (mesh.faceGroups ?? [])
    .filter((group) => group.tag === FeatureTag.TEXT)
    .flatMap((group) => [...mesh.indices.slice(group.start, group.start + group.count)])
    .filter((index) => part(mesh.vertices[index * 3]))
    .map((index) => mesh.vertices[index * 3 + 1]);
  expect(ys.length).toBeGreaterThan(0);
  return [Math.min(...ys), Math.max(...ys)];
}

describe('a pull tab and text on one wall', () => {
  const clear = {};
  const crossed = { recessHeight: 40, backRecess: true };

  it.each<[TextMode, WallTextFace, Partial<PullTabConfig>, number, number]>([
    ['engrave', 'outside', clear, OUTER_Y, OUTER_Y + 0.6],
    ['emboss', 'outside', clear, OUTER_Y - 0.6, OUTER_Y],
    ['through-cut', 'outside', clear, OUTER_Y, INNER_Y],
    ['engrave', 'inside', clear, INNER_Y - 0.6, INNER_Y],
    ['emboss', 'inside', clear, INNER_Y, INNER_Y + 0.6],
    ['engrave', 'outside', crossed, OUTER_Y + 1, OUTER_Y + 1.6],
    ['emboss', 'outside', crossed, OUTER_Y - 0.6, OUTER_Y],
    ['through-cut', 'outside', crossed, OUTER_Y + 1, INNER_Y - 1],
    ['engrave', 'inside', crossed, INNER_Y - 1.6, INNER_Y - 1],
    ['emboss', 'inside', crossed, INNER_Y, INNER_Y + 0.6],
  ])('builds the tab and %s text on the %s, recess %o', (mode, face, tab, from, to) => {
    const params = design(mode, face, tab);
    const mesh = getGenerateBin()(params, undefined, true);
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
    expect(measure(mesh).shells).toBe(1);
    const { maxZ } = boundingBox(mesh.vertices);
    expect(maxZ).toBeCloseTo(4 * 7 + DEFAULT_PULL_TAB.height, 2);
    expect(assembledHeight(params).totalMm).toBeCloseTo(maxZ, 2);
    const [low, high] = textYRange(mesh);
    expect(low).toBeCloseTo(from, 1);
    expect(high).toBeCloseTo(to, 1);
  });

  it.each<[WallTextFace, TextStyleDefaults['cutProfile']]>([
    ['inside', 'straight'],
    ['outside', 'straight'],
    ['inside', 'drafted'],
  ])('cuts %s letters beside a narrow recess no deeper than the style, %s', (face, cutProfile) => {
    const base = design('engrave', face, { ...crossed, width: 20 });
    const params: BinParams = {
      ...base,
      textDefaults: { ...base.textDefaults, cutProfile },
      surfaceText: { walls: { front: 'SCREWS' }, wallFaces: { front: face } },
    };
    const mesh = getGenerateBin()(params, undefined, true);
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
    expect(measure(mesh).shells).toBe(1);
    const depthAt = (part: (x: number) => boolean): number => {
      const [low, high] = textYRange(mesh, part);
      return face === 'inside' ? INNER_Y - low : high - OUTER_Y;
    };
    expect(depthAt((x) => Math.abs(x) > 10)).toBeCloseTo(0.6, 2);
    expect(depthAt((x) => Math.abs(x) < 6)).toBeCloseTo(1.6, 2);
  });

  it.each<[WallTextFace, number]>([
    ['inside', 50],
    ['outside', 50],
    ['inside', 14],
    ['outside', 14],
  ])('keeps the outline of a drafted dash in a recess on the %s, tab width %d', (face, width) => {
    const dash = (cutProfile: TextStyleDefaults['cutProfile']) => {
      const base = design('engrave', face, { ...crossed, width });
      const params: BinParams = {
        ...base,
        textDefaults: { ...base.textDefaults, cutProfile, draftAngleDeg: 20 },
        surfaceText: { walls: { front: '—' }, wallFaces: { front: face } },
      };
      const mesh = getGenerateBin()(params, undefined, true);
      assertStructurallyValid(mesh);
      assertWatertight(mesh);
      const points = (mesh.faceGroups ?? [])
        .filter((group) => group.tag === FeatureTag.TEXT)
        .flatMap((group) => [...mesh.indices.slice(group.start, group.start + group.count)])
        .map((index) => {
          const y = mesh.vertices[index * 3 + 1];
          return {
            depth: face === 'inside' ? INNER_Y - y : y - OUTER_Y,
            z: mesh.vertices[index * 3 + 2],
          };
        });
      return (from: number, to: number): number[] => {
        const zs = points.filter((p) => p.depth > from && p.depth < to).map((p) => p.z);
        expect(zs.length).toBeGreaterThan(0);
        return zs;
      };
    };
    const outline = dash('straight')(0.61, 1.01);
    const [low, high] = [Math.min(...outline), Math.max(...outline)];
    const drafted = dash('drafted');
    for (const z of drafted(0.61, 1.01)) {
      expect(Math.min(Math.abs(z - low), Math.abs(z - high))).toBeLessThan(0.005);
    }
    expect(Math.max(...drafted(1.59, 1.61))).toBeLessThan(high - 0.02);
  });

  it.each<[WallTextFace, string, number]>([
    ['inside', 'L_J', 0.6],
    ['outside', 'L_J', 0.6],
    ['inside', 'LIJ', 1.6],
    ['outside', 'LIJ', 1.6],
  ])('engraves on the %s when a recess ends in the middle of %s', (face, text, deepest) => {
    const params: BinParams = {
      ...design('engrave', face, { ...crossed, recessHeight: 22, width: 14 }),
      surfaceText: { walls: { front: text }, wallFaces: { front: face } },
    };
    const mesh = getGenerateBin()(params, undefined, true);
    assertStructurallyValid(mesh);
    assertWatertight(mesh);
    const [low, high] = textYRange(mesh);
    expect(high - low).toBeCloseTo(deepest, 2);
  });
});
