import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, LowFrontConfig } from '@/shared/types/bin';
import {
  lowFrontBlocker,
  lowFrontCorners,
  lowFrontHeightRange,
  lowFrontReachMm,
  lowFrontTabRoom,
  lowFrontTopZ,
  lowFrontWallBox,
  resolveLowFront,
} from './lowFrontPlan';
import type { LowFrontPlan } from './lowFrontPlan';

function bin(over: Partial<BinParams> = {}, front: Partial<LowFrontConfig> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 3,
    height: 7,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    lowFront: { side: 'front', heightMm: 13, angleDeg: 45, ...front },
    ...over,
  };
}

function planned(over: Partial<BinParams> = {}, front: Partial<LowFrontConfig> = {}): LowFrontPlan {
  const plan = resolveLowFront(bin(over, front));
  if (!plan) throw new Error('expected a low front');
  return plan;
}

describe('resolveLowFront', () => {
  it('is null for a bin with four full walls', () => {
    expect(resolveLowFront(DEFAULT_BIN_PARAMS)).toBeNull();
  });

  it('keeps the stored height and angle where the bin has room for them', () => {
    const plan = planned();
    expect(plan.heightMm).toBe(13);
    expect(plan.angleDeg).toBeCloseTo(45, 6);
    expect(plan.steepened).toBe(false);
    expect(plan.rimZ - plan.wallTopZ).toBeCloseTo(4.4, 6);
  });

  it('spans the bin across the low wall', () => {
    const front = planned();
    const left = planned({}, { side: 'left' });
    expect([front.widthMm, front.spanMm]).toEqual([
      expect.closeTo(83.5, 6),
      expect.closeTo(125.5, 6),
    ]);
    expect([left.widthMm, left.spanMm]).toEqual([
      expect.closeTo(125.5, 6),
      expect.closeTo(83.5, 6),
    ]);
  });

  it('makes the slope steeper in a shallow bin, so the far wall keeps its lip', () => {
    const plan = planned({ depth: 1 }, { angleDeg: 30 });
    expect(plan.steepened).toBe(true);
    expect(plan.angleDeg).toBeGreaterThan(30);
    expect(plan.spanMm - lowFrontCorners(plan).rim[0]).toBeCloseTo(10, 6);
  });

  it('leaves the far wall room for its label tab', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 14 };
    const plan = planned({ depth: 1, label }, { angleDeg: 30 });
    const room = plan.spanMm - lowFrontCorners(plan).rim[0];
    expect(room).toBeGreaterThan(DEFAULT_BIN_PARAMS.wallThickness + 14);
  });

  it('keeps the low wall below the top of a short bin', () => {
    const range = lowFrontHeightRange(bin({ height: 3 }));
    expect(planned({ height: 3 }, { heightMm: 100 }).heightMm).toBe(range?.max);
  });

  it.each<[string, Partial<BinParams>, string]>([
    ['a custom shape', { cellMask: { cols: 2, rows: 2, cells: [0, 1, 1, 1] } }, 'customShape'],
    ['a solid bin', { base: { ...DEFAULT_BIN_PARAMS.base, solid: true } }, 'solidBin'],
    ['a spacer', { base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } }, 'noWalls'],
    ['slide rails', { slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true } }, 'slide'],
    ['removable dividers', { style: 'slotted' }, 'removableDividers'],
    ['a bin with no wall to lower', { height: 1 }, 'tooShort'],
  ])('is null for %s', (_name, over, blocker) => {
    expect(lowFrontBlocker(bin(over))).toBe(blocker);
    expect(resolveLowFront(bin(over))).toBeNull();
  });
});

