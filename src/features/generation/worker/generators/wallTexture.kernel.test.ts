// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSolids, importSTEP, isValid, measureVolume, unwrap } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import type { BinParams, TexturePattern } from '@/shared/types/bin';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { textureStepMb, withoutTexture } from '@/features/bin-designer/utils/stepTexture';
import * as manifoldRuntime from '../manifoldRuntime';
import { boxPocket } from './__kernel-tests__/boxPocket';
import { analyze } from './__kernel-tests__/exportIntegrityRunner';
import { columnCrossings } from './__kernel-tests__/meshAssertions';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { getGenerateBin, initBrepjs } from './__kernel-tests__/wasmInit';
import { exportBin } from './binExporter';
import { deriveDimensions } from './pipeline/context';
import { prepareMeshImprints } from './meshImprint';
import { clearAllCaches } from './shapeCache';
import { exportSplitBin, generateSplitPreview } from './splitBinBuilder';
import { computeWallTextLayouts } from './wallTextLayout';
import { wallTextureCutters } from './wallTexture';

const PATTERNS = ['diamond', 'ribs'] as const;
const STRAIGHT = { pattern: 'ribs', straightEdges: true } as const;
const DEFAULTS = DEFAULT_BIN_PARAMS;

const RING: BinParams['cellMask'] = {
  cols: 6,
  rows: 6,
  cells: Array.from({ length: 36 }, (_, i) => ([14, 15, 20, 21].includes(i) ? 0 : 1)),
};

const LEFT_TO_RIGHT: BinParams['slotConfig'] = {
  ...DEFAULTS.slotConfig,
  x: { ...DEFAULTS.slotConfig.x, enabled: true },
};

const bin = (pattern: TexturePattern | null, over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULTS,
  width: 2,
  depth: 1,
  height: 4,
  wallThickness: 2,
  ...(pattern ? { wallTexture: { pattern } } : {}),
  ...over,
});

async function stl(params: BinParams) {
  return analyze((await exportBin(params, 'stl')).data, 'bin');
}

