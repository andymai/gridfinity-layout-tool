// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getSolids, importSTEP, isValid, measureVolume, unwrap } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { DEFAULT_LID_SLIDE_CONFIG } from '@/shared/types/bin';
import type { BinParams, LidConfig } from '@/shared/types/bin';
import { textureStepMb, withoutTexture } from '@/features/bin-designer/utils/stepTexture';
import { TEXTURE_BORDER_MM } from '@/shared/utils/floorTexturePlan';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { resolveLidTexture } from '@/shared/utils/lidTexturePlan';
import type { LidMeshData } from '../../bridge/types';
import * as manifoldRuntime from '../manifoldRuntime';
import { analyze } from './__kernel-tests__/exportIntegrityRunner';
import { initMeshEngine } from './__kernel-tests__/meshEngine';
import { columnCrossings } from './__kernel-tests__/meshAssertions';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { exportCombinedPieces } from './combinedExport';
import { FeatureTag } from './featureTags';
import { exportLid, exportLidPieces, generateLid } from './lidOrchestrator';
import { lidTextBox } from './lidTextBuilder';

const DEFAULTS = DEFAULT_BIN_PARAMS;
const PATTERNS = ['diamond', 'ribs'] as const;

function bin(over: Partial<LidConfig> = {}, rest: Partial<BinParams> = {}): BinParams {
  const lid: LidConfig = {
    ...DEFAULTS.lid,
    enabled: true,
    stackableTop: false,
    topThicknessMm: 2,
    texture: { pattern: 'diamond' },
    ...over,
  };
  return { ...DEFAULTS, width: 2, depth: 1, height: 4, ...rest, lid };
}

async function stl(params: BinParams) {
  const lid = await exportLid(params, 'stl');
  if (!lid) throw new Error('expected a lid');
  return analyze(lid.data, 'lid');
}

async function stepSolids(data: ArrayBuffer) {
  const shape = unwrap(await importSTEP(new Blob([data])));
  return {
    solids: getSolids(shape).length,
    valid: isValid(shape),
    volume: unwrap(measureVolume(shape as Parameters<typeof measureVolume>[0])),
  };
}

function preview(params: BinParams): LidMeshData {
  const lid = generateLid(params);
  if (!lid) throw new Error('expected a lid');
  return lid;
}

/** The highest surface of the lid above a point. */
const topAt = (lid: LidMeshData, x: number, y: number): number =>
  Math.max(...columnCrossings(lid, x, y));

/** How far the top goes down below its flat face, over a grid of points in a rectangle. */
function depths(lid: LidMeshData, [x0, x1]: readonly number[], [y0, y1]: readonly number[]) {
  const points = Array.from({ length: 400 }, (_, i) => [
    x0 + ((x1 - x0) * ((i % 20) + 0.513)) / 20,
    y0 + ((y1 - y0) * (Math.floor(i / 20) + 0.487)) / 20,
  ]);
  return points.map(([x, y]) => -topAt(lid, x, y)).filter(Number.isFinite);
}

const FINE = { pattern: 'diamond', scale: 0 } as const;
const CORNER_CAPTION: BinParams['surfaceText'] = {
  lidText: 'M3',
  lidStyle: { mode: 'flat', anchor: 'top-left', sizeMode: 'fixed', fixedSize: 8 },
};

/** The rectangle round the letters. */
function textBounds({ vertices, indices, faceGroups = [] }: LidMeshData) {
  const letters = faceGroups
    .filter(({ tag }) => tag === FeatureTag.TEXT)
    .flatMap(({ start, count }) => [...indices.slice(start, start + count)]);
  const span = (axis: 0 | 1): [number, number] => {
    const values = letters.map((i) => vertices[3 * i + axis]);
    return [Math.min(...values), Math.max(...values)];
  };
  return { x: span(0), y: span(1) };
}

