import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { hasSupportOutside } from '@/core/cqrs/v2/domain/drawer/displacement';
import { err, layoutInvalidOperation, ok } from '@/core/result';
import { binId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { resolveBinOverhang } from './drawerMargin';
import { fitBinsToPlate, trimmedOverhangs } from './overhangTrim';

const NONE: OverhangConfig = { left: 0, right: 0, front: 0, back: 0 };
const expanded = (id: string, x: number, overhang: Partial<OverhangConfig>, extra = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    layerId: layerId('l1'),
    overhang: { ...NONE, enabled: true, ...overhang },
    ...extra,
  });

/** A 4 × 4 plate of 42 mm cells with 10 mm margins on the left and right. */
function layoutOf(bins: Bin[], margins = { left: 10, right: 10 }): Layout {
  const layout = createTestLayout({ bins });
  return {
    ...layout,
    gridUnitMm: mm(42),
    drawer: { ...layout.drawer, width: gridUnits(4), depth: gridUnits(4) },
    baseplateParams: {
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(margins.left),
      paddingRight: mm(margins.right),
    },
  };
}

describe('trimmedOverhangs', () => {
  it('cuts each side back to the edge of the plate, and keeps the rest of the overhang', () => {
    const left = expanded('left', 0, { left: 20, right: 5, feet: true });
    const right = expanded('right', 3, { right: 18 });

    expect(trimmedOverhangs(layoutOf([left, right]))).toEqual([
      { id: 'left', overhang: { ...left.overhang, left: 10 } },
      { id: 'right', overhang: { ...right.overhang, right: 10 } },
    ]);
  });

  it('drops an overhang that keeps no side', () => {
    const left = expanded('left', 0, { left: 20 });
    expect(trimmedOverhangs(layoutOf([left], { left: 0, right: 0 }))).toEqual([
      { id: 'left', overhang: null },
    ]);
  });

  it('counts the cells between a bin and the edge as room', () => {
    const inner = expanded('inner', 1, { left: 50 });
    expect(trimmedOverhangs(layoutOf([inner]))).toEqual([]);
    expect(trimmedOverhangs(layoutOf([inner], { left: 0, right: 0 }))).toEqual([
      { id: 'inner', overhang: { ...inner.overhang, left: 42 } },
    ]);
  });

  it('leaves the bins that fit, the stash, and an overhang that is off', () => {
    const bins = [
      expanded('fits', 0, { left: 10 }),
      expanded('stashed', 0, { left: 20 }, { layerId: STAGING_ID }),
      expanded('off', 3, { right: 20, enabled: false }),
      createTestBin({ id: binId('plain'), overhang: undefined }),
    ];
    expect(trimmedOverhangs(layoutOf(bins))).toEqual([]);
  });

  describe('with a draft, whose rim follows the height of the wall', () => {
    // A 2° lean over the wall of a 6u bin moves the rim out by 1.3 mm.
    const drafted = (left: number, inset: number, extra = {}): Bin => {
      const taper = {
        profile: 'draft' as const,
        bandHeight: 0,
        ...{ left: inset, right: 0, front: 0, back: 0 },
        angleDeg: { left: 2, right: 0, front: 0, back: 0 },
      };
      return expanded('drafted', 0, { left, taper }, { height: heightUnits(6), ...extra });
    };
    const reach = (bin: Bin, margin: number): number | undefined => {
      const layout = layoutOf([bin], { left: margin, right: margin });
      const [trimmed] = trimmedOverhangs(layout);
      const after = trimmed ? { ...bin, overhang: trimmed.overhang ?? undefined } : bin;
      return resolveBinOverhang(after, layout)?.left;
    };

    it('cuts the rim that prints back to the edge, also when the lean is wider than the room', () => {
      expect(reach(drafted(4, 0), 5)).toBe(5);
      expect(reach(drafted(8, 0), 4)).toBe(4);
      expect(reach(drafted(8, 0), 1)).toBe(1);
      expect(reach(drafted(8, 0), 0)).toBeUndefined();
    });

    it('leaves a rim that prints inside the margin, whatever width is stored', () => {
      expect(trimmedOverhangs(layoutOf([drafted(10, 5.3)], { left: 6, right: 6 }))).toEqual([]);
    });

    it('measures a custom shape by the straight wall that it prints', () => {
      const cellMask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
      const shaped = drafted(10, 1.3, { cellMask });
      expect(reach(shaped, 9)).toBeCloseTo(8.7);
      expect(reach(shaped, 5)).toBeCloseTo(5);
      expect(trimmedOverhangs(layoutOf([shaped], { left: 0, right: 0 }))).toEqual([
        { id: 'drafted', overhang: null },
      ]);
    });
  });
});

