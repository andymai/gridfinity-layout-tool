import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, StoredBaseplateParams } from '@/core/types';
import { isErr, isOk } from '@/core/result';
import { createTestBin } from '@/test/testUtils';
import type { OverhangLayout } from './drawerMargin';
import { MAX_FLARE_MM, marginControls, marginExtendableBins, marginPatch } from './marginEdit';

const padding = (left: number): StoredBaseplateParams => ({
  magnetHoles: false,
  magnetDiameter: mm(6),
  magnetDepth: mm(2),
  paddingLeft: mm(left),
  paddingRight: mm(0),
  paddingFront: mm(0),
  paddingBack: mm(0),
});

const layout = (left: number): OverhangLayout => ({
  drawer: { width: gridUnits(5), depth: gridUnits(4) },
  baseplateParams: padding(left),
  heightUnitMm: 7,
});

const edgeBin = (more: Partial<Bin> = {}): Bin =>
  createTestBin({
    x: gridUnits(0),
    y: gridUnits(1),
    height: heightUnits(6),
    linkedDesignId: designId('d1'),
    ...more,
  });

const patched = (bin: Bin, on: OverhangLayout, edit: Parameters<typeof marginPatch>[3]) => {
  const result = marginPatch(bin, on, true, edit);
  if (!isOk(result)) throw new Error(result.error);
  return result.value;
};

const refusal = (
  bin: Bin,
  on: OverhangLayout,
  edit: Parameters<typeof marginPatch>[3],
  extend = true
): string => {
  const result = marginPatch(bin, on, extend, edit);
  if (!isErr(result)) throw new Error('took the edit');
  return result.error;
};

describe('marginControls', () => {
  it('offers nothing for a bin that touches no drawer edge', () => {
    expect(marginControls(edgeBin({ x: gridUnits(2) }), layout(5), true)).toBeNull();
  });

  it('caps the band at the height of the bin and the lean at what the wall keeps', () => {
    const controls = marginControls(edgeBin(), layout(5), true);
    expect(controls).toMatchObject({ padded: true, extendable: true, maxBand: 42 });
    expect(controls?.leanLimit).toBeGreaterThan(0);
  });

  it('extends a bin with no design on a padded edge, and offers it nothing on a bare one', () => {
    const unlinked = edgeBin({ linkedDesignId: undefined });
    expect(marginControls(unlinked, layout(5), false)).toMatchObject({ extendable: true });
    expect(marginControls(unlinked, layout(0), false)).toBeNull();
  });
});

describe('a taper that outlives its padding', () => {
  const tapered = edgeBin({
    linkedDesignId: undefined,
    extendToMargin: true,
    marginTaper: { profile: 'chamfer', bandHeight: 6, flare: 4, enabled: true },
  });

  it('stays in reach on a bin with no design, so it can turn off', () => {
    expect(marginControls(tapered, layout(0), true)?.padded).toBe(false);
    expect(patched(tapered, layout(0), { taper: { enabled: false } })).toMatchObject({
      extendToMargin: false,
      marginTaper: { enabled: false },
    });
    const off = edgeBin({
      linkedDesignId: undefined,
      marginTaper: { profile: 'chamfer', bandHeight: 6, flare: 4, enabled: false },
    });
    expect(marginControls(off, layout(0), true)).toBeNull();
  });
});

describe('marginExtendableBins', () => {
  const mesh = designId('mesh');
  const kinds = new Map([[mesh, 'importedMesh' as const]]);
  const ids = (...bins: Bin[]): string[] =>
    marginExtendableBins(bins, layout(5), kinds).map((bin) => bin.id);

  it('takes the bins on a padded edge, with a design or without', () => {
    const linked = edgeBin({ id: binId('linked') });
    const plain = edgeBin({ id: binId('plain'), linkedDesignId: undefined });
    const inner = edgeBin({ id: binId('inner'), x: gridUnits(2) });
    expect(ids(linked, plain, inner)).toEqual(['linked', 'plain']);
  });

  it('leaves out a bin that prints as stored, in the stash, as a rest or with an expanded footprint', () => {
    expect(
      ids(
        edgeBin({ linkedDesignId: mesh }),
        edgeBin({ layerId: layerId(STAGING_ID) }),
        edgeBin({ pairRole: 'rest' }),
        edgeBin({ overhang: { left: 3, right: 0, front: 0, back: 0 } })
      )
    ).toEqual([]);
  });
});

