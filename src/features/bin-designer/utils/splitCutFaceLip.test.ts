import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ok } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { makeUniformLipCells } from '@/features/bin-designer/types/featureColors';
import { FeatureTag } from '@/shared/types/generation';
import type { FaceGroupData } from '@/shared/types/generation';
import type { BinParams } from '@/features/bin-designer/types';
import type * as Export from '@/shared/generation/export';
import type { ThreeMFObject, ThreeMFPrintSettings } from '@/shared/generation/export';
import {
  buildSplit3MFObjects,
  buildSplit3MFPieces,
} from '@/features/bin-designer/utils/binDownloadHelpers';

const writerSpy = vi.hoisted(() => vi.fn((_objects: readonly ThreeMFObject[]) => undefined));

vi.mock('@/shared/generation/export', async (importOriginal) => {
  const actual = await importOriginal<typeof Export>();
  return {
    ...actual,
    export3MFMultiObject: (...args: Parameters<typeof actual.export3MFMultiObject>) => {
      writerSpy(args[0]);
      return actual.export3MFMultiObject(...args);
    },
  };
});

const meshes = vi.hoisted(() => new Map<ArrayBuffer, Float32Array>());
vi.mock('@/features/bin-designer/utils/stlParser', () => ({
  parseSTLBinary: (data: ArrayBuffer) => {
    const vertices = meshes.get(data) ?? new Float32Array(9);
    return ok({ vertices, normals: new Float32Array(vertices.length) });
  },
}));

const BODY = '#cccccc';
const LIP = '#ff0000';
const TOP_Z = 24;
const PRINT_SETTINGS = { layerHeight: 0.2 } as unknown as ThreeMFPrintSettings;

function params(lipColor = LIP): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    featureColors: {
      ...DEFAULT_BIN_PARAMS.featureColors,
      enabled: true,
      body: BODY,
      lip: { corners: 1, bands: 1, cells: makeUniformLipCells(lipColor) },
    },
  };
}

function sliver(x: number, y: number, z: number): number[] {
  return [x, y, z, x + 0.1, y, z, x, y + 0.1, z];
}

function xFace(x: number, facing: 1 | -1): number[][] {
  const a = [x, -10, 0];
  const b = [x, 10, 0];
  const c = [x, 10, TOP_Z];
  const d = [x, -10, TOP_Z];
  return facing === 1
    ? [
        [...a, ...b, ...c],
        [...a, ...c, ...d],
      ]
    : [
        [...a, ...c, ...b],
        [...a, ...d, ...c],
      ];
}

function piece(
  label: string,
  lipXs: [number, number],
  walls: number[][]
): { data: ArrayBuffer; label: string; faceGroups: FaceGroupData[] } {
  const lip = lipXs.flatMap((x) => [sliver(x, -10, 18), sliver(x, 10, TOP_Z)]);
  const tris = [...lip, ...walls];
  const data = new ArrayBuffer(tris.length);
  meshes.set(data, new Float32Array(tris.flat()));
  return {
    data,
    label,
    faceGroups: [
      { start: 0, count: lip.length * 3, tag: FeatureTag.LIP },
      { start: lip.length * 3, count: walls.length * 3, tag: FeatureTag.BASE },
    ],
  };
}

function splitBin() {
  return [
    piece('A1', [-15, -5], [...xFace(-20, -1), ...xFace(-0.05, 1)]),
    piece('B1', [5, 15], [...xFace(0.05, -1), ...xFace(20, 1)]),
  ];
}

interface PaintedTriangle {
  readonly xs: readonly number[];
  readonly cz: number;
  readonly color: string;
}

function painted(object: ThreeMFObject): PaintedTriangle[] {
  const config = object.colorConfig;
  if (!config) throw new Error('expected a colored object');
  const v = object.vertices;
  return config.triangleMaterialIndices.map((m, i) => ({
    xs: [v[i * 9], v[i * 9 + 3], v[i * 9 + 6]],
    cz: (v[i * 9 + 2] + v[i * 9 + 5] + v[i * 9 + 8]) / 3,
    color: config.materials[m].color.toLowerCase(),
  }));
}

function onPlane(x: number) {
  return (t: PaintedTriangle) => t.xs.every((vx) => Math.abs(vx - x) < 1e-4);
}

describe('threemfExporter split cut faces', () => {
  beforeEach(() => {
    writerSpy.mockClear();
    meshes.clear();
  });

  it('extends lip color across split cut faces', async () => {
    await buildSplit3MFPieces(
      { binPieces: splitBin(), companionPieces: [] },
      params(),
      'bin',
      PRINT_SETTINGS,
      { extendLipColorAcrossCuts: true }
    );

    for (const [call, cutX] of [
      [0, -0.05],
      [1, 0.05],
    ] as const) {
      const cut = painted(writerSpy.mock.calls[call][0][0]).filter(onPlane(cutX));
      const inBand = cut.filter((t) => t.cz > 20);
      const below = cut.filter((t) => t.cz < 19);
      expect(inBand.length).toBeGreaterThan(0);
      expect(below.length).toBeGreaterThan(0);
      expect(new Set(inBand.map((t) => t.color))).toEqual(new Set([LIP]));
      expect(new Set(below.map((t) => t.color))).toEqual(new Set([BODY]));
    }

    const outer = painted(writerSpy.mock.calls[0][0][0]).filter(onPlane(-20));
    expect(new Set(outer.map((t) => t.color))).toEqual(new Set([BODY]));
  });

  it('keeps cut faces body-colored when the option is off', async () => {
    await buildSplit3MFPieces(
      { binPieces: splitBin(), companionPieces: [] },
      params(),
      'bin',
      PRINT_SETTINGS
    );

    const cut = painted(writerSpy.mock.calls[0][0][0]).filter(onPlane(-0.05));
    expect(cut.length).toBeGreaterThan(0);
    expect(new Set(cut.map((t) => t.color))).toEqual(new Set([BODY]));
  });

  it('does not change an unsplit bin', () => {
    const [whole] = splitBin();
    const parts = { binPieces: [whole], companionPieces: [] };

    expect(buildSplit3MFObjects(parts, params(), { extendLipColorAcrossCuts: true })).toEqual(
      buildSplit3MFObjects(parts, params())
    );
  });

  it('does not change a split bin whose lip has the body color', () => {
    const parts = { binPieces: splitBin(), companionPieces: [] };

    expect(buildSplit3MFObjects(parts, params(BODY), { extendLipColorAcrossCuts: true })).toEqual(
      buildSplit3MFObjects(parts, params(BODY))
    );
  });
});