describe('fitBinsToPlate', () => {
  const layout = layoutOf([expanded('left', 0, { left: 20 }), expanded('right', 3, { right: 18 })]);

  const done = () => vi.fn(() => ok(undefined));

  it('updates only the bins that reach past the plate', () => {
    const updateBin = done();
    fitBinsToPlate(layout, () => layout, { updateBin, moveBinToStaging: done() });
    expect(updateBin.mock.calls).toEqual([
      ['left', { overhang: { ...NONE, enabled: true, left: 10 } }],
      ['right', { overhang: { ...NONE, enabled: true, right: 10 } }],
    ]);
  });

  it('stashes a bin that has no legal place without its overhang', () => {
    const updateBin = vi
      .fn()
      .mockReturnValueOnce(err(layoutInvalidOperation('updateBin', 'collision')))
      .mockReturnValue(ok(undefined));
    const moveBinToStaging = done();
    fitBinsToPlate(layout, () => layout, { updateBin, moveBinToStaging });
    expect(moveBinToStaging.mock.calls).toEqual([['left']]);
    expect(updateBin).toHaveBeenCalledTimes(2);
  });

  describe('with a bin that the margin held upright', () => {
    const leaning = (side: 'left' | 'right', x = 0): Bin =>
      createTestBin({
        id: binId('leaning'),
        x: gridUnits(x),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(6),
        layerId: layerId('l1'),
        extendToMargin: true,
        slant: { angleDeg: 45, side, endSupport: true },
      });
    const neighbor = createTestBin({
      id: binId('neighbor'),
      x: gridUnits(1),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      layerId: layerId('l1'),
    });
    const stashed = (bins: Bin[], from: { left: number; right: number }): unknown[][] => {
      const moveBinToStaging = done();
      const after = layoutOf(bins, { left: 0, right: 0 });
      fitBinsToPlate(layoutOf(bins, from), () => after, { updateBin: done(), moveBinToStaging });
      return moveBinToStaging.mock.calls;
    };
    const held = { left: 20, right: 0 };
    const toStash = [['leaning']];

    it('stashes it when its end support lands outside the drawer', () => {
      expect(stashed([leaning('left')], held)).toEqual(toStash);
    });

    it('stashes it when its end support lands on another bin', () => {
      expect(stashed([leaning('right'), neighbor], held)).toEqual(toStash);
      expect(stashed([leaning('right')], held)).toEqual([]);
    });

    it('stashes a bin that leaned there before, when the low base moves its support outside', () => {
      const bins = [
        createTestBin({
          ...leaning('right', 2),
          height: heightUnits(7),
          extendToMargin: undefined,
          slant: { angleDeg: 43, side: 'right', endSupport: true },
        }),
      ];
      const before = layoutOf(bins, { left: 0, right: 0 });
      const moveBinToStaging = done();
      const writes = { updateBin: done(), moveBinToStaging };
      expect(hasSupportOutside(bins[0], before)).toBe(false);
      fitBinsToPlate(before, () => before, writes);
      expect(moveBinToStaging).not.toHaveBeenCalled();
      fitBinsToPlate(before, () => ({ ...before, lowProfileBase: true }), writes);
      expect(moveBinToStaging.mock.calls).toEqual(toStash);
    });

    it('stashes a bin that leaned there before, when the low base moves its support onto a bin', () => {
      const long = createTestBin({
        ...leaning('left', 2),
        height: heightUnits(7),
        extendToMargin: undefined,
        slant: { angleDeg: 43, side: 'left', endSupport: true },
      });
      const under = { ...neighbor, x: gridUnits(0) };
      const before = layoutOf([long, under], { left: 0, right: 0 });
      const moveBinToStaging = done();
      const writes = { updateBin: done(), moveBinToStaging };
      fitBinsToPlate(before, () => ({ ...before, lowProfileBase: true }), writes);
      expect(moveBinToStaging.mock.calls).toEqual(toStash);
      const low: Layout = { ...before, lowProfileBase: true };
      moveBinToStaging.mockClear();
      fitBinsToPlate(low, () => ({ ...low }), writes);
      expect(moveBinToStaging).not.toHaveBeenCalled();
    });

    it.each([
      ['first', false],
      ['last', true],
    ])(
      'stashes the bin whose own support reaches the other, when both grow and it is %s',
      (_place, last) => {
        const lean = (id: string, x: number): Bin =>
          createTestBin({
            ...leaning('left', x),
            id: binId(id),
            height: heightUnits(7),
            extendToMargin: undefined,
            slant: { angleDeg: 43, side: 'left', endSupport: true },
          });
        const bins = [lean('reaching', 4), lean('reached', 2)];
        const plate = layoutOf(last ? bins.reverse() : bins, { left: 0, right: 0 });
        const before: Layout = {
          ...plate,
          drawer: { ...plate.drawer, width: gridUnits(6), depth: gridUnits(1) },
        };
        const after: Layout = { ...before, lowProfileBase: true };
        const moveBinToStaging = done();
        fitBinsToPlate(before, () => after, { updateBin: done(), moveBinToStaging });
        expect(moveBinToStaging.mock.calls).toEqual([['reaching']]);
      }
    );

    it('leaves a bin that leaned there before', () => {
      expect(stashed([leaning('left')], { left: 0, right: 20 })).toEqual([]);
    });
  });
});
