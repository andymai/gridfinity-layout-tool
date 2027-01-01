// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  binLipTopZ,
  lidSeatedZOffset,
  worstSeatInterference,
} from '@/features/generation/worker/generators/__kernel-tests__/lidSeating';
import {
  assertWatertight,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { fitTestBandTopZ } from '@/features/generation/worker/generators/fitTestSlice';
import {
  retentionMagnetInset,
  retentionSeatPlanes,
} from '@/features/generation/worker/generators/retentionMagnetGeometry';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_LID_HINGE_CONFIG } from '@/shared/types/bin';
import type { BinParams, LidConfig } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

beforeAll(async () => {
  await initBrepjs();
}, 180_000);

const LIDS: Record<string, Partial<LidConfig>> = {
  magnetic: { attachment: 'magnetic' },
  hinged: {
    attachment: 'hinge',
    hinge: { ...DEFAULT_LID_HINGE_CONFIG, side: 'back', catchMode: 'magnets' },
  },
};

const DEPTH_AND_UNIT = [
  [5, 5],
  [3.5, 4],
  [5.5, 6],
  [2.5, 3],
] as const;

const CASES = Object.keys(LIDS).flatMap((lid) =>
  DEPTH_AND_UNIT.map(([depth, unit]) => ({ lid, depth, unit }))
);

function solidBin(lid: string, depth: number, heightUnitMm: number): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 8,
    heightUnitMm,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: true },
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      ...LIDS[lid],
      enabled: true,
      retentionMagnet: { diameter: 6.5, clearance: 0.5, depth, edgeMagnets: 0 },
    },
  };
}

function topAt(mesh: MeshData, x: number, y: number): number {
  const top = columnCrossings(mesh, x, y).at(-1);
  if (top === undefined) throw new Error(`no surface at ${x}, ${y}`);
  return top;
}

describe('the lid magnet pockets of a solid bin', () => {
  it.each(CASES)(
    'stay open under a $lid lid with $depth mm magnets and a $unit mm unit',
    async ({ lid, depth, unit }) => {
      const { generateLid } =
        await import('@/features/generation/worker/generators/lidOrchestrator');
      const params = solidBin(lid, depth, unit);
      const padTop = retentionSeatPlanes(params, binLipTopZ(params)).binFaceZ;
      const at = params.gridUnitMm - retentionMagnetInset(6.5, 0.5);
      const exported = getGenerateBin()(params, undefined, true);
      const preview = getGenerateBin()(params);
      assertWatertight(exported, 'exported bin');

      for (const bin of [exported, preview]) {
        expect(topAt(bin, 0.3, 0.7)).toBeCloseTo(padTop, 3);
        for (const x of [-at, at]) {
          for (let turn = 0; turn < 12; turn++) {
            const angle = (turn / 12) * 2 * Math.PI + 0.1;
            const probe = (r: number) =>
              topAt(bin, x + r * Math.cos(angle), -at + r * Math.sin(angle));
            expect(probe(3)).toBeCloseTo(padTop - depth, 3);
            expect(probe(3.6)).toBeCloseTo(padTop, 3);
          }
        }
      }
      expect(fitTestBandTopZ(params)).toBeCloseTo(padTop, 6);

      const lidMesh = generateLid(params);
      if (!lidMesh) throw new Error('expected the lid to build');
      const overlap = (bin: MeshData) =>
        worstSeatInterference(bin, lidMesh, lidSeatedZOffset(params), 2).mm;
      const hollow = getGenerateBin()(
        { ...params, style: 'standard', base: { ...params.base, solid: false } },
        undefined,
        true
      );
      expect(overlap(exported)).toBeLessThan(overlap(hollow) + 0.05);
    },
    120_000
  );
});
