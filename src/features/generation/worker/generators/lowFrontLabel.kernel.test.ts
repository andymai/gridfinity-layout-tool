// @vitest-environment node
/**
 * Label slots in a low front. A slot that opens on the wrong face, or that the
 * front's own cut removes, still gives a watertight bin with the correct box, so
 * these tests measure the solid at the slot, in front of it and behind it.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { BinParams, LowFrontConfig, LowFrontSide } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { initTestKernel } from '@/test/initTestKernel';
import { deriveDimensions } from './pipeline/context';
import { planLowFrontSeats } from './labelPlateGenerator';
import {
  assertWatertight,
  meshTopologyStats,
  verticalSolidSpans,
} from './__kernel-tests__/meshAssertions';

let generateBin: (params: BinParams, onProgress: undefined, forExport: boolean) => MeshData;

beforeAll(async () => {
  await initTestKernel();
  generateBin = (await import('./binOrchestrator')).generateBin;
}, 60000);

const WIDE = { plates: 'wide' } as const;
const CELLS = { plates: 'cells' } as const;

const bin = (over: Partial<BinParams> = {}, front: Partial<LowFrontConfig> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 3,
  height: 6,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lowFront: { side: 'front', heightMm: 13, angleDeg: 45, label: WIDE, ...front },
  ...over,
});

function measured(params: BinParams) {
  const plan = resolveLowFront(params);
  const { joint, plates, block } = planLowFrontLabel(params);
  if (!plan || !joint) throw new Error('expected a labelled low front');
  const mesh = generateBin(params, undefined, true);
  const dim = deriveDimensions(params, false);
  /** Solid spans over the point `d` in from the low outer face and `u` along it, from the body's underside. */
  const spans = (d: number, u: number): (readonly [number, number])[] => {
    const inward = plan.spanMm / 2 - d;
    const at: Record<LowFrontSide, readonly [number, number]> = {
      front: [u, -inward],
      back: [u, inward],
      left: [-inward, u],
      right: [inward, u],
    };
    const [x, y] = at[plan.side];
    return verticalSolidSpans(mesh, x + dim.innerOffsetX, y + dim.innerOffsetY).map(
      ([from, to]) => [from - dim.baseOffsetZ, to - dim.baseOffsetZ] as const
    );
  };
  const topAt = (d: number, u: number): number => Math.max(...spans(d, u).map(([, to]) => to));
  return { params, plan, joint, plates, block, mesh, dim, spans, topAt };
}

describe.each<[string, BinParams]>([
  ['one wide plate', bin()],
  ['a plate on each cell', bin({ width: 3 }, { label: CELLS })],
  ['a low back wall', bin({}, { side: 'back' })],
  ['a low left wall', bin({}, { side: 'left', label: CELLS })],
  ['a low right wall', bin({}, { side: 'right' })],
  ['an 8 mm wall', bin({ depth: 4, height: 7, wallThickness: 8 })],
  ['a tall front', bin({ height: 9 }, { heightMm: 30 })],
  ['an open floor', bin({ base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } })],
  [
    'an uneven overhang',
    bin({ overhang: { enabled: true, left: 6, right: 0, front: 4, back: 0 } }, { label: CELLS }),
  ],
])('%s', (_name, params) => {
  let at: ReturnType<typeof measured>;
  beforeAll(() => {
    at = measured(params);
  }, 60000);

  it('is one closed solid', () => {
    assertWatertight(at.mesh);
    expect(meshTopologyStats(at.mesh).nonManifoldEdges).toBe(0);
  });

  it('is open from above down to the underside of each plate', () => {
    const middle = at.joint.frameMm + at.joint.slotThicknessMm / 2;
    for (const { offset } of at.plates) {
      expect(at.topAt(middle, offset + 0.37)).toBeCloseTo(at.joint.floorZ, 1);
    }
  });

  it('shows each plate through the frame, and holds its two ends', () => {
    const inFrame = at.joint.frameMm / 2;
    const held = (at.joint.windowWidthMm + at.joint.socketWidthMm) / 4;
    for (const { offset } of at.plates) {
      expect(at.topAt(inFrame, offset + 0.37)).toBeLessThan(at.joint.floorZ + 1.5);
      for (const end of [-held, held]) {
        expect(at.topAt(inFrame, offset + end)).toBeCloseTo(at.plan.sillZ, 1);
      }
    }
  });

  it('has a back behind each plate up to the top of the front', () => {
    const behind = at.joint.frameMm + at.joint.slotThicknessMm + 0.4;
    for (const { offset } of at.plates) {
      expect(at.topAt(behind, offset + 0.37)).toBeCloseTo(at.plan.sillZ, 1);
    }
  });

  it('seats the preview plates in the slots', () => {
    const seats = planLowFrontSeats(at.params, at.dim);
    expect(seats.map((s) => s.plateWidthU)).toEqual(at.plates.map((p) => p.widthU));
    const alongX = at.plan.side === 'front' || at.plan.side === 'back';
    seats.forEach((seat, i) => {
      expect(alongX ? seat.x : seat.y).toBeCloseTo(at.plates[i].offset, 5);
      expect(seat.z + 5.5).toBeLessThanOrEqual(at.plan.sillZ + 0.01);
    });
  });
});

describe('the block behind the plates', () => {
  it('stands on the floor of a short front, with no gap to catch parts', () => {
    const { plan, joint, block, spans } = measured(bin());
    const d = joint.frameMm + joint.slotThicknessMm + 0.4;
    expect(block?.innerZ).toBe(block?.wallZ);
    expect(spans(d, 0.37)).toHaveLength(1);
    expect(spans(d, plan.widthMm / 2 - 6)).toHaveLength(1);
  });

  it('slopes at 45 degrees under a tall front, so it prints without support', () => {
    const { block } = measured(bin({ height: 9 }, { heightMm: 30 }));
    if (!block) throw new Error('expected a block');
    expect(block.innerZ - block.wallZ).toBeCloseTo(block.depthMm, 5);
  });

  it('is absent from a wall that is thick enough by itself', () => {
    expect(measured(bin({ wallThickness: 4 })).block).toBeNull();
  });
});