beforeAll(async () => {
  await initBrepjs();
  await initMeshEngine();
  await loadTestFonts();
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the top of a textured lid', () => {
  it.each(PATTERNS)('goes down as far as the %s texture is deep, and never stands up', (p) => {
    const params = bin({ texture: { pattern: p } });
    const lid = preview(params);
    const deep = resolveLidTexture(params)?.depthMm ?? 0;
    const inside = depths(lid, [-15, 15], [-12, 12]);
    expect(Math.min(...inside)).toBeCloseTo(0, 2);
    expect(Math.max(...inside)).toBeLessThanOrEqual(deep + 0.01);
    expect(Math.max(...inside)).toBeGreaterThan(0.75 * deep);
    expect(Math.max(...depths(lid, [-41, 41], [19.4, 20.6]))).toBeLessThan(0.01);
  });

  it('stays smooth in the box of a caption', () => {
    const surfaceText = { lidText: 'M3' };
    const plain = preview(bin({ texture: undefined }, { surfaceText }));
    const lid = preview(bin({}, { surfaceText }));
    const grid = Array.from({ length: 1600 }, (_, i) => [
      -40 + ((i % 40) + 0.5) * 2,
      -19 + (Math.floor(i / 40) + 0.5) * 0.95,
    ]);
    const engraved = grid.filter(([x, y]) => topAt(plain, x, y) < -0.05);
    expect(engraved.length).toBeGreaterThan(3);
    for (const [x, y] of engraved) {
      expect(topAt(lid, x, y)).toBeCloseTo(topAt(plain, x, y), 3);
    }
  });

  it.each<[string, BinParams]>([
    ...([0, 90, 180, 270] as const).map((lidTextRotation): [string, BinParams] => [
      `a corner caption turned ${lidTextRotation} degrees`,
      bin({ texture: FINE }, { depth: 2, surfaceText: { ...CORNER_CAPTION, lidTextRotation } }),
    ]),
    [
      'a sliding lid',
      bin(
        { attachment: 'slide', slide: DEFAULT_LID_SLIDE_CONFIG, texture: FINE },
        { depth: 2, surfaceText: { lidText: 'M3', lidStyle: { mode: 'flat' } } }
      ),
    ],
    [
      'a lid that reaches out on one side',
      bin(
        { texture: FINE },
        { overhang: { left: 0, right: 8, front: 0, back: 0 }, surfaceText: CORNER_CAPTION }
      ),
    ],
  ])('leaves the same smooth border on each side of the text on %s', (_name, params) => {
    const lid = preview(params);
    const { x, y } = textBounds(lid);
    const box = lidTextBox(resolveLidInputs(params));
    expect(box?.x0).toBeCloseTo(x[0], 1);
    expect(box?.x1).toBeCloseTo(x[1], 1);
    expect(box?.y0).toBeCloseTo(y[0], 1);
    expect(box?.y1).toBeCloseTo(y[1], 1);
    const near = TEXTURE_BORDER_MM - 0.15;
    const rings = [
      depths(lid, [x[0] - near, x[0] - 0.05], y),
      depths(lid, [x[1] + 0.05, x[1] + near], y),
      depths(lid, x, [y[0] - near, y[0] - 0.05]),
      depths(lid, x, [y[1] + 0.05, y[1] + near]),
    ];
    expect(rings.map((ring) => Math.max(...ring) < 0.01)).toEqual([true, true, true, true]);
  });

  it('is the lid that it was when the plate is too thin', () => {
    const [thin, smooth] = [{}, { texture: undefined }].map((over) =>
      preview(bin({ topThicknessMm: 0.8, ...over }))
    );
    expect(thin.triangleCount).toBe(smooth.triangleCount);
  });
});

