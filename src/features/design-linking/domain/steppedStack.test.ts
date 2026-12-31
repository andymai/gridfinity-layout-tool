import { describe, expect, it } from 'vitest';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import type { BinParams } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { LowFrontConfig } from '@/shared/types/bin';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { planSteppedStack, tierBin, withoutSide } from './steppedStack';
import type { SteppedStackPlan } from './steppedStack';

const DESIGN = designId('design_low');

function design(over: Partial<BinParams> = {}, front: Partial<LowFrontConfig> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 4,
    height: 3,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    lowFront: { side: 'front', heightMm: 10, angleDeg: 60, ...front },
    ...over,
  };
}

function placed(over: Partial<Bin> = {}): Bin {
  return createTestBin({
    id: binId('low'),
    x: gridUnits(1),
    y: gridUnits(2),
    width: gridUnits(2),
    depth: gridUnits(4),
    height: heightUnits(3),
    linkedDesignId: DESIGN,
    ...over,
  });
}

const drawer = (height = 20) => ({
  width: gridUnits(10),
  depth: gridUnits(8),
  height: heightUnits(height),
});

function planned(bin: Bin, params: BinParams, over: Partial<Layout> = {}): SteppedStackPlan {
  const plan = planSteppedStack(
    bin,
    params,
    createTestLayout({ drawer: drawer(), bins: [bin], ...over })
  );
  if (!plan) throw new Error('expected a plan');
  return plan;
}

const rects = ({ tiers }: SteppedStackPlan): number[][] =>
  tiers.map(({ rect }) => [rect.x, rect.y, rect.width, rect.depth]);

