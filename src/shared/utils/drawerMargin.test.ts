import { afterEach, describe, it, expect } from 'vitest';
import {
  binMarginSides,
  binCanExtendToMargin,
  binTouchesDrawerEdge,
  designKindExtendsToMargin,
  resolveBinMarginOverhang,
  resolveBinOverhang,
  binOverhangSides,
} from './drawerMargin';
import type { OverhangLayout, OverhangSource } from './drawerMargin';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import { placedBinExport } from './placedBinExport';
import type { PlacementLayout } from './placedBinExport';
import { withSyncedWallDraft } from './wallDraft';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { createTestBin } from '@/test/testUtils';
import { designId, gridUnits, mm } from '@/core/types';
import type { Drawer, StoredBaseplateParams } from '@/core/types';

const DRAWER: Pick<Drawer, 'width' | 'depth'> = {
  width: gridUnits(5),
  depth: gridUnits(4),
};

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

function inLayout(
  baseplateParams: StoredBaseplateParams | undefined,
  units: Partial<Pick<OverhangLayout, 'heightUnitMm' | 'lowProfileBase'>> = {}
): OverhangLayout {
  return { drawer: DRAWER, baseplateParams, heightUnitMm: 7, ...units };
}

function bin(
  x: number,
  y: number,
  width: number,
  depth: number,
  extendToMargin = false
): OverhangSource {
  return {
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    extendToMargin,
  };
}

