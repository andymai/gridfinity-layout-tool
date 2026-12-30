// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSolids, importSTEP, isValid, measureVolume, unwrap } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import type { BinParams, Cutout, TexturePattern } from '@/shared/types/bin';
import { unwrap as unwrapResult } from '@/core/result';
import { buildSTLBuffer } from '@/shared/generation/export';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { floorTextureStepMb, withoutTexture } from '@/features/bin-designer/utils/stepTexture';
import { textureShape } from '@/shared/utils/floorTexturePlan';
import type { MeshData } from '../../bridge/types';
import * as manifoldRuntime from '../manifoldRuntime';
import { analyze } from './__kernel-tests__/exportIntegrityRunner';
import { columnCrossings } from './__kernel-tests__/meshAssertions';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';
import { exportBin } from './binExporter';
import { FeatureTag } from './featureTags';
import { computeFloorTextLayout } from './floorTextLayout';
import { deriveDimensions } from './pipeline/context';
import { importMeshFromStl } from './meshImport';
import { hasMeshImprints, prepareMeshImprints } from './meshImprint';
import { clearAllCaches } from './shapeCache';
import { exportSplitBin, generateSplitPreview } from './splitBinBuilder';

const PATTERNS = ['diamond', 'ribs'] as const;

const bin = (pattern: TexturePattern | null, over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  height: 4,
  ...(pattern ? { floorTexture: { pattern } } : {}),
  ...over,
});

const HOLES: Partial<BinParams> = {
  floorPattern: { enabled: true, pattern: 'honeycomb', scale: 1 },
};

const SCOOP = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
const COMPARTMENTS = {
  ...DEFAULT_BIN_PARAMS.compartments,
  cols: 2,
  rows: 2,
  cells: [0, 1, 2, 3],
};

const volumeOf = (stl: ArrayBuffer): number => analyze(stl, 'bin').volume;

async function stepSolid(
  data: ArrayBuffer
): Promise<{ solids: number; valid: boolean; volume: number }> {
  const shape = unwrap(await importSTEP(new Blob([data])));
  return {
    solids: getSolids(shape).length,
    valid: isValid(shape),
    volume: unwrap(measureVolume(shape as Parameters<typeof measureVolume>[0])),
  };
}

