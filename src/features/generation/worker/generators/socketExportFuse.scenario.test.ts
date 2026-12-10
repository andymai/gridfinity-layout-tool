// @vitest-environment node
/**
 * The export solid against the plain fuse of the same body and socket. The
 * export fuse cuts the floor and glues the feet on, and glue mode returns
 * crossing faces unjoined, so each solid is cut by the other: a lost or
 * shifted foot leaves far more than the tolerance.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { cut, fuse, getBounds, getFaces, getSolids, measureVolume, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { SOCKET_SCENARIO_BINS } from './__kernel-tests__/socketScenarioBins';
import { DEFAULT_PIPELINE } from './binOrchestrator';
import { createInitialContext, runPipeline } from './pipeline';
import { tessellateStage } from './pipeline/stages/tessellateStage';
import { clearAllCaches, getLastExportShellCount, getLastSolid } from './shapeCache';
import type { BinParams } from '@/shared/types/bin';

const MAX_DIFFERENCE_MM3 = 1e-3;

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

beforeEach(() => {
  clearAllCaches();
});

function differenceVolume(a: Shape3D, b: Shape3D): number {
  const rest = unwrap(cut(a as ValidSolid, b as ValidSolid));
  try {
    return getSolids(rest).length === 0 ? 0 : unwrap(measureVolume(rest));
  } finally {
    if (rest !== a) rest.delete();
  }
}

/** Today's plain fuse of the body and socket that the export stage receives. */
function plainFuse(params: BinParams): Shape3D {
  const stages = DEFAULT_PIPELINE.slice(0, DEFAULT_PIPELINE.indexOf(tessellateStage));
  const ctx = runPipeline(stages, createInitialContext(params, undefined, true));
  const { solid: body, deferredSolid: socket } = ctx;
  if (!body || !socket) throw new Error('expected a body and a deferred socket');
  try {
    return unwrap(fuse(body, socket));
  } finally {
    body.delete();
    socket.delete();
  }
}

describe('export fuse of the socket into the body', () => {
  for (const { name, params } of SOCKET_SCENARIO_BINS) {
    it(`${name}: one shell, same solid as the plain fuse`, () => {
      const reference = plainFuse(params);
      try {
        getGenerateBin()(params, undefined, true);
        expect(getLastExportShellCount()).toBe(1);
        const exported = getLastSolid();
        if (!exported) throw new Error('export left no solid');
        expect(unwrap(measureVolume(exported))).toBeGreaterThan(0);
        expect(differenceVolume(exported, reference)).toBeLessThanOrEqual(MAX_DIFFERENCE_MM3);
        expect(differenceVolume(reference, exported)).toBeLessThanOrEqual(MAX_DIFFERENCE_MM3);
      } finally {
        reference.delete();
        // The exported solid is owned by the shape cache.
      }
    });
  }

  // One floor face around every foot meshes in time that grows far faster
  // than the foot count.
  it('3x3 magnet: the floor between the feet is cut into pieces no wider than a cell', () => {
    const params = SOCKET_SCENARIO_BINS[1].params;
    const floorZ = createInitialContext(params, undefined, true).dimensions.baseOffsetZ;
    getGenerateBin()(params, undefined, true);
    const exported = getLastSolid();
    if (!exported) throw new Error('export left no solid');
    const spans = getFaces(exported)
      .map((face) => getBounds(face))
      .filter((b) => Math.abs(b.zMin - floorZ) < 1e-6 && Math.abs(b.zMax - floorZ) < 1e-6)
      .map((b) => Math.max(b.xMax - b.xMin, b.yMax - b.yMin));
    expect(spans.length).toBeGreaterThan(0);
    expect(Math.max(...spans)).toBeLessThanOrEqual(params.gridUnitMm + 1e-3);
  });
});