async function stepSolid(data: ArrayBuffer) {
  const shape = unwrap(await importSTEP(new Blob([data])));
  return {
    solids: getSolids(shape).length,
    valid: isValid(shape),
    volume: unwrap(measureVolume(shape as Parameters<typeof measureVolume>[0])),
  };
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

describe('exports of textured walls', () => {
  it.each(PATTERNS)('gives the same closed %s bin with and without the mesh engine', async (p) => {
    const plain = await stl(bin(null));
    const joined = await stl(bin(p));
    vi.spyOn(manifoldRuntime, 'getManifoldModule').mockRejectedValue(new Error('no engine'));
    vi.spyOn(manifoldRuntime, 'getLoadedManifoldModule').mockReturnValue(null);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const exact = await stl(bin(p));
    for (const stats of [joined, exact]) {
      expect(stats.boundaryEdges).toBe(0);
      expect(stats.nonManifoldEdges).toBe(0);
    }
    expect(joined.volume).toBeLessThan(plain.volume * 0.97);
    expect(Math.abs(exact.volume / joined.volume - 1)).toBeLessThan(0.001);
  });

  it.each<[string, BinParams]>([
    ['diamonds', bin('diamond')],
    ['ribs on the walls and the floor', bin('ribs', { floorTexture: { pattern: 'ribs' } })],
    ['straight diamonds', bin('diamond', { wallTexture: { ...STRAIGHT, pattern: 'diamond' } })],
    ['straight ribs', bin('ribs', { wallTexture: STRAIGHT })],
    ['a slanted bin', bin('ribs', { slant: { side: 'front', angleDeg: 20 } })],
  ])('writes %s into the STEP file as one valid solid', async (_name, params) => {
    const mesh = await stl(params);
    const step = await stepSolid((await exportBin(params, 'step')).data);
    expect(step).toMatchObject({ solids: 1, valid: true });
    expect(Math.abs(step.volume / mesh.volume - 1)).toBeLessThan(0.002);
  });

  it.each<[string, BinParams]>([
    ['diamonds', bin('diamond')],
    ['fine ribs', bin('ribs', { wallTexture: { pattern: 'ribs', scale: 0 } })],
    ['both surfaces', bin('diamond', { floorTexture: { pattern: 'diamond' } })],
    ['straight ribs', bin('ribs', { wallTexture: STRAIGHT })],
  ])('tells how much %s add to a STEP file', async (_name, params) => {
    const size = async (p: BinParams): Promise<number> => {
      clearAllCaches();
      return (await exportBin(p, 'step')).data.byteLength / 1e6;
    };
    const added = (await size(params)) - (await size(withoutTexture(params)));
    const priced = textureStepMb(params) ?? 0;
    expect(priced / added).toBeGreaterThan(0.75);
    expect(priced / added).toBeLessThan(1.3);
  });

  it('never leaves its texture in the bin that the next export reads', async () => {
    const before = await stl(bin(null));
    await exportBin(bin('diamond'), 'step');
    expect((await stl(bin(null))).volume).toBeCloseTo(before.volume, 3);
  });
});

describe('the print estimate of textured walls', () => {
  const walls = { ...DEFAULTS.walls, enabled: true };
  it.each<[string, Partial<BinParams>]>([
    ['four plain walls', {}],
    [
      'a low front',
      { depth: 3, height: 6, lowFront: { side: 'left', heightMm: 18, angleDeg: 45 } },
    ],
    ['wall cutouts', { depth: 2, walls }],
    ['handles', { depth: 2, height: 6, handles: { ...DEFAULTS.handles, enabled: true } }],
    ['a hole pattern', { wallPattern: { ...DEFAULTS.wallPattern, enabled: true } }],
    [
      'divider slots, which keep the holes away',
      {
        style: 'slotted',
        slotConfig: LEFT_TO_RIGHT,
        wallPattern: { ...DEFAULTS.wallPattern, enabled: true },
      },
    ],
    ['a thick wall', { depth: 2, wallThickness: 6 }],
    ['straight edges beside wall cutouts', { depth: 2, walls, wallTexture: STRAIGHT }],
    ['a solid bin', { style: 'solid', base: { ...DEFAULTS.base, solid: true } }],
    ['a hole in its shape', { width: 3, depth: 3, cellMask: RING }],
    [
      'a custom shape, which gets no divider slots',
      { width: 3, depth: 3, cellMask: RING, style: 'slotted', slotConfig: LEFT_TO_RIGHT },
    ],
  ])('stays within 0.2% of the bin that it exports, with %s', async (_name, over) => {
    const textured = bin('diamond', over);
    const plain = withoutTexture(textured);
    const real = (await stl(plain)).volume - (await stl(textured)).volume;
    if (over.wallTexture) expect(real).toBeGreaterThan(0);
    const priced = estimatePrint(plain).volumeMm3 - estimatePrint(textured).volumeMm3;
    expect(Math.abs(priced - real) / estimatePrint(textured).volumeMm3).toBeLessThan(0.002);
  });
});

describe('textured walls with a caption', () => {
  it.each(['engrave', 'emboss'] as const)('keeps the wall smooth round %s text', async (mode) => {
    const params = bin('ribs', {
      width: 3,
      height: 6,
      surfaceText: {
        walls: { back: 'M3         x' },
        wallStyles: { back: { mode, anchor: 'left' } },
      },
    });
    const dim = deriveDimensions(params, false);
    const [caption] = computeWallTextLayouts(params, dim);
    const mesh = getGenerateBin()(params, () => {});
    const vertices = Float32Array.from(mesh.vertices, (_, i) => {
      const at = i - (i % 3);
      return mesh.vertices[at + [0, 2, 1][i % 3]];
    });
    const faceAt = (u: number, z: number): number =>
      Math.max(...columnCrossings({ ...mesh, vertices }, u, z + dim.baseOffsetZ));
    const outer = dim.innerD / 2 + params.wallThickness;
    const smoothAt = (from: number, to: number, z: number): void => {
      const faces = Array.from({ length: 30 }, (_, i) =>
        faceAt(caption.centerU + caption.textW * (from + ((to - from) * (i + 0.37)) / 30), z)
      );
      expect(Math.max(...faces.map((y) => Math.abs(y - outer)))).toBeLessThan(0.01);
    };
    smoothAt(-0.5, 0.5, caption.centerZ + caption.textH / 2 + 0.7);
    smoothAt(-0.05, 0.05, caption.centerZ);

    const stats = await stl(params);
    expect(stats.boundaryEdges).toBe(0);
    expect(stats.nonManifoldEdges).toBe(0);
    expect(stats.volume).toBeLessThan((await stl({ ...params, wallTexture: undefined })).volume);
  });
});

describe('wallTextureCutters', () => {
  it('keeps clear of anything that stands out of a wall', () => {
    const params = bin('diamond');
    const dim = deriveDimensions(params, false);
    const smooth = getGenerateBin()(bin(null), () => {});
    const [x0, x1, z0, z1] = [5, 15, 10, 20].map((n, i) => (i < 2 ? n : n + dim.baseOffsetZ));
    const face = -(dim.innerD / 2 + params.wallThickness);
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
      i & 1 ? x1 : x0,
      i & 2 ? face : face - 2,
      i & 4 ? z1 : z0,
    ]);
    const sides = [0, 1, 3, 2, 4, 6, 7, 5, 0, 4, 5, 1, 2, 3, 7, 6, 0, 2, 6, 4, 1, 5, 7, 3];
    const first = smooth.vertices.length / 3;
    const block = [0, 4, 8, 12, 16, 20].flatMap((at) =>
      [0, 1, 2, 0, 2, 3].map((k) => first + sides[at + k])
    );
    const nearest = (extra: boolean): number => {
      const mesh = {
        positions: Float32Array.from([...smooth.vertices, ...(extra ? corners : [])]),
        indices: Uint32Array.from([...smooth.indices, ...(extra ? block : [])]),
      };
      const front = wallTextureCutters(mesh, { params, dim }).flatMap(({ points }) =>
        points.filter(([, y]) => y < face + 0.5)
      );
      return Math.min(
        ...front.map(([x, , z]) =>
          Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))
        )
      );
    };
    expect(nearest(false)).toBe(0);
    expect(nearest(true)).toBeGreaterThan(1.4);
  });
});

