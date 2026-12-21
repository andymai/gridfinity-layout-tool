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

describe('split lip color across cut faces (real kernel)', () => {
  it.each([
    ['without connectors', { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false }],
    ['with connectors', { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: true }],
  ])(
    'paints the lip band of each seam face in the lip color (%s)',
    async (_, cfg) => {
      const exported = await getExportSplitBin()(PARAMS, [], [0], 0.01, 5, cfg);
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
        PARAMS.featureColors
      );
      const floorZ = frame.lipGeom?.floorZ ?? Number.NaN;
      expect(Number.isFinite(floorZ)).toBe(true);

      const on = buildSplit3MFObjects({ binPieces, companionPieces: [] }, PARAMS, {
        extendLipColorAcrossCuts: true,
      });
      const off = buildSplit3MFObjects({ binPieces, companionPieces: [] }, PARAMS);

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
    },
    120000
  );
});