describe('binMarginSides', () => {
  it('is all-zero with no baseplate', () => {
    expect(binMarginSides(bin(0, 0, 1, 1), DRAWER, undefined)).toEqual({
      left: 0,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('claims padding only on abutting edges (bottom-left corner)', () => {
    const bp = baseplate({
      paddingLeft: mm(3),
      paddingRight: mm(3),
      paddingFront: mm(2),
      paddingBack: mm(2),
    });
    // Bin in the bottom-left corner abuts left (x=0) and front (y=0) only.
    expect(binMarginSides(bin(0, 0, 1, 1), DRAWER, bp)).toEqual({
      left: 3,
      right: 0,
      front: 2,
      back: 0,
    });
  });

  it('maps the far edges (top-right corner)', () => {
    const bp = baseplate({
      paddingLeft: mm(3),
      paddingRight: mm(3),
      paddingFront: mm(2),
      paddingBack: mm(2),
    });
    // Bin whose right edge = drawer.width and top edge = drawer.depth.
    expect(binMarginSides(bin(4, 3, 1, 1), DRAWER, bp)).toEqual({
      left: 0,
      right: 3,
      front: 0,
      back: 2,
    });
  });

  it('claims nothing for an interior bin', () => {
    const bp = baseplate({
      paddingLeft: mm(3),
      paddingRight: mm(3),
      paddingFront: mm(2),
      paddingBack: mm(2),
    });
    expect(binMarginSides(bin(1, 1, 2, 1), DRAWER, bp)).toEqual({
      left: 0,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('ignores an abutting edge that has no padding', () => {
    const bp = baseplate({ paddingLeft: mm(0), paddingBack: mm(5) });
    // Abuts left (no padding) and back (padding 5).
    expect(binMarginSides(bin(0, 3, 1, 1), DRAWER, bp)).toEqual({
      left: 0,
      right: 0,
      front: 0,
      back: 5,
    });
  });

  it('handles a fractional far edge', () => {
    const bp = baseplate({ paddingRight: mm(4) });
    const fracDrawer = { width: gridUnits(5.5), depth: gridUnits(4) };
    // Bin ending at 5.5 abuts the (fractional) right edge.
    expect(binMarginSides(bin(5, 0, 0.5, 1), fracDrawer, bp).right).toBe(4);
  });

  it('clamps negative padding to zero', () => {
    const bp = baseplate({ paddingLeft: mm(-5) });
    expect(binMarginSides(bin(0, 1, 1, 1), DRAWER, bp).left).toBe(0);
  });
});

describe('binCanExtendToMargin', () => {
  it('is true when the bin abuts a padded edge', () => {
    expect(binCanExtendToMargin(bin(0, 1, 1, 1), DRAWER, baseplate({ paddingLeft: mm(3) }))).toBe(
      true
    );
  });

  it('is false when the abutting edge has no padding', () => {
    expect(binCanExtendToMargin(bin(0, 1, 1, 1), DRAWER, baseplate({ paddingBack: mm(3) }))).toBe(
      false
    );
  });

  it('is false for an interior bin and with no baseplate', () => {
    expect(binCanExtendToMargin(bin(1, 1, 1, 1), DRAWER, baseplate({ paddingLeft: mm(3) }))).toBe(
      false
    );
    expect(binCanExtendToMargin(bin(0, 0, 1, 1), DRAWER, undefined)).toBe(false);
  });
});

describe('designKindExtendsToMargin', () => {
  it('is true for a parametric bin, including a registry entry with no kind', () => {
    expect(designKindExtendsToMargin(undefined)).toBe(true);
    expect(designKindExtendsToMargin('bin')).toBe(true);
  });

  it('is false for kinds the export prints as stored', () => {
    expect(designKindExtendsToMargin('importedMesh')).toBe(false);
    expect(designKindExtendsToMargin('assembly')).toBe(false);
    expect(designKindExtendsToMargin('toolRack')).toBe(false);
  });
});

describe('resolveBinMarginOverhang', () => {
  const bp = baseplate({ paddingLeft: mm(3), paddingFront: mm(2), overTile: true });

  it('returns null for an opted-in bin linked to an imported mesh or an assembly', () => {
    const b = bin(0, 0, 1, 1, true);
    expect(resolveBinMarginOverhang(b, inLayout(bp), 'importedMesh')).toBeNull();
    expect(resolveBinMarginOverhang(b, inLayout(bp), 'assembly')).toBeNull();
  });

  it('still extends a bin linked to a parametric design', () => {
    expect(resolveBinMarginOverhang(bin(0, 0, 1, 1, true), inLayout(bp), 'bin')?.left).toBe(3);
  });

  it('returns null when the bin has not opted in', () => {
    expect(resolveBinMarginOverhang(bin(0, 0, 1, 1, false), inLayout(bp))).toBeNull();
  });

  it('returns null when opted in but abutting no padded edge (dormant)', () => {
    expect(resolveBinMarginOverhang(bin(1, 1, 1, 1, true), inLayout(bp))).toBeNull();
  });

  it('derives the overhang from padding on abutting sides, feet from over-tile', () => {
    expect(resolveBinMarginOverhang(bin(0, 0, 1, 1, true), inLayout(bp))).toEqual({
      enabled: true,
      left: 3,
      right: 0,
      front: 2,
      back: 0,
      feet: true,
    });
  });

  it('uses flat feet for a solid (non-over-tiled) margin', () => {
    const solid = baseplate({ paddingLeft: mm(3), overTile: false });
    expect(resolveBinMarginOverhang(bin(0, 1, 1, 1, true), inLayout(solid))?.feet).toBe(false);
  });

  it('adds the flare on top of the padding on every abutting edge (#2933)', () => {
    const solid = baseplate({ paddingLeft: mm(3), paddingFront: mm(2), overTile: false });
    const b = {
      ...bin(0, 0, 1, 1, true),
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, enabled: true, flare: 5 },
    };
    expect(resolveBinMarginOverhang(b, inLayout(solid))).toEqual({
      enabled: true,
      // Rim = padding + flare on the two abutting edges; the base keeps the
      // padding, so the taper insets by the flare alone.
      left: 8,
      right: 0,
      front: 7,
      back: 0,
      feet: false,
      taper: {
        enabled: true,
        profile: 'chamfer',
        bandHeight: 6,
        left: 5,
        right: 0,
        front: 5,
        back: 0,
      },
    });
  });

  it('omits the taper when the flare is zero (nothing to inset)', () => {
    const solid = baseplate({ paddingLeft: mm(3), overTile: false });
    const b = {
      ...bin(0, 0, 1, 1, true),
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, enabled: true },
    };
    const resolved = resolveBinMarginOverhang(b, inLayout(solid));
    expect(resolved?.taper).toBeUndefined();
    expect(resolved?.left).toBe(3);
  });

  it('does not flare an edge the bin does not abut', () => {
    const solid = baseplate({ paddingLeft: mm(3), paddingRight: mm(4), overTile: false });
    const b = {
      ...bin(0, 0, 1, 1, true),
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, enabled: true, flare: 5 },
    };
    const resolved = resolveBinMarginOverhang(b, inLayout(solid));
    expect(resolved?.right).toBe(0);
    expect(resolved?.taper?.right).toBe(0);
  });

  it('keeps the taper on an over-tiled baseplate (feet are framed from the base)', () => {
    const b = {
      ...bin(0, 0, 1, 1, true),
      marginTaper: { profile: 'fillet' as const, bandHeight: 6, enabled: true, flare: 6 },
    };
    const resolved = resolveBinMarginOverhang(b, inLayout(bp));
    expect(resolved?.feet).toBe(true);
    expect(resolved?.taper).toMatchObject({ enabled: true, profile: 'fillet' });
  });

  it('omits the taper when marginTaper is not enabled', () => {
    const solid = baseplate({ paddingLeft: mm(3), overTile: false });
    const b = {
      ...bin(0, 0, 1, 1, true),
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, enabled: false },
    };
    expect(resolveBinMarginOverhang(b, inLayout(solid))?.taper).toBeUndefined();
  });
});

describe('a custom shape', () => {
  const bp = baseplate({ paddingLeft: mm(3), paddingFront: mm(2), overTile: true });
  const cellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  };
  const shaped = { ...bin(0, 0, 2, 2, true), cellMask };

  const grown = { enabled: true, left: 0, right: 0, front: 0, back: 0, feet: false };

  it('extends into the margin with straight walls and no feet, marked for the generator', () => {
    const tapered = {
      ...shaped,
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, flare: 4, enabled: true },
    };
    const expected = { ...grown, left: 3, front: 2, customShape: true };
    expect(resolveBinOverhang(shaped, inLayout(bp))).toEqual(expected);
    expect(resolveBinOverhang(tapered, inLayout(bp))).toEqual(expected);
    expect(resolveBinOverhang(tapered, inLayout(undefined))).toBeNull();
    expect(binCanExtendToMargin(shaped, DRAWER, bp)).toBe(true);
  });

  it('takes the overhang that Expand to fit gives it', () => {
    const overhang = { enabled: true, left: 0, right: 7, front: 0, back: 5, feet: false };
    expect(resolveBinOverhang({ ...shaped, overhang }, inLayout(bp))).toEqual({
      ...overhang,
      customShape: true,
    });
  });

  it('extends only on the drawer edges that its cells reach', () => {
    const cells = [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1, 0, 0] as (0 | 1)[];
    const inset = { ...shaped, cellMask: { cols: 4, rows: 4, cells } };
    expect(resolveBinOverhang(inset, inLayout(bp))).toMatchObject({ left: 0, front: 2 });
  });

  it('extends as a rectangle once the footprint no longer fits the mask', () => {
    const wider = resolveBinOverhang({ ...shaped, width: gridUnits(3) }, inLayout(bp));
    expect(wider).toMatchObject({ left: 3, feet: true });
    expect(wider?.customShape).toBeUndefined();
  });
});

describe('binTouchesDrawerEdge', () => {
  it('is true on any drawer edge, padded or not, and false inside', () => {
    expect(binTouchesDrawerEdge(bin(0, 1, 1, 1), DRAWER)).toBe(true);
    expect(binTouchesDrawerEdge(bin(4, 3, 1, 1), DRAWER)).toBe(true);
    expect(binTouchesDrawerEdge(bin(1, 1, 1, 1), DRAWER)).toBe(false);
  });
});

describe('a draft margin taper', () => {
  afterEach(() => registerLinkedSlantResolver(null));

  const draftBin = (angleDeg: number, extra: Partial<OverhangSource> = {}): OverhangSource => ({
    ...bin(0, 1, 1, 1, true),
    linkedDesignId: designId('d1'),
    marginTaper: { profile: 'draft', bandHeight: 6, enabled: true, angleDeg },
    ...extra,
  });

  it('flares each abutting edge by the lean over the linked design wall', () => {
    registerLinkedSlantResolver(() => ({ height: 6 }));
    expect(
      resolveBinMarginOverhang(draftBin(5), inLayout(baseplate({ paddingLeft: mm(3) })))
    ).toEqual({
      enabled: true,
      left: 6.26,
      right: 0,
      front: 0,
      back: 0,
      feet: false,
      taper: {
        enabled: true,
        profile: 'draft',
        bandHeight: 6,
        left: 3.26,
        right: 0,
        front: 0,
        back: 0,
        angleDeg: { left: 5, right: 0, front: 0, back: 0 },
      },
    });
  });

  it('counts a flat base and a collar in the wall', () => {
    registerLinkedSlantResolver(() => ({ height: 6, flatBase: true, extraWallMm: 7 }));
    expect(resolveBinMarginOverhang(draftBin(5), inLayout(baseplate()))?.left).toBe(4.29);
  });

  it('has no wall to lean on a base alone', () => {
    registerLinkedSlantResolver(() => ({ height: 6, baseOnly: true }));
    expect(resolveBinMarginOverhang(draftBin(45), inLayout(baseplate()))).toBeNull();
  });

  it('works out the flare of an explicit draft over the wall too, as the export does', () => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 6 };
    registerLinkedSlantResolver(() => ({ height: 6 }));
    const sides = { left: 42, right: 0, front: 0, back: 0 };
    const angleDeg = { ...sides, left: 40 };
    const taper = { enabled: true, profile: 'draft' as const, bandHeight: 10, ...sides, angleDeg };
    const placed = createTestBin({
      linkedDesignId: designId('d1'),
      overhang: { enabled: true, ...sides, taper },
    });
    const layout: PlacementLayout = {
      drawer: DRAWER,
      baseplateParams: baseplate(),
      gridUnitMm: mm(42),
      heightUnitMm: mm(7),
    };
    const shown = resolveBinOverhang(placed, layout);
    expect(shown?.left).toBeLessThan(42);
    const built = withSyncedWallDraft(placedBinExport(placed, params, layout).params);
    expect(shown).toEqual(built.overhang);
  });

  it('takes the placement height when the registry does not know the design', () => {
    const b = draftBin(5, { linkedDesignId: undefined, height: 6 });
    expect(resolveBinMarginOverhang(b, inLayout(baseplate()))?.left).toBe(3.26);
  });

  it.each<[string, Partial<PlacementLayout>]>([
    ['height unit', { heightUnitMm: mm(10) }],
    ['low-profile base', { lowProfileBase: true }],
  ])("takes the layout's %s, as the export builds the design", (_name, units) => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 6 };
    registerLinkedSlantResolver(() => ({ height: 6 }));
    const usual: PlacementLayout = {
      drawer: DRAWER,
      baseplateParams: baseplate({ paddingLeft: mm(3) }),
      gridUnitMm: mm(42),
      heightUnitMm: mm(7),
    };
    const layout = { ...usual, ...units };
    const placed = createTestBin({
      x: gridUnits(0),
      y: gridUnits(1),
      extendToMargin: true,
      linkedDesignId: designId('d1'),
      marginTaper: { profile: 'draft', bandHeight: 6, enabled: true, angleDeg: 5 },
    });
    const shown = resolveBinOverhang(placed, layout);
    expect(shown).toEqual(placedBinExport(placed, params, layout).params.overhang);
    expect(shown).not.toEqual(resolveBinOverhang(placed, usual));
  });

  it('flares a drawer edge with no padding, or with no baseplate at all', () => {
    registerLinkedSlantResolver(() => ({ height: 6 }));
    expect(resolveBinMarginOverhang(draftBin(5), inLayout(baseplate()))?.left).toBe(3.26);
    expect(resolveBinMarginOverhang(draftBin(5), inLayout(undefined))?.taper?.left).toBe(3.26);
  });

  it('lets a chamfer flare an edge with no padding too', () => {
    const b = {
      ...bin(0, 1, 1, 1, true),
      marginTaper: { profile: 'chamfer' as const, bandHeight: 6, enabled: true, flare: 4 },
    };
    expect(resolveBinMarginOverhang(b, inLayout(baseplate()))).toMatchObject({ left: 4, right: 0 });
  });

  it('stays dormant with no padding and no lean, or away from every edge', () => {
    registerLinkedSlantResolver(() => ({ height: 6 }));
    expect(resolveBinMarginOverhang(draftBin(0), inLayout(baseplate()))).toBeNull();
    const inside = draftBin(5, { x: gridUnits(1) });
    expect(
      resolveBinMarginOverhang(inside, inLayout(baseplate({ paddingLeft: mm(3) })))
    ).toBeNull();
  });

  it('holds the flare at the 42 mm cap', () => {
    registerLinkedSlantResolver(() => ({ height: 20 }));
    expect(resolveBinMarginOverhang(draftBin(45), inLayout(baseplate()))?.taper?.left).toBe(42);
  });
});