describe('textured walls of a custom shape', () => {
  it('has texture on each side that is on, the inner ones too', async () => {
    const cellMask: BinParams['cellMask'] = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
    };
    const l = { depth: 2, cellMask };
    const only = (side: 'right' | 'left'): BinParams['wallTexture'] => ({
      pattern: 'diamond',
      sides: { left: false, right: false, front: false, back: false, [side]: true },
    });
    const plain = (await stl(bin(null, l))).volume;
    const right = plain - (await stl({ ...bin(null, l), wallTexture: only('right') })).volume;
    const left = plain - (await stl({ ...bin(null, l), wallTexture: only('left') })).volume;
    expect(left).toBeGreaterThan(500);
    // Two short walls look to the right, with four rounded corners instead of two.
    expect(right / left).toBeGreaterThan(0.7);
    expect(right / left).toBeLessThan(1);
  });
});

describe('textured walls round an imported pocket', () => {
  it('has both in the preview and in the file', async () => {
    const solid = { style: 'solid', base: { ...DEFAULTS.base, solid: true } } as const;
    const withPocket = { ...solid, ...(await boxPocket()) };
    const cut = async (over: Partial<BinParams>): Promise<number> =>
      (await stl(bin(null, over))).volume - (await stl(bin('diamond', over))).volume;
    expect((await stl(bin('diamond', withPocket))).boundaryEdges).toBe(0);
    expect(await cut(withPocket)).toBeCloseTo(await cut(solid), 0);

    await prepareMeshImprints(bin(null, withPocket));
    const count = (p: TexturePattern | null): number =>
      getGenerateBin()(bin(p, withPocket), () => {}).triangleCount;
    expect(count('diamond')).toBeGreaterThan(count(null) + 1000);
  });
});

describe('split pieces with textured walls', () => {
  it('keeps each piece closed in STL and STEP', async () => {
    const params = bin('diamond');
    const none = [undefined, undefined, undefined] as const;
    const plain = await exportSplitBin(bin(null), [0], []);
    const mesh = await exportSplitBin(params, [0], []);
    const step = await exportSplitBin(params, [0], [], ...none, 'step');
    expect(mesh.pieces).toHaveLength(2);
    for (const [i, piece] of mesh.pieces.entries()) {
      const stats = analyze(piece.data, piece.label);
      expect(stats.boundaryEdges).toBe(0);
      expect(stats.nonManifoldEdges).toBe(0);
      expect(stats.volume).toBeLessThan(analyze(plain.pieces[i].data, 'plain').volume * 0.98);
      const exact = await stepSolid(step.pieces[i].data);
      expect(exact).toMatchObject({ solids: 1, valid: true });
      expect(Math.abs(exact.volume / stats.volume - 1)).toBeLessThan(0.002);
    }
  });

  it('shows the texture on every wall of each piece', () => {
    const count = (p: TexturePattern | null): number[] =>
      generateSplitPreview(bin(p), [0], []).pieces.map(({ indices }) => indices.length);
    const whole = (p: TexturePattern | null): number =>
      getGenerateBin()(bin(p), () => {}).indices.length;
    const plain = count(null);
    const added = count('diamond').map((n, i) => n - plain[i]);
    expect(added[0]).toBe(added[1]);
    // Only the squares on the seam are missing.
    expect(added[0] + added[1]).toBeGreaterThan((whole('diamond') - whole(null)) * 0.8);
  });
});