describe('the files of a textured lid', () => {
  it.each<[string, BinParams]>([
    ['diamonds', bin()],
    ['fine diamonds', bin({ texture: { pattern: 'diamond', scale: 0 } })],
    ['ribs', bin({ texture: { pattern: 'ribs' } })],
    ['straight ribs', bin({ texture: { pattern: 'ribs', straightEdges: true } })],
    ['a lip on top', bin({ stackableTop: true, stackLipOnly: true })],
    ['a tray', bin({ tray: { enabled: true, depthMm: 4, wallMm: 2 } })],
    [
      'a sliding lid',
      bin({ attachment: 'slide', slide: DEFAULT_LID_SLIDE_CONFIG }, { width: 2, depth: 2 }),
    ],
  ])('are closed, and have the same volume in both kernels, with %s', async (_name, params) => {
    const plain = await stl(withoutTexture(params));
    const mesh = await stl(params);
    expect(mesh).toMatchObject({ boundaryEdges: 0, nonManifoldEdges: 0 });
    expect(mesh.volume).toBeLessThan(plain.volume * 0.99);
    const step = await stepSolids((await exportLid(params, 'step'))?.data ?? new ArrayBuffer(0));
    expect(step).toMatchObject({ solids: 1, valid: true });
    expect(Math.abs(step.volume / mesh.volume - 1)).toBeLessThan(0.001);
  });

  it('has the same texture without the mesh engine', async () => {
    const joined = await stl(bin());
    vi.spyOn(manifoldRuntime, 'getManifoldModule').mockRejectedValue(new Error('no engine'));
    vi.spyOn(manifoldRuntime, 'getLoadedManifoldModule').mockReturnValue(null);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const exact = await stl(bin());
    expect(exact).toMatchObject({ boundaryEdges: 0, nonManifoldEdges: 0 });
    expect(Math.abs(exact.volume / joined.volume - 1)).toBeLessThan(0.001);
  });

  it('covers each part of a lid that is split for the bed', async () => {
    const params = bin({ texture: { pattern: 'ribs' } }, { width: 4 });
    const fit = { printBed: { widthMm: 120, depthMm: 120 } };
    const split = async (p: BinParams) =>
      (await exportLidPieces(p, 'stl', undefined, undefined, fit)).pieces.map(({ data, label }) =>
        analyze(data, label)
      );
    const [parts, smooth] = [await split(params), await split(withoutTexture(params))];
    expect(parts.length).toBeGreaterThan(1);
    expect(parts).toHaveLength(smooth.length);
    parts.forEach((part, i) => {
      expect(part).toMatchObject({ boundaryEdges: 0, nonManifoldEdges: 0 });
      expect(part.volume).toBeLessThan(smooth[i].volume * 0.99);
    });
  });

  it('is in the STEP assembly of the bin and its lid', async () => {
    const assembly = async (params: BinParams) => {
      const { pieces } = await exportCombinedPieces({
        params,
        format: 'step',
        separatePieces: false,
      });
      return stepSolids(pieces[0].data);
    };
    const params = bin({ texture: { pattern: 'ribs' } }, { width: 1 });
    const [textured, smooth] = [await assembly(params), await assembly(withoutTexture(params))];
    expect(textured).toMatchObject({ solids: 2, valid: true });
    expect(textured.volume).toBeLessThan(smooth.volume);
  });
});

describe('the STEP size of a textured lid', () => {
  it.each<[string, BinParams]>([
    ['diamonds', bin()],
    ['ribs', bin({ texture: { pattern: 'ribs' } })],
    ['straight ribs', bin({ texture: { pattern: 'ribs', straightEdges: true } })],
  ])('is within 30%% of what %s add to the file', async (_name, params) => {
    const size = async (p: BinParams) => ((await exportLid(p, 'step'))?.data.byteLength ?? 0) / 1e6;
    const added = (await size(params)) - (await size(withoutTexture(params)));
    const priced = textureStepMb(params) ?? 0;
    expect(priced / added).toBeGreaterThan(0.75);
    expect(priced / added).toBeLessThan(1.3);
  });
});