describe('resolveBinOverhang', () => {
  const bp = baseplate({ paddingLeft: mm(3), overTile: true });
  const explicit = { enabled: true, left: 7, right: 14, front: 0, back: 0 };

  it('falls through to null so the caller keeps the design overhang', () => {
    expect(resolveBinOverhang(bin(1, 1, 1, 1, false), inLayout(bp))).toBeNull();
  });

  it('still derives the drawer margin when the bin carries no explicit overhang', () => {
    expect(resolveBinOverhang(bin(0, 0, 1, 1, true), inLayout(bp))?.left).toBe(3);
  });

  it('drops the drawer margin for a design the export prints as stored', () => {
    expect(resolveBinOverhang(bin(0, 0, 1, 1, true), inLayout(bp), 'importedMesh')).toBeNull();
    expect(resolveBinOverhang(bin(0, 0, 1, 1, true), inLayout(bp), 'assembly')).toBeNull();
  });

  it('serves an interior bin on a drawer with no padding at all', () => {
    const b = { ...bin(2, 1, 1, 1, false), overhang: explicit };
    expect(resolveBinOverhang(b, inLayout(baseplate()))).toEqual(explicit);
  });

  it('replaces (does not add to) a margin overhang on the same bin', () => {
    const b = { ...bin(0, 0, 1, 1, true), overhang: explicit };
    expect(resolveBinOverhang(b, inLayout(bp))).toEqual(explicit);
  });

  it('ignores a disabled or all-zero explicit overhang', () => {
    const disabled = { ...bin(1, 1, 1, 1, false), overhang: { ...explicit, enabled: false } };
    const zero = {
      ...bin(1, 1, 1, 1, false),
      overhang: { enabled: true, left: 0, right: 0, front: 0, back: 0 },
    };
    expect(resolveBinOverhang(disabled, inLayout(bp))).toBeNull();
    expect(resolveBinOverhang(zero, inLayout(bp))).toBeNull();
  });

  it('falls back to the margin when the explicit overhang is disabled', () => {
    const b = { ...bin(0, 0, 1, 1, true), overhang: { ...explicit, enabled: false } };
    expect(resolveBinOverhang(b, inLayout(bp))?.left).toBe(3);
  });
});

describe('binOverhangSides', () => {
  it('is all-zero for an extended edge bin linked to an imported mesh', () => {
    const bp = baseplate({ paddingLeft: mm(3) });
    expect(binOverhangSides(bin(0, 0, 1, 1, true), inLayout(bp), 'importedMesh')).toEqual({
      left: 0,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('is all-zero when nothing resolves', () => {
    expect(binOverhangSides(bin(1, 1, 1, 1, false), inLayout(baseplate()))).toEqual({
      left: 0,
      right: 0,
      front: 0,
      back: 0,
    });
  });

  it('clamps a negative authored side to zero rather than shrinking the body', () => {
    const b = {
      ...bin(1, 1, 1, 1, false),
      overhang: { enabled: true, left: -5, right: 14, front: 0, back: 0 },
    };
    expect(binOverhangSides(b, inLayout(baseplate()))).toEqual({
      left: 0,
      right: 14,
      front: 0,
      back: 0,
    });
  });
});
