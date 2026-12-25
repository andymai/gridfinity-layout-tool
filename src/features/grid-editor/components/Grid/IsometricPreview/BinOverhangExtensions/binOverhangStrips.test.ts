import { describe, it, expect } from 'vitest';
import { buildBinOverhangStrips } from './binOverhangStrips';
import type { OverhangStrip, OverhangStripBin, OverhangStripLayout } from './binOverhangStrips';
import type { DesignBody } from '@/shared/utils/designBody';
import type { OverhangSource } from '@/shared/utils/drawerMargin';
import { resolveOverhang, taperBandLevels } from '@/shared/utils/overhang';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';

function baseplate(overrides: Partial<StoredBaseplateParams> = {}): StoredBaseplateParams {
  return {
    magnetHoles: false,
    magnetDiameter: mm(6),
    magnetDepth: mm(2),
    paddingLeft: mm(0),
    paddingRight: mm(0),
    paddingFront: mm(0),
    paddingBack: mm(0),
    ...overrides,
  };
}

// Bottom-left 1×1 bin, 2 units tall, in a 5×4 drawer. gridUnitMm 42 → 21mm = 0.5u.
function bin(
  placed: Partial<OverhangSource> = {},
  scene: Partial<Omit<OverhangStripBin, 'placed'>> = {}
): OverhangStripBin {
  return {
    id: 'b1',
    placed: { x: 0, y: 0, width: 1, depth: 1, height: 12, ...placed },
    z: 0,
    body: { baseMm: 0, heightMm: 84, wallThicknessMm: 1.2 },
    ...scene,
  };
}

const socketed = (baseMm: number): DesignBody => ({
  baseMm,
  heightMm: 84 - baseMm,
  wallThicknessMm: 1.2,
});

const DW = 5;
const DD = 4;
const GRID = 42;

function inLayout(
  baseplateParams: StoredBaseplateParams | undefined,
  pitch: Partial<Pick<OverhangStripLayout, 'gridUnitMm' | 'gridUnitMmY'>> = {}
): OverhangStripLayout {
  return {
    drawer: { width: DW, depth: DD },
    baseplateParams,
    heightUnitMm: 7,
    gridUnitMm: GRID,
    ...pitch,
  };
}

describe('buildBinOverhangStrips', () => {
  it('returns nothing when the bin does not extend', () => {
    expect(buildBinOverhangStrips(bin(), inLayout(baseplate({ paddingLeft: mm(21) })))).toEqual([]);
  });

  it('returns nothing with no baseplate', () => {
    expect(buildBinOverhangStrips(bin({ extendToMargin: true }), inLayout(undefined))).toEqual([]);
  });

  it('returns nothing for an interior bin', () => {
    const strips = buildBinOverhangStrips(
      bin({ x: 1, y: 1, extendToMargin: true }),
      inLayout(baseplate({ paddingLeft: mm(21) }))
    );
    expect(strips).toEqual([]);
  });

  it('builds one strip for a single padded edge', () => {
    const strips = buildBinOverhangStrips(
      bin({ extendToMargin: true }),
      inLayout(baseplate({ paddingLeft: mm(21) }))
    );
    expect(strips).toHaveLength(1);
    const [s] = strips;
    // left = 21/42 = 0.5u; strip x spans [-0.5, 0.02], y spans [0, 1], full height 2.
    expect(s.size[0]).toBeCloseTo(0.52, 5);
    expect(s.size[1]).toBeCloseTo(1, 5);
    expect(s.size[2]).toBeCloseTo(2, 5);
    expect(s.position[0]).toBeCloseTo(-0.24, 5);
    expect(s.position[2]).toBeCloseTo(1, 5); // z center = z + height/2
  });

  it('hangs the strip from the body, above the feet and the margin they stand beside', () => {
    const socket = 4.75 / GRID;
    const [s] = buildBinOverhangStrips(
      bin({ extendToMargin: true }, { body: socketed(4.75) }),
      inLayout(baseplate({ paddingLeft: mm(21) }))
    );
    expect(s.size[2]).toBeCloseTo(2 - socket, 5);
    expect(s.position[2] - s.size[2] / 2).toBeCloseTo(socket, 5);
    expect(s.position[2] + s.size[2] / 2).toBeCloseTo(2, 5);
  });

  it('takes an over-tiled margin to the floor, where the overhang feet fill it', () => {
    const [s] = buildBinOverhangStrips(
      bin({ extendToMargin: true }, { body: socketed(4.75) }),
      inLayout(baseplate({ paddingLeft: mm(21), overTile: true }))
    );
    expect(s.size[2]).toBeCloseTo(2, 5);
    expect(s.position[2]).toBeCloseTo(1, 5);
  });

  it('builds two strips for a corner bin, side strip spanning the corner', () => {
    const strips = buildBinOverhangStrips(
      bin({ extendToMargin: true }),
      inLayout(baseplate({ paddingLeft: mm(21), paddingFront: mm(42) })) // left 0.5u, front 1u
    );
    expect(strips).toHaveLength(2);
    const left = strips.find((s) => s.key.endsWith('-l'));
    const front = strips.find((s) => s.key.endsWith('-f'));
    // Left strip spans the full extended depth (incl. the front corner): y [-1, 1] → size 2.
    expect(left?.size[1]).toBeCloseTo(2, 5);
    // Front strip fills only the bin width: x [0, 1] → size 1.
    expect(front?.size[0]).toBeCloseTo(1, 5);
    expect(front?.size[1]).toBeCloseTo(1.02, 5);
  });

  it.each(['importedMesh', 'assembly'] as const)(
    'builds nothing for an opted-in bin linked to an %s design',
    (linkedKind) => {
      const strips = buildBinOverhangStrips(
        bin({ extendToMargin: true }, { linkedKind }),
        inLayout(baseplate({ paddingLeft: mm(21) }))
      );
      expect(strips).toEqual([]);
    }
  );

  it('extends the far edges (right/back)', () => {
    const strips = buildBinOverhangStrips(
      bin({ x: 4, y: 3, extendToMargin: true }),
      inLayout(baseplate({ paddingRight: mm(21), paddingBack: mm(21) }))
    );
    expect(strips.map((s) => s.key.slice(-2)).sort()).toEqual(['-b', '-r']);
  });
});

