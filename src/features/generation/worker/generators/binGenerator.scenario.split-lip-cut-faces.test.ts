// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { makeUniformLipCells } from '@/features/bin-designer/types/featureColors';
import { assemblyColorFrame } from '@/features/bin-designer/utils/colorFrame';
import { buildSplit3MFObjects } from '@/features/bin-designer/utils/binDownloadHelpers';
import type { BinParams } from '@/features/bin-designer/types';
import type { ThreeMFObject } from '@/shared/generation/export';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { isOk } from '@/core/result';
import {
  initBrepjs,
  getExportSplitBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const BODY = '#cccccc';
const LIP = '#ff0000';

const PARAMS: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 4,
  height: 3,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  featureColors: {
    ...DEFAULT_BIN_PARAMS.featureColors,
    enabled: true,
    body: BODY,
    lip: { corners: 1, bands: 1, cells: makeUniformLipCells(LIP) },
  },
};

const GRID_LIP_COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffff00'];

const GRID_PARAMS: BinParams = {
  ...PARAMS,
  featureColors: {
    ...PARAMS.featureColors,
    lip: {
      corners: 4,
      bands: 2,
      cells: {
        ...makeUniformLipCells(LIP),
        'lip:frontLeft:0': GRID_LIP_COLORS[0],
        'lip:frontLeft:1': GRID_LIP_COLORS[1],
        'lip:frontRight:0': GRID_LIP_COLORS[2],
        'lip:frontRight:1': GRID_LIP_COLORS[3],
        'lip:backLeft:0': GRID_LIP_COLORS[1],
        'lip:backLeft:1': GRID_LIP_COLORS[0],
        'lip:backRight:0': GRID_LIP_COLORS[3],
        'lip:backRight:1': GRID_LIP_COLORS[2],
      },
    },
  },
};

const CONNECTOR_CASES = [
  ['without connectors', { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false }],
  ['with connectors', { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: true }],
] as const;

function seamColors(object: ThreeMFObject, floorZ: number) {
  const config = object.colorConfig;
  if (!config) throw new Error(`${object.name} has no colors`);
  const v = object.vertices;
  const above: string[] = [];
  const below: string[] = [];
  config.triangleMaterialIndices.forEach((m, t) => {
    const ys = [v[t * 9 + 1], v[t * 9 + 4], v[t * 9 + 7]];
    if (!ys.every((y) => Math.abs(y - 0.1) < 0.2)) return;
    const cz = (v[t * 9 + 2] + v[t * 9 + 5] + v[t * 9 + 8]) / 3;
    const color = config.materials[m].color.toLowerCase();
    if (cz > floorZ) above.push(color);
    else if (cz < floorZ - 2) below.push(color);
  });
  return { above, below };
}

function openEdgeCount(vertices: Float32Array): number {
  const QUANTIZE = 1e4;
  const key = (b: number): string =>
    `${Math.round(vertices[b] * QUANTIZE)},${Math.round(vertices[b + 1] * QUANTIZE)},${Math.round(vertices[b + 2] * QUANTIZE)}`;
  const edges = new Map<string, number>();
  for (let t = 0; t < vertices.length; t += 9) {
    const k = [key(t), key(t + 3), key(t + 6)];
    if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue;
    for (let e = 0; e < 3; e++) {
      const a = k[e];
      const b = k[(e + 1) % 3];
      const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const count of edges.values()) if (count === 1) open++;
  return open;
}

function expectNoNewOpenEdges(
  on: readonly ThreeMFObject[],
  off: readonly ThreeMFObject[],
  connectors: boolean
): void {
  expect(on.map((o) => o.name)).toEqual(off.map((o) => o.name));
  on.forEach((object, i) => {
    const before = openEdgeCount(off[i].vertices);
    if (!connectors) expect(before, `${object.name} open edges with the option off`).toBe(0);
    expect(openEdgeCount(object.vertices), `${object.name} open edges`).toBe(before);
  });
}

async function exportBoth(params: BinParams, cfg: (typeof CONNECTOR_CASES)[number][1]) {
  const exported = await getExportSplitBin()(params, [], [0], 0.01, 5, cfg);
  expect(exported.pieces).toHaveLength(2);
  const binPieces = exported.pieces.map((p) => ({
    data: p.data,
    label: p.label,
    faceGroups: p.faceGroups,
  }));
  const frame = assemblyColorFrame(
    binPieces.map((p) => {
      const parsed = parseSTLBinary(p.data);
      if (!isOk(parsed)) throw new Error('STL parse failed');
      return { vertices: parsed.value.vertices, faceGroups: p.faceGroups ?? [] };
    }),
    params.featureColors
  );
  const floorZ = frame.lipGeom?.floorZ ?? Number.NaN;
  expect(Number.isFinite(floorZ)).toBe(true);
  const on = buildSplit3MFObjects({ binPieces, companionPieces: [] }, params, {
    extendLipColorAcrossCuts: true,
  });
  const off = buildSplit3MFObjects({ binPieces, companionPieces: [] }, params);
  return { on, off, floorZ };
}

describe('split lip color across cut faces (real kernel)', () => {
  it.each(CONNECTOR_CASES)(
    'paints the lip band of each seam face in the lip color (%s)',
    async (_, cfg) => {
      const { on, off, floorZ } = await exportBoth(PARAMS, cfg);

      for (const object of on) {
        const { above, below } = seamColors(object, floorZ);
        expect(above.length, `${object.name} seam band`).toBeGreaterThan(0);
        expect(new Set(above), `${object.name} seam band`).toEqual(new Set([LIP]));
        expect(below.length, `${object.name} seam below band`).toBeGreaterThan(0);
        expect(new Set(below), `${object.name} seam below band`).toEqual(new Set([BODY]));
      }
      for (const object of off) {
        expect(new Set(seamColors(object, floorZ).above)).toEqual(new Set([BODY]));
      }
      expectNoNewOpenEdges(on, off, cfg.enabled);
    },
    120000
  );

  it.each(CONNECTOR_CASES)(
    'keeps the exported pieces closed with a lip of several corner and band colors (%s)',
    async (_, cfg) => {
      const { on, off, floorZ } = await exportBoth(GRID_PARAMS, cfg);

      for (const object of on) {
        const { above, below } = seamColors(object, floorZ);
        expect(above.length, `${object.name} seam band`).toBeGreaterThan(0);
        for (const color of above) expect(GRID_LIP_COLORS).toContain(color);
        expect(new Set(below), `${object.name} seam below band`).toEqual(new Set([BODY]));
      }
      expectNoNewOpenEdges(on, off, cfg.enabled);
    },
    120000
  );
});
