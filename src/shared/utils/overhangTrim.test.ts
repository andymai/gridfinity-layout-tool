import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { err, layoutInvalidOperation, ok } from '@/core/result';
import { binId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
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
});

describe('fitBinsToPlate', () => {
  const layout = layoutOf([expanded('left', 0, { left: 20 }), expanded('right', 3, { right: 18 })]);

  it('updates only the bins that reach past the plate', () => {
    const updateBin = vi.fn(() => ok(undefined));
    fitBinsToPlate(layout, () => layout, updateBin);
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
    fitBinsToPlate(layout, () => layout, updateBin);
    expect(updateBin).toHaveBeenNthCalledWith(2, 'left', { layerId: STAGING_ID });
    expect(updateBin).toHaveBeenCalledTimes(3);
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
      const updateBin = vi.fn(() => ok(undefined));
      const after = layoutOf(bins, { left: 0, right: 0 });
      fitBinsToPlate(layoutOf(bins, from), () => after, updateBin);
      return updateBin.mock.calls;
    };
    const held = { left: 20, right: 0 };
    const toStash = [['leaning', { layerId: STAGING_ID }]];

    it('stashes it when its end support lands outside the drawer', () => {
      expect(stashed([leaning('left')], held)).toEqual(toStash);
    });

    it('stashes it when its end support lands on another bin', () => {
      expect(stashed([leaning('right'), neighbor], held)).toEqual(toStash);
      expect(stashed([leaning('right')], held)).toEqual([]);
    });

    it('leaves a bin that leaned there before', () => {
      expect(stashed([leaning('left')], { left: 0, right: 20 })).toEqual([]);
    });
  });
});