describe('marginPatch', () => {
  it('turns on Extend into drawer margin for a linked bin on a padded edge', () => {
    expect(patched(edgeBin(), layout(5), { extendToMargin: true })).toEqual({
      extendToMargin: true,
    });
  });

  it('takes a bin with no design, and refuses a design that prints as stored', () => {
    const unlinked = edgeBin({ linkedDesignId: undefined });
    expect(patched(unlinked, layout(5), { extendToMargin: true })).toEqual({
      extendToMargin: true,
    });
    expect(refusal(unlinked, layout(0), { extendToMargin: true })).toContain('no padding');
    expect(refusal(edgeBin(), layout(5), { extendToMargin: true }, false)).toContain(
      'prints as stored'
    );
  });

  it('refuses the flag with no padding, and lets a taper carry it there', () => {
    expect(refusal(edgeBin(), layout(0), { extendToMargin: true })).toContain('no padding');
    expect(patched(edgeBin(), layout(0), { taper: { enabled: true } })).toEqual({
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true },
    });
  });

  it('turns the flag on with a new taper there that names no switch, and leaves a dormant one off', () => {
    expect(
      patched(edgeBin(), layout(0), { taper: { profile: 'draft', angleDeg: 3 } })
    ).toMatchObject({ extendToMargin: true, marginTaper: { enabled: true, angleDeg: 3 } });
    const dormant = edgeBin({
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 2 },
    });
    expect(patched(dormant, layout(0), { taper: { flare: 3 } })).not.toHaveProperty(
      'extendToMargin'
    );
  });

  it('turns off the margin and its taper in one edit', () => {
    const tapered = edgeBin({
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 2 },
    });
    expect(
      patched(tapered, layout(5), { extendToMargin: false, taper: { enabled: false } })
    ).toEqual({
      extendToMargin: false,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: false, flare: 2 },
    });
  });

  it('needs the flag for a taper on a padded edge, in the same edit or before', () => {
    expect(refusal(edgeBin(), layout(5), { taper: { enabled: true } })).toContain(
      'extendToMargin true'
    );
    expect(
      patched(edgeBin(), layout(5), { extendToMargin: true, taper: { enabled: true, flare: 4 } })
    ).toEqual({
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 4 },
    });
  });

  it('keeps the rim where it is on a change to a draft, and refuses a lean past what the wall keeps', () => {
    const flared = edgeBin({
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 3 },
    });
    const draft = patched(flared, layout(5), { taper: { profile: 'draft' } }).marginTaper;
    expect(draft?.profile).toBe('draft');
    expect(draft?.angleDeg).toBeGreaterThan(0);
    const limit = marginControls(flared, layout(5), true)?.leanLimit ?? 0;
    expect(
      refusal(flared, layout(5), { taper: { profile: 'draft', angleDeg: limit + 1 } })
    ).toContain(`0 to ${limit} degrees`);
    expect(refusal(flared, layout(5), { taper: { profile: 'draft', flare: 2 } })).toContain(
      'no bandHeight or flare'
    );
  });

  it('tapers a bin with no design once it extends', () => {
    const unlinked = edgeBin({ linkedDesignId: undefined });
    expect(refusal(unlinked, layout(5), { taper: { enabled: true } })).toContain(
      'extendToMargin true'
    );
    expect(
      patched(unlinked, layout(5), { extendToMargin: true, taper: { enabled: true, flare: 4 } })
    ).toMatchObject({ extendToMargin: true, marginTaper: { enabled: true, flare: 4 } });
  });

  it('checks a margin that stays on against the bin after the update', () => {
    const inner = edgeBin({ x: gridUnits(2), extendToMargin: true });
    expect(refusal(inner, layout(5), { extendToMargin: true })).toContain('not against');
  });

  it('extends a shaped bin, and refuses it a taper', () => {
    const shaped = edgeBin({
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
    });
    expect(refusal(shaped, layout(0), { taper: { enabled: true } })).toContain('shaped');
    expect(refusal(shaped, layout(5), { taper: { enabled: true } })).toContain('shaped');
    expect(patched(shaped, layout(5), { extendToMargin: true })).toEqual({ extendToMargin: true });
    expect(refusal(shaped, layout(0), { extendToMargin: true })).toContain('no padding');
  });

  it('names the design as the reason when a bin at the edge cannot extend', () => {
    const unlinked = edgeBin({ linkedDesignId: undefined });
    expect(refusal(unlinked, layout(0), { taper: { enabled: true } })).toContain('set.design');
    const stored = edgeBin({ extendToMargin: true });
    expect(refusal(stored, layout(5), { taper: { enabled: true } }, false)).toContain(
      'prints as stored'
    );
  });

  it('refuses a margin that an expanded footprint would hide, and lets the margin turn off', () => {
    const fitted = edgeBin({
      extendToMargin: true,
      overhang: { left: 3, right: 0, front: 0, back: 0 },
    });
    expect(refusal(fitted, layout(5), { taper: { enabled: true } })).toContain(
      'Expanded footprint'
    );
    expect(patched(fitted, layout(5), { extendToMargin: false })).toEqual({
      extendToMargin: false,
    });
  });

  it('refuses a handle rest, which prints with its knife block', () => {
    expect(refusal(edgeBin({ pairRole: 'rest' }), layout(5), { extendToMargin: true })).toContain(
      'handle rest'
    );
  });

  it('refuses a band or a flare that the sliders cannot set', () => {
    const on = edgeBin({ extendToMargin: true });
    expect(refusal(on, layout(5), { taper: { bandHeight: 50 } })).toContain('0 to 42 mm');
    expect(refusal(on, layout(5), { taper: { bandHeight: 3.3 } })).toContain('steps of 0.5');
    expect(refusal(on, layout(5), { taper: { flare: MAX_FLARE_MM + 1 } })).toContain(
      `0 to ${MAX_FLARE_MM} mm`
    );
  });
});
