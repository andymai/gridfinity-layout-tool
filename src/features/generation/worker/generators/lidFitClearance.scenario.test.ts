// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  boundingBox,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, LidAttachment } from '@/features/bin-designer/types';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { resolveLidInputs } from '@/shared/utils/lidInputs';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

function makeParams(attachment: LidAttachment, mateClearanceMm: number): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 2,
    height: 6,
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      enabled: true,
      relieveInterior: false,
      attachment,
      mateClearanceMm,
    },
  };
}

function maxXAtZ(vertices: ArrayLike<number>, z: number): number {
  let maxX = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    if (Math.abs(vertices[i + 2] - z) > 0.01) continue;
    maxX = Math.max(maxX, vertices[i]);
  }
  return maxX;
}

function plugFaceZ(params: BinParams): number {
  const { anchorZ, mateRelief } = resolveLidInputs(params);
  return anchorZ + mateRelief * Math.SQRT2 - (GRIDFINITY_SPEC.LIP_BIG_TAPER + mateRelief);
}

describe('lid fit clearance', () => {
  it.each<LidAttachment>(['magnetic', 'hinge'])(
    'shrinks the %s lid plug by the clearance and keeps its outside',
    async (attachment) => {
      const { generateLid } =
        await import('@/features/generation/worker/generators/lidOrchestrator');
      const tightParams = makeParams(attachment, 0);
      const looseParams = makeParams(attachment, 0.3);
      const tight = generateLid(tightParams);
      const loose = generateLid(looseParams);
      expect(tight).not.toBeNull();
      expect(loose).not.toBeNull();
      if (!tight || !loose) return;
      assertStructurallyValid(loose, `${attachment} lid at 0.30 mm`);

      const t = boundingBox(tight.vertices);
      const l = boundingBox(loose.vertices);
      expect(l.minX).toBeCloseTo(t.minX, 3);
      expect(l.maxX).toBeCloseTo(t.maxX, 3);
      expect(l.minY).toBeCloseTo(t.minY, 3);
      expect(l.maxY).toBeCloseTo(t.maxY, 3);
      expect(l.maxZ).toBeCloseTo(t.maxZ, 3);

      expect(resolveLidInputs(looseParams).mateRelief).toBeCloseTo(
        resolveLidInputs(tightParams).mateRelief + 0.3,
        6
      );
      const tightPlug = maxXAtZ(tight.vertices, plugFaceZ(tightParams));
      const loosePlug = maxXAtZ(loose.vertices, plugFaceZ(looseParams));
      expect(Number.isFinite(tightPlug)).toBe(true);
      expect(Number.isFinite(loosePlug)).toBe(true);
      expect(tightPlug - loosePlug).toBeCloseTo(0.3, 3);
    },
    120_000
  );
});