/** Runs the exports as the print file server does, which has no mesh engine. */
function withoutMeshEngine(): void {
  vi.spyOn(manifoldRuntime, 'getManifoldModule').mockRejectedValue(new Error('no engine'));
  vi.spyOn(manifoldRuntime, 'getLoadedManifoldModule').mockReturnValue(null);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

beforeAll(async () => {
  await initBrepjs();
  await initMeshEngine();
  await loadTestFonts();
}, 60_000);

beforeEach(clearAllCaches);
afterEach(() => {
  vi.restoreAllMocks();
});

describe('exports of a textured floor', () => {
  it.each(PATTERNS)('gives the same closed %s bin with and without the mesh engine', async (p) => {
    const plain = volumeOf((await exportBin(bin(null), 'stl')).data);
    const joined = analyze((await exportBin(bin(p), 'stl')).data, p);
    withoutMeshEngine();
    const exact = analyze((await exportBin(bin(p), 'stl')).data, p);

    for (const stats of [joined, exact]) {
      expect(stats.boundaryEdges).toBe(0);
      expect(stats.nonManifoldEdges).toBe(0);
    }
    expect(joined.volume).toBeGreaterThan(plain * 1.02);
    expect(Math.abs(exact.volume / joined.volume - 1)).toBeLessThan(0.001);
  });

  it.each(PATTERNS)('writes %s into the STEP file as one valid solid', async (p) => {
    const mesh = volumeOf((await exportBin(bin(p), 'stl')).data);
    const step = await stepSolid((await exportBin(bin(p), 'step')).data);
    expect(step).toMatchObject({ solids: 1, valid: true });
    expect(Math.abs(step.volume / mesh - 1)).toBeLessThan(0.002);
  });

  it('never leaves its texture in the bin that the next export reads', async () => {
    const before = volumeOf((await exportBin(bin(null), 'stl')).data);
    await exportBin(bin('diamond'), 'step');
    expect(volumeOf((await exportBin(bin(null), 'stl')).data)).toBeCloseTo(before, 3);
  });

  it('tags each triangle, and gives the texture no colour of a feature beside it', async () => {
    const scoop = { scoop: SCOOP, depth: 2 };
    const count = async (params: BinParams, tag: number): Promise<number> =>
      ((await exportBin(params, 'stl')).faceGroups ?? [])
        .filter((g) => g.tag === tag)
        .reduce((sum, g) => sum + g.count / 3, 0);
    const plain = await count(bin(null, scoop), FeatureTag.SCOOP);
    expect(plain).toBeGreaterThan(0);
    expect(await count(bin('ribs', scoop), FeatureTag.SCOOP)).toBe(plain);
    withoutMeshEngine();
    expect(await count(bin('ribs', scoop), FeatureTag.SCOOP)).toBe(plain);
  });
});

describe('a textured floor with a pocket left over from a solid bin', () => {
  it('has no pocket in the preview, so no file has one', async () => {
    const box = [
      ...[0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4],
      ...[2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5],
    ].flatMap((corner) => [
      [1, 2, 5, 6].includes(corner) ? 20 : 0,
      [2, 3, 6, 7].includes(corner) ? 10 : 0,
      corner > 3 ? 5 : 0,
    ]);
    const engine = await manifoldRuntime.getManifoldModule();
    const stl = buildSTLBuffer(new Float32Array(box), new Float32Array(box.length), 'tool');
    const { asset } = unwrapResult(await importMeshFromStl(stl, 'tool.stl', undefined, engine));
    const pocket: Cutout = {
      id: 'mesh-1',
      shape: 'mesh',
      meshId: 'tool',
      x: 10,
      y: 10,
      width: asset.sizeMm.x,
      depth: asset.sizeMm.y,
      cutDepth: asset.sizeMm.z,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    const plain = bin('diamond');
    const withPocket = bin('diamond', { cutouts: [pocket], meshAssets: { tool: asset } });
    expect(hasMeshImprints(withPocket)).toBe(true);

    await prepareMeshImprints(withPocket);
    const generateBin = getGenerateBin();
    const preview = generateBin(withPocket);
    clearAllCaches();
    expect(preview.triangleCount).toBe(generateBin(plain).triangleCount);
    for (const format of ['stl', 'step'] as const) {
      const file = await exportBin(withPocket, format);
      clearAllCaches();
      const expected = await exportBin(plain, format);
      clearAllCaches();
      const volume = async (data: ArrayBuffer): Promise<number> =>
        format === 'stl' ? volumeOf(data) : (await stepSolid(data)).volume;
      expect(await volume(file.data)).toBeCloseTo(await volume(expected.data), 3);
    }
  });
});

describe('the print estimate of a textured floor', () => {
  it.each<[string, Partial<BinParams>]>([
    ['an open floor', {}],
    ['compartments', { depth: 2, compartments: COMPARTMENTS }],
    ['a scoop and a fillet', { depth: 2, scoop: SCOOP, interiorFilletMm: 2 }],
    ['drainage holes', HOLES],
  ])('stays within 1.5% of the bin that it exports, with %s', async (_name, over) => {
    const [plain, textured] = [bin(null, over), bin('ribs', over)];
    const real =
      volumeOf((await exportBin(textured, 'stl')).data) -
      volumeOf((await exportBin(plain, 'stl')).data);
    const priced = estimatePrint(textured).volumeMm3 - estimatePrint(plain).volumeMm3;
    expect(real).toBeGreaterThan(0);
    expect(Math.abs(priced - real) / estimatePrint(textured).volumeMm3).toBeLessThan(0.015);
  });
});

describe('the size that a texture adds to a STEP file', () => {
  it.each<[string, Partial<BinParams>]>([
    ['diamonds', { floorTexture: { pattern: 'diamond' } }],
    ['fine ribs', { floorTexture: { pattern: 'ribs', scale: 0 } }],
    ['diamonds over drainage holes', { floorTexture: { pattern: 'diamond' }, ...HOLES }],
    [
      'diamonds beside a scoop',
      {
        floorTexture: { pattern: 'diamond' },
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      },
    ],
  ])('is close to the estimate for %s', async (_, over) => {
    const size = async (params: BinParams): Promise<number> => {
      clearAllCaches();
      return (await exportBin(params, 'step')).data.byteLength / 1e6;
    };
    const textured = bin(null, over);
    const added = (await size(textured)) - (await size(withoutTexture(textured)));
    expect(floorTextureStepMb(textured) / added).toBeGreaterThan(0.75);
    expect(floorTextureStepMb(textured) / added).toBeLessThan(1.3);
  });
});

describe('a textured floor with drainage holes', () => {
  const dim = deriveDimensions(bin('diamond', HOLES), false);
  const floorZ = dim.baseOffsetZ + dim.floorThickness;

  /** Heights over a grid of points: null where the column is open all the way down. */
  function columns(mesh: MeshData): readonly (number | null)[] {
    return Array.from({ length: 1200 }, (_, i) => {
      const x = -36 + (i % 60) * 1.213;
      const y = -14 + Math.floor(i / 60) * 1.417;
      const hits = columnCrossings(mesh, x, y).filter((z) => z < floorZ + 5);
      return hits.length === 0 ? null : Math.max(...hits) - floorZ;
    });
  }

  it.each(PATTERNS)('keeps each hole open under %s in the preview', (pattern) => {
    const plain = columns(getGenerateBin()(bin(null, HOLES), () => {}));
    const { heightMm } = textureShape({ pattern });
    const textured = columns(getGenerateBin()(bin(pattern, HOLES), () => {}));
    const open = plain.flatMap((z, i) => (z === null ? [i] : []));
    expect(open.length).toBeGreaterThan(100);
    expect(open.filter((i) => textured[i] !== null)).toEqual([]);
    expect(Math.max(...textured.flatMap((z) => z ?? []))).toBeGreaterThan(heightMm * 0.7);
  });

  it('cuts the same holes in a mesh and in a STEP file', async () => {
    const mesh = analyze((await exportBin(bin('ribs', HOLES), 'stl')).data, 'holes');
    expect(mesh.boundaryEdges).toBe(0);
    expect(mesh.nonManifoldEdges).toBe(0);
    const step = await stepSolid((await exportBin(bin('ribs', HOLES), 'step')).data);
    expect(step).toMatchObject({ solids: 1, valid: true });
    expect(Math.abs(step.volume / mesh.volume - 1)).toBeLessThan(0.01);
  });

  it('leaves each wall of a hole in one piece in a STEP file', async () => {
    const size = async (params: BinParams): Promise<number> =>
      (await exportBin(params, 'step')).data.byteLength;
    const [holes, texture] = [await size(bin(null, HOLES)), await size(bin('ribs'))];
    expect(await size(bin('ribs', HOLES))).toBeLessThan((holes + texture) * 2.5);
  });
});

describe('a textured floor with a caption', () => {
  it.each(['engrave', 'emboss'] as const)('keeps the floor smooth round %s text', async (mode) => {
    const params = bin('ribs', { surfaceText: { floorText: 'M3 x 12', floorStyle: { mode } } });
    const dim = deriveDimensions(params, false);
    const ink = computeFloorTextLayout(params, dim)?.ink;
    if (!ink) throw new Error('expected a caption');
    const mesh = getGenerateBin()(params, () => {});
    const floorZ = dim.baseOffsetZ + dim.floorThickness;
    const beside = Array.from({ length: 40 }, (_, i) => {
      const x = ink.minX + ((ink.maxX - ink.minX) * (i + 0.37)) / 40;
      const near = columnCrossings(mesh, x, ink.minY - 1).filter((z) => z < floorZ + 5);
      return Math.max(...near) - floorZ;
    });
    expect(Math.max(...beside.map(Math.abs))).toBeLessThan(0.01);

    const stats = analyze((await exportBin(params, 'stl')).data, mode);
    expect(stats.boundaryEdges).toBe(0);
    expect(stats.nonManifoldEdges).toBe(0);
  });
});

describe('split pieces of a textured floor', () => {
  it('keeps the seam smooth, and each piece closed in STL and STEP', async () => {
    const plain = await exportSplitBin(bin(null), [0], []);
    const stl = await exportSplitBin(bin('diamond'), [0], []);
    const step = await exportSplitBin(
      bin('diamond'),
      [0],
      [],
      undefined,
      undefined,
      undefined,
      'step'
    );
    expect(stl.pieces).toHaveLength(2);
    for (const [i, piece] of stl.pieces.entries()) {
      const stats = analyze(piece.data, piece.label);
      expect(stats.boundaryEdges).toBe(0);
      expect(stats.nonManifoldEdges).toBe(0);
      expect(stats.volume).toBeGreaterThan(volumeOf(plain.pieces[i].data) * 1.01);
      const exact = await stepSolid(step.pieces[i].data);
      expect(exact).toMatchObject({ solids: 1, valid: true });
      expect(Math.abs(exact.volume / stats.volume - 1)).toBeLessThan(0.002);
    }
  });

  it('shows the texture on each piece where the export puts it', () => {
    const tops = (pattern: TexturePattern | null): number[] =>
      generateSplitPreview(bin(pattern), [0], []).pieces.map((piece) => {
        const mesh = { ...piece, edgeVertices: new Float32Array(0), triangleCount: 0 };
        const { floorThickness, baseOffsetZ } = deriveDimensions(bin(null), false);
        const at = Array.from({ length: 12 }, (_, i) => columnCrossings(mesh, i * 0.371, 0.713));
        const near = at.flat().map((z) => z - baseOffsetZ - floorThickness);
        return Math.max(...near.filter((z) => z < 5));
      });
    expect(tops(null).every((z) => Math.abs(z) < 0.01)).toBe(true);
    expect(tops('ribs').every((z) => z > 0.5)).toBe(true);
  });
});