describe('lowFrontCorners', () => {
  it('never leans back toward the front, however little room thick walls leave', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    for (const depth of [0.5, 1, 2]) {
      for (const wallThickness of [1.2, 4, 8]) {
        const plan = planned({ width: 1, depth, wallThickness, label });
        const { ledge, knee, rim } = lowFrontCorners(plan);
        expect(knee[0]).toBeGreaterThanOrEqual(ledge[0]);
        expect(rim[0]).toBeGreaterThanOrEqual(knee[0]);
        expect(rim[0]).toBeLessThan(plan.spanMm);
      }
    }
  });

  it('keeps the ledge past a thick wall, so the front does not end in the step', () => {
    for (const wallThickness of [1.2, 4, 8]) {
      const { ledge } = lowFrontCorners(planned({ wallThickness }));
      expect(ledge[0]).toBeGreaterThanOrEqual(wallThickness + 2);
    }
  });

  it('moves each face of the profile by the border, square to it', () => {
    const plan = planned();
    const { ledge, knee, rim } = lowFrontCorners(plan);
    const grown = lowFrontCorners(plan, 1.5);
    const away = (
      p: readonly [number, number],
      a: readonly [number, number],
      b: readonly [number, number]
    ): number => {
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      return Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / Math.hypot(dx, dz);
    };
    expect(ledge[1] - grown.ledge[1]).toBeCloseTo(1.5, 6);
    expect(away(grown.ledge, ledge, knee)).toBeCloseTo(1.5, 6);
    expect(away(grown.knee, ledge, knee)).toBeCloseTo(1.5, 6);
    expect(away(grown.knee, knee, rim)).toBeCloseTo(1.5, 6);
    expect(away(grown.rim, knee, rim)).toBeCloseTo(1.5, 6);
  });

  it('never leans back over the ledge at the steepest angle', () => {
    const plan = planned({}, { angleDeg: 80 });
    const { ledge, knee, rim } = lowFrontCorners(plan, 1.5);
    expect(knee[0]).toBeGreaterThanOrEqual(ledge[0]);
    expect(rim[0]).toBeGreaterThan(knee[0]);
  });
});

describe('lowFrontReachMm', () => {
  it('follows the ledge, the step and the slope', () => {
    const plan = planned();
    const { ledge, knee, rim } = lowFrontCorners(plan);
    expect(lowFrontReachMm(plan, plan.sillZ - 1)).toBe(0);
    expect(lowFrontReachMm(plan, plan.sillZ + 1e-9)).toBeCloseTo(ledge[0], 6);
    expect(lowFrontReachMm(plan, plan.stepZ)).toBeCloseTo(knee[0], 6);
    expect(lowFrontReachMm(plan, plan.rimZ)).toBeCloseTo(rim[0], 6);
  });
});

describe('lowFrontTopZ', () => {
  it('undoes the reach along the step and the slope', () => {
    const plan = planned();
    for (const z of [plan.sillZ + 1, plan.stepZ, plan.stepZ + 5, plan.rimZ]) {
      expect(lowFrontTopZ(plan, lowFrontReachMm(plan, z))).toBeCloseTo(z, 6);
    }
    expect(lowFrontTopZ(plan, 1)).toBe(plan.sillZ);
    expect(lowFrontTopZ(plan, plan.spanMm)).toBe(plan.rimZ);
  });
});

describe('lowFrontWallBox', () => {
  it.each([
    ['front', 'back', 'left', -1],
    ['back', 'front', 'left', 1],
    ['left', 'right', 'front', -1],
    ['right', 'left', 'front', 1],
  ] as const)('takes the whole %s wall, none of the %s wall', (side, far, beside, end) => {
    const plan = planned({}, { side });
    const reach = lowFrontCorners(plan).rim[0];
    expect(lowFrontWallBox(plan, side)).toMatchObject({
      minU: -plan.widthMm / 2,
      maxU: plan.widthMm / 2,
      minZ: plan.sillZ,
    });
    expect(lowFrontWallBox(plan, far)).toBeNull();
    const box = lowFrontWallBox(plan, beside);
    expect(end < 0 ? box?.minU : box?.maxU).toBeCloseTo((end * plan.spanMm) / 2, 6);
    expect((box?.maxU ?? 0) - (box?.minU ?? 0)).toBeCloseTo(reach, 6);
  });
});

describe('lowFrontTabRoom', () => {
  it('limits only the side that is lowered', () => {
    const room = lowFrontTabRoom(bin({}, { side: 'right' }));
    expect(room).toMatchObject({ minX: -Infinity, minY: -Infinity, maxY: Infinity });
    expect(room?.maxX).toBeLessThan(83.5 / 2 - 8);
    expect(lowFrontTabRoom(DEFAULT_BIN_PARAMS)).toBeNull();
  });
});