describe('buildBinOverhangStrips — explicit per-placement overhang', () => {
  // The case the margin path can't serve: an interior bin, no baseplate at all.
  it('builds strips with no baseplate configured', () => {
    const strips = buildBinOverhangStrips(
      bin({ x: 2, y: 1, overhang: { enabled: true, left: 21, right: 21, front: 0, back: 0 } }),
      inLayout(undefined)
    );
    expect(strips.map((s) => s.key)).toEqual(['b1-l', 'b1-r']);
  });

  it('replaces a margin overhang rather than adding to it', () => {
    const strips = buildBinOverhangStrips(
      bin({ extendToMargin: true, overhang: { left: 0, right: 21, front: 0, back: 0 } }),
      inLayout(baseplate({ paddingLeft: mm(21) }))
    );
    // Padding would have produced a left strip; the explicit overhang wins.
    expect(strips.map((s) => s.key)).toEqual(['b1-r']);
  });

  it('returns nothing for a disabled overhang', () => {
    const strips = buildBinOverhangStrips(
      bin({ overhang: { enabled: false, left: 21, right: 21, front: 0, back: 0 } }),
      inLayout(undefined)
    );
    expect(strips).toEqual([]);
  });
});

describe('buildBinOverhangStrips — non-square grid', () => {
  // On a 42×21 grid, the same mm of overhang is a different fraction of a cell
  // on each axis. Dividing depth by the X pitch would render it at half extent.
  it('scales the depth axis by the Y pitch, not the X pitch', () => {
    const strips = buildBinOverhangStrips(
      bin({ overhang: { enabled: true, left: 0, right: 0, front: 0, back: 21 } }),
      inLayout(undefined, { gridUnitMmY: 21 })
    );
    expect(strips).toHaveLength(1);
    // 21mm at a 21mm Y pitch is a full grid unit, not the half unit that the
    // 42mm X pitch would have produced.
    expect(strips[0].size[1]).toBeCloseTo(1 + 0.02, 6); // + OVERLAP
  });

  it('treats an omitted Y pitch as square', () => {
    const square = buildBinOverhangStrips(
      bin({ overhang: { enabled: true, left: 0, right: 0, front: 0, back: 21 } }),
      inLayout(undefined)
    );
    expect(square[0].size[1]).toBeCloseTo(0.5 + 0.02, 6);
  });
});