describe('planSteppedStack', () => {
  it('steps each bin back by one unit with the backs in line', () => {
    const plan = planned(placed(), design());
    expect(rects(plan)).toEqual([
      [1, 3, 2, 3],
      [1, 4, 2, 2],
      [1, 5, 2, 1],
    ]);
    expect(plan.tiers.map(({ params }) => [params.width, params.depth, params.height])).toEqual([
      [2, 3, 3],
      [2, 2, 3],
      [2, 1, 3],
    ]);
    expect(plan.tiers.map(({ layerIndex }) => layerIndex)).toEqual([1, 2, 3]);
    expect(plan.limit).toBeNull();
  });

  it.each([
    ['back', [1, 2, 2, 3], [2, 3]],
    ['left', [2, 2, 1, 4], [1, 4]],
    ['right', [1, 2, 1, 4], [1, 4]],
  ] as const)('keeps the wall opposite a low %s in line', (side, rect, size) => {
    const [tier] = planned(placed(), design({}, { side })).tiers;
    expect([tier.rect.x, tier.rect.y, tier.rect.width, tier.rect.depth]).toEqual(rect);
    expect([tier.params.width, tier.params.depth]).toEqual(size);
  });

  it('follows the front of a bin that stands turned round', () => {
    const plan = planned(placed({ halfTurned: true }), design());
    expect(plan.side).toBe('back');
    expect(rects(plan)[0]).toEqual([1, 2, 2, 3]);
  });

  it('follows a quarter turn, and stops before a square bin that cannot show it', () => {
    const bin = placed({ width: gridUnits(4), depth: gridUnits(2) });
    const plan = planned(bin, design());
    expect(plan.side).toBe('right');
    expect(rects(plan)).toEqual([[1, 2, 3, 2]]);
    expect(plan.tiers[0].params).toMatchObject({ width: 2, depth: 3 });
    expect(plan.limit).toBe('turned');
  });

  it('is null for a bin with four full walls, a stashed bin and a bin with no design', () => {
    const layout = createTestLayout({ drawer: drawer() });
    expect(planSteppedStack(placed(), design({ lowFront: undefined }), layout)).toBeNull();
    expect(planSteppedStack(placed({ layerId: STAGING_ID }), design(), layout)).toBeNull();
    expect(planSteppedStack(placed({ linkedDesignId: undefined }), design(), layout)).toBeNull();
  });

  it('is null for a bin that stands at a size other than its design, which would shift each tier', () => {
    for (const over of [{ depth: gridUnits(3) }, { height: heightUnits(4) }]) {
      const bin = placed(over);
      const layout = createTestLayout({ drawer: drawer(), bins: [bin] });
      expect(planSteppedStack(bin, design(), layout)).toBeNull();
    }
  });

  it('stops at a bin of one unit', () => {
    const plan = planned(placed({ depth: gridUnits(2) }), design({ depth: 2 }));
    expect(plan.tiers).toHaveLength(1);
    expect(plan.limit).toBe('depth');
  });

  it('stops under the top of the drawer', () => {
    const plan = planned(placed(), design(), { drawer: drawer(7) });
    expect(plan.tiers).toHaveLength(1);
    expect(plan.limit).toBe('height');
  });

  it('needs a lip and feet, or the next bin has nothing to stand in', () => {
    const base = design().base;
    expect(planned(placed(), design({ base: { ...base, stackingLip: false } })).limit).toBe(
      'noLip'
    );
    expect(planned(placed(), design({ base: { ...base, style: 'flat' } })).limit).toBe('noLip');
  });

  it('does not build through a bin that stands on this one', () => {
    const layers = [
      { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
      { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
    ];
    const on = placed({ id: binId('on'), layerId: layerId('layer2') });
    const beside = placed({ ...on, x: gridUnits(5) });
    expect(planned(placed(), design(), { layers, bins: [placed(), on] })).toMatchObject({
      tiers: [],
      limit: 'occupied',
    });
    expect(planned(placed(), design(), { layers, bins: [placed(), beside] }).tiers).toHaveLength(3);
  });

  it('counts the layers that the layout still takes', () => {
    const layers = Array.from({ length: CONSTRAINTS.LAYERS_MAX - 1 }, (_, i) => ({
      id: layerId(`l${String(i)}`),
      name: `Layer ${String(i)}`,
      height: heightUnits(1),
    }));
    const bin = placed({ layerId: layers[layers.length - 1].id });
    const plan = planned(bin, design(), { layers, bins: [bin] });
    expect(plan.tiers).toHaveLength(1);
    expect(plan.limit).toBe('layers');
  });

  it('stops before a bin whose compartments cannot be built', () => {
    const rows = 8;
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 1,
      rows,
      cells: Array.from({ length: rows }, (_, i) => i),
    };
    const plan = planned(placed(), design({ compartments }));
    expect(plan.limit).toBe('compartments');
    expect(plan.tiers.length).toBeLessThan(3);
  });

  it('says which bins can tip forward over a long slope', () => {
    const tall = { height: 7, depth: 3 };
    const bin = placed({ depth: gridUnits(3), height: heightUnits(7) });
    const over = { drawer: drawer(40) };
    const tips = (angleDeg: number): boolean[] =>
      planned(bin, design(tall, { angleDeg }), over).tiers.map(({ canTip }) => canTip);
    expect(tips(75)).toEqual([false, false]);
    expect(tips(30)).toContain(true);
  });
});

describe('a bin in the drawer margin', () => {
  const overhang = {
    enabled: true,
    left: 3,
    right: 0,
    front: 5,
    back: 4,
    taper: {
      enabled: true,
      profile: 'draft' as const,
      bandHeight: 10,
      left: 1,
      right: 0,
      front: 2,
      back: 1,
      angleDeg: { left: 2, right: 0, front: 3, back: 2 },
    },
  };

  it('keeps the reach of each side but the low one', () => {
    expect(withoutSide(overhang, 'front')).toEqual({
      ...overhang,
      front: 0,
      taper: {
        ...overhang.taper,
        front: 0,
        angleDeg: { ...overhang.taper.angleDeg, front: 0 },
      },
    });
  });

  it('gives a tier the placement of the bin below without its label or items', () => {
    const bin = placed({
      extendToMargin: true,
      label: 'M3 screws',
      items: [{ id: 'a', name: 'M3' }],
      overhang: { enabled: true, left: 0, right: 0, front: 5, back: 0 },
    });
    const [tier] = planned(bin, design()).tiers;
    expect(tierBin(bin, tier, 'front', layerId('layer2'), designId('d2'))).toEqual({
      ...tier.rect,
      layerId: 'layer2',
      height: 3,
      category: bin.category,
      label: '',
      notes: '',
      linkedDesignId: 'd2',
      extendToMargin: true,
    });
  });
});
