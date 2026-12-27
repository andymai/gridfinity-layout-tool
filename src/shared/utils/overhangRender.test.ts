import { afterEach, describe, it, expect } from 'vitest';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, BinCellMask } from '@/core/types';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { overhangRenderFields, partOverhang } from './overhangRender';

const layout = createTestLayout({
  gridUnitMm: mm(42),
  gridUnitMmY: mm(21),
  heightUnitMm: mm(7),
  drawer: { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(12) },
  baseplateParams: {
    magnetHoles: false,
    magnetDiameter: mm(6),
    magnetDepth: mm(2),
    paddingLeft: mm(8.4),
    paddingRight: mm(0),
    paddingFront: mm(4.2),
    paddingBack: mm(0),
  },
});
const bin = (more: Partial<Bin> = {}): Bin =>
  createTestBin({
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(2),
    depth: gridUnits(2),
    height: heightUnits(6),
    ...more,
  });

describe('overhangRenderFields', () => {
  it('leaves a bin with no overhang alone', () => {
    expect(overhangRenderFields(bin(), layout)).toEqual({});
  });

  it('reaches into the drawer margin from floor to rim, each axis in its own pitch', () => {
    const { overhang } = overhangRenderFields(bin({ extendToMargin: true }), layout);
    expect(overhang?.map((r) => r.z)).toEqual([0, 1]);
    for (const reach of overhang ?? []) {
      expect(reach.left).toBeCloseTo(0.2, 6);
      expect(reach.front).toBeCloseTo(0.2, 6);
      expect(reach).toMatchObject({ right: 0, back: 0 });
    }
  });

  it('takes the overhang that Expand to Fit gave the bin', () => {
    const { overhang } = overhangRenderFields(
      bin({ x: gridUnits(1), overhang: { left: 0, right: 21, front: 0, back: 0 } }),
      layout
    );
    expect(overhang?.at(-1)?.right).toBeCloseTo(0.5, 6);
  });

  it('follows a taper: narrower at the floor, the whole overhang above its band', () => {
    const { overhang } = overhangRenderFields(
      bin({
        overhang: {
          left: 21,
          right: 0,
          front: 0,
          back: 0,
          taper: { profile: 'chamfer', bandHeight: 21, left: 10.5, right: 0, front: 0, back: 0 },
        },
      }),
      layout
    );
    expect(overhang?.map((r) => r.z)).toEqual([0, 0.5, 1]);
    expect(overhang?.map((r) => r.left)).toEqual([0.25, 0.5, 0.5]);
  });

  it('draws no overhang on a design that cannot extend, or on a knife rest', () => {
    const extended = bin({ extendToMargin: true });
    const sides = { left: 5, right: 0, front: 0, back: 0 };
    expect(overhangRenderFields(extended, layout, { kind: 'assembly' })).toEqual({});
    expect(overhangRenderFields(extended, layout, { kind: 'assembly', overhangMm: sides })).toEqual(
      {}
    );
    expect(overhangRenderFields(extended, layout, { kind: 'importedMesh' })).toEqual({});
    expect(overhangRenderFields({ ...extended, pairRole: 'rest' }, layout)).toEqual({});
  });
});

describe('a design with an overhang of its own', () => {
  const design = { overhangMm: { left: 0, right: 21, front: 0, back: 0 } };
  const linked = (more: Partial<Bin>): Bin => {
    registerLinkedSlantResolver(() => ({ width: 1, depth: 2 }));
    return bin({ linkedDesignId: designId('d1'), ...more });
  };

  afterEach(() => {
    registerLinkedSlantResolver(null);
  });

  it('stands in the drawer as the design does, turned with it', () => {
    const upright = linked({ x: gridUnits(1), y: gridUnits(1), width: gridUnits(1) });
    const turned = linked({ x: gridUnits(1), y: gridUnits(1), depth: gridUnits(1) });
    expect(overhangRenderFields(upright, layout, design).overhang?.at(-1)).toMatchObject({
      right: 0.5,
      back: 0,
    });
    // A quarter turn counterclockwise stands the design's right side at the back.
    expect(overhangRenderFields(turned, layout, design).overhang?.at(-1)).toMatchObject({
      right: 0,
      back: 1,
    });
  });

  it("gives way to the placement's overhang, as in the export", () => {
    const placed = linked({ width: gridUnits(1), extendToMargin: true });
    const rim = overhangRenderFields(placed, layout, design).overhang?.at(-1);
    expect(rim?.left).toBeCloseTo(0.2, 6);
    expect(rim?.right).toBe(0);
  });
});

describe('partOverhang', () => {
  // An L: the bottom row is full, the top row holds its left cell only.
  const cellMask: BinCellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
  };

  it("extends a rectangle of a custom shape only at the shape's outer edges", () => {
    const all = [{ z: 0, left: 0.1, right: 0.2, front: 0.3, back: 0.4 }];
    const shaped = bin({ cellMask });
    const long = { x: 0, y: 0, width: 2, depth: 1 };
    const short = { x: 0, y: 1, width: 1, depth: 1 };
    expect(partOverhang(all, shaped, long)).toEqual([
      { z: 0, left: 0.1, right: 0.2, front: 0.3, back: 0 },
    ]);
    expect(partOverhang(all, shaped, short)).toEqual([
      { z: 0, left: 0.1, right: 0, front: 0, back: 0.4 },
    ]);
  });
});