describe('buildBinOverhangStrips — a leaning wall', () => {
  const PAD = 21;
  const taper = (over: Partial<NonNullable<OverhangSource['marginTaper']>>) => ({
    extendToMargin: true,
    marginTaper: { enabled: true, profile: 'chamfer' as const, bandHeight: 14, flare: 4, ...over },
  });
  /** How far the left strip reaches past the bin at each height, in mm. */
  const reach = (strip: OverhangStrip) =>
    strip.outlines.map((o) => [(o.z * GRID).toFixed(2), (-o.x0 * GRID).toFixed(2)]);

  it('keeps an upright wall the same width from its foot to its rim', () => {
    const [s] = buildBinOverhangStrips(
      bin({ extendToMargin: true }),
      inLayout(baseplate({ paddingLeft: mm(PAD) }))
    );
    expect(reach(s)).toEqual([
      ['0.00', '21.00'],
      ['84.00', '21.00'],
    ]);
  });

  it('widens over the band and stands upright above it', () => {
    const [s] = buildBinOverhangStrips(
      bin(taper({})),
      inLayout(baseplate({ paddingLeft: mm(PAD) }))
    );
    expect(reach(s)).toEqual([
      ['0.00', '21.00'],
      ['14.00', '25.00'],
      ['84.00', '25.00'],
    ]);
  });

  it('starts the lean at the body, above the feet that an over-tiled margin stands on', () => {
    const [s] = buildBinOverhangStrips(
      bin(taper({}), { body: socketed(5) }),
      inLayout(baseplate({ paddingLeft: mm(PAD), overTile: true }))
    );
    expect(reach(s)).toEqual([
      ['0.00', '21.00'],
      ['5.00', '21.00'],
      ['19.00', '25.00'],
      ['84.00', '25.00'],
    ]);
  });

  it('takes a tall fillet through the sections that the export lofts', () => {
    const [s] = buildBinOverhangStrips(
      bin(taper({ profile: 'fillet', bandHeight: 70, flare: 20 })),
      inLayout(baseplate({ paddingLeft: mm(PAD) }))
    );
    const resolved = resolveOverhang({
      left: PAD + 20,
      right: 0,
      front: 0,
      back: 0,
      taper: { profile: 'fillet', bandHeight: 70, left: 20, right: 0, front: 0, back: 0 },
    }).taper;
    const levels = resolved ? taperBandLevels(resolved, 84, 1.2) : [];
    expect(levels.length).toBeGreaterThan(10);
    expect(s.outlines.map((o) => (o.z * GRID).toFixed(2))).toEqual(
      [...levels, 84].map((z) => z.toFixed(2))
    );
    const halfway = s.outlines.find((o) => Math.abs(o.z * GRID - 35) < 1e-6);
    expect(halfway && -halfway.x0 * GRID).toBeCloseTo(PAD + 20 * Math.sqrt(0.75), 2);
  });

  it('draws a draft on an edge with no padding, from nothing at its foot', () => {
    const strips = buildBinOverhangStrips(
      bin(taper({ profile: 'draft', angleDeg: 2, flare: 0 })),
      inLayout(undefined)
    );
    expect(strips.map((s) => s.key)).toEqual(['b1-l', 'b1-f']);
    const wallMm = 12 * 7 - socketHeightMm(false);
    const rim = (wallMm * Math.tan((2 * Math.PI) / 180)).toFixed(2);
    expect(reach(strips[0])).toEqual([
      ['0.00', '0.00'],
      ['84.00', rim],
    ]);
  });

  it('leans a corner strip on both of its outer faces', () => {
    const [left] = buildBinOverhangStrips(
      bin(taper({ profile: 'draft', angleDeg: 2, flare: 0 })),
      inLayout(undefined)
    );
    const [foot, rim] = left.outlines;
    expect(foot.y0).toBeCloseTo(0, 5);
    expect(rim.y0).toBeCloseTo(rim.x0, 5);
  });

  it('grows a custom shape at its outermost cells only', () => {
    // An L: the front half is 2 wide, the back half 1 wide.
    const strips = buildBinOverhangStrips(
      bin({
        width: 2,
        depth: 1,
        cellMask: { cols: 4, rows: 2, cells: [1, 1, 1, 1, 1, 1, 0, 0] },
        overhang: { enabled: true, left: 0, right: 21, front: 0, back: 21, feet: false },
      }),
      inLayout(undefined)
    );
    const boxes = strips.map(({ outlines: [o] }) => [o.x0, o.x1, o.y0, o.y1]);
    expect(boxes).toHaveLength(2);
    const [right, back] = boxes;
    // The right wall of the front half, which stops where the notch starts.
    expect(right[1]).toBeCloseTo(2.5);
    expect(right.slice(2)).toEqual([0, 0.5]);
    // The back wall of the back half, which leaves the notch empty.
    expect(back.slice(0, 2)).toEqual([0, 1]);
    expect(back[3]).toBeCloseTo(1.5);
    expect(new Set(strips.map((s) => s.key)).size).toBe(2);
  });
});
