// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import type { Shape3D } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import {
  calculateSlotPositions,
  getDividerLockPlan,
  getEffectiveSlotDimensions,
} from '@/shared/utils/slotMath';
import { resolveDividerFilletSeat } from '@/shared/utils/slottedFillet';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  LIP_HEIGHT,
  LIP_TAPER_WIDTH,
} from '@/features/generation/worker/generators/generatorConstants';
import type { BinDimensions } from '@/features/generation/worker/generators/pipeline/types';

const COLLAR = 12;
const INSET = 0.05;
const PAST_LIP = 2;

interface SlotEnd {
  readonly axis: 'x' | 'y';
  readonly side: -1 | 1;
  readonly cross: number;
}

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

function collared(wallThickness: number, stackingLip: boolean, more: Partial<BinParams> = {}) {
  return buildParams({
    width: 2,
    depth: 2,
    height: 4,
    style: 'slotted',
    wallThickness,
    extraWallHeightMm: COLLAR,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
    slotConfig: {
      ...DEFAULT_BIN_PARAMS.slotConfig,
      x: { enabled: true, pitch: 42 },
      y: { enabled: false, pitch: 42 },
    },
    ...more,
  });
}

async function buildBody(params: BinParams): Promise<{ bin: Shape3D; dim: BinDimensions }> {
  const { createInitialContext, runPipeline } =
    await import('@/features/generation/worker/generators/pipeline');
  const { shellStage } =
    await import('@/features/generation/worker/generators/pipeline/stages/shellStage');
  const { featuresStage } =
    await import('@/features/generation/worker/generators/pipeline/stages/featuresStage');
  const { booleanStage } =
    await import('@/features/generation/worker/generators/pipeline/stages/booleanStage');
  const ctx = runPipeline(
    [shellStage, featuresStage, booleanStage],
    createInitialContext(params, undefined, true)
  );
  if (!ctx.solid) throw new Error('no bin');
  return { bin: ctx.solid, dim: ctx.dimensions };
}

async function materialMm3(
  bin: Shape3D,
  size: [number, number, number],
  at: [number, number, number]
): Promise<number> {
  const { box, intersect, isErr, measureVolume, unwrap } = await import('brepjs');
  const probe = box(size[0], size[1], size[2], { at });
  try {
    const hit = intersect(bin, probe, { optimisation: 'none' });
    if (isErr(hit)) {
      if (hit.error.code === 'INTERSECT_NOT_3D') return 0;
      throw new Error(`${hit.error.code}: ${hit.error.message}`);
    }
    try {
      return unwrap(measureVolume(hit.value));
    } finally {
      hit.value.delete();
    }
  } finally {
    probe.delete();
  }
}

function pathProbe(params: BinParams, dim: BinDimensions, bin: Shape3D) {
  const { thickness, clearance } = params.dividerPieces;
  const { slotDepth } = getEffectiveSlotDimensions(params.wallThickness, thickness, clearance);
  const lock = getDividerLockPlan(thickness, clearance);
  const fillet = resolveDividerFilletSeat(params, dim);
  const topZ = dim.wallHeight + dim.collarHeight + (dim.hasLip ? LIP_HEIGHT : 0) + 0.1;
  const footZ = dim.floorThickness + (fillet?.channelRadius ?? 0) + INSET;
  const lockTopZ =
    dim.floorThickness -
    dim.dividerGrooveDepth +
    (fillet?.lockLift ?? 0) +
    lock.headHeight +
    lock.throatHeight +
    INSET;

  const column = (end: SlotEnd, width: number, fromZ: number): Promise<number> => {
    const length = slotDepth - INSET + PAST_LIP;
    const halfSpan = (end.axis === 'x' ? dim.innerW : dim.innerD) / 2;
    const along = end.side * (halfSpan + slotDepth - INSET - length / 2);
    const z = (fromZ + topZ) / 2;
    const height = topZ - fromZ;
    return end.axis === 'x'
      ? materialMm3(bin, [length, width, height], [along, end.cross, z])
      : materialMm3(bin, [width, length, height], [end.cross, along, z]);
  };
  return {
    throat: (end: SlotEnd) => column(end, lock.throatWidth - 2 * INSET, footZ),
    aboveLock: (end: SlotEnd) => column(end, thickness, lockTopZ),
    wholeSlot: (end: SlotEnd) => column(end, thickness, footZ),
  };
}

function evenEnds(params: BinParams, dim: BinDimensions): SlotEnd[] {
  const lipOverhang = dim.hasLip ? Math.max(0, LIP_TAPER_WIDTH - params.wallThickness) : 0;
  return calculateSlotPositions(dim.innerD, params.slotConfig.x.pitch, lipOverhang).flatMap(
    (cross): SlotEnd[] => [
      { axis: 'x', side: -1, cross },
      { axis: 'x', side: 1, cross },
    ]
  );
}

async function expectOpen(params: BinParams, ends?: readonly SlotEnd[]): Promise<void> {
  const { bin, dim } = await buildBody(params);
  try {
    const probe = pathProbe(params, dim, bin);
    const slots = ends ?? evenEnds(params, dim);
    expect(slots.length).toBeGreaterThan(0);
    for (const end of slots) {
      const at = `${end.axis}${end.side} at ${end.cross}`;
      expect(await probe.throat(end), at).toBeCloseTo(0, 3);
      expect(await probe.aboveLock(end), at).toBeCloseTo(0, 3);
      expect(await probe.throat({ ...end, cross: end.cross + 10 }), at).toBeGreaterThan(5);
    }
  } finally {
    bin.delete();
  }
}

describe('divider slots in a bin with extra wall height', () => {
  for (const stackingLip of [true, false]) {
    const lip = stackingLip ? 'with a stacking lip' : 'without a stacking lip';
    for (const wall of [1.2, 2, 3]) {
      it(`are open from the rim to the floor on a ${wall} mm wall ${lip}`, async () => {
        await expectOpen(collared(wall, stackingLip));
      }, 120_000);
    }

    it(`are open in a custom divider grid ${lip}`, async () => {
      const params = collared(1.2, stackingLip, {
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          layout: 'custom',
          customGrid: { cols: 2, rows: 2, cells: [0, 1, 2, 2] },
        },
      });
      await expectOpen(params, [
        { axis: 'x', side: -1, cross: 0 },
        { axis: 'x', side: 1, cross: 0 },
        { axis: 'y', side: -1, cross: 0 },
      ]);
    }, 120_000);

    it(`are open over an interior fillet ${lip}`, async () => {
      await expectOpen(collared(1.2, stackingLip, { interiorFilletMm: 2.5 }));
    }, 120_000);
  }

  it('get no catch above a divider that is too short for one', async () => {
    const params = collared(1.2, true, { height: 2, interiorFilletMm: 6 });
    const { bin, dim } = await buildBody(params);
    try {
      expect(resolveDividerFilletSeat(params, dim)?.lockLift).toBeGreaterThan(6);
      const probe = pathProbe(params, dim, bin);
      for (const end of evenEnds(params, dim)) {
        expect(await probe.wholeSlot(end)).toBeCloseTo(0, 3);
      }
    } finally {
      bin.delete();
    }
  }, 120_000);
});
