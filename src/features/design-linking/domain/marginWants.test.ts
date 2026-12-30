import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import type { LinkedSlantFacts } from '@/shared/utils/linkedDesignFacts';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { marginWants, movedDesigns } from './marginWants';

const TRAY = designId('tray');
const facts: Record<string, LinkedSlantFacts> = {
  tray: { width: 2, depth: 1, height: 3 },
  mesh: { width: 2, depth: 1, height: 3, kind: 'importedMesh' },
};

const bin = (id: string, x: number, over: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(1),
    width: gridUnits(2),
    depth: gridUnits(1),
    linkedDesignId: TRAY,
    extendToMargin: true,
    ...over,
  });

const layoutOf = (bins: Bin[], left = 8): Layout =>
  createTestLayout({
    drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(12) },
    baseplateParams: {
      magnetHoles: false,
      magnetDiameter: mm(6),
      magnetDepth: mm(2),
      paddingLeft: mm(left),
      paddingRight: mm(5),
      paddingFront: mm(0),
      paddingBack: mm(0),
    },
    bins,
  });

const wantsOf = (bins: Bin[], left?: number, id = TRAY) =>
  marginWants(layoutOf(bins, left))
    .get(id)
    ?.map((want) => want.overhang);

beforeEach(() => registerLinkedSlantResolver((id) => facts[id]));
afterEach(() => registerLinkedSlantResolver(null));

describe('marginWants', () => {
  it('gives the margin on the edge that an extended bin touches', () => {
    expect(wantsOf([bin('a', 0)])).toMatchObject([{ left: 8, right: 0, front: 0, back: 0 }]);
  });

  it('wants nothing for a bin that does not extend, or that stands away from the edge', () => {
    expect(wantsOf([bin('a', 0, { extendToMargin: undefined }), bin('b', 2)])).toEqual([
      null,
      null,
    ]);
  });

  it('turns the margin into the frame of a design that stands turned', () => {
    const turned = bin('a', 0, { width: gridUnits(1), depth: gridUnits(2) });
    const [want] = wantsOf([turned]) ?? [];
    expect(want).toMatchObject({ left: 0, right: 0 });
    expect(Math.max(want?.front ?? 0, want?.back ?? 0)).toBe(8);
  });

  it('counts a bin with its own footprint as one that needs no margin', () => {
    const own = { left: 3, right: 0, front: 0, back: 0 };
    expect(wantsOf([bin('a', 0, { overhang: own })])).toEqual([null]);
  });

  it('counts a stashed bin that does not extend as one that prints from the design', () => {
    const stashed = bin('s', 0, { layerId: STAGING_ID, extendToMargin: undefined });
    expect(wantsOf([bin('a', 0), stashed])).toMatchObject([{ left: 8 }, null]);
  });

  it('leaves out a companion rest, an unlinked bin and an imported model', () => {
    const bins = [
      bin('rest', 0, { pairRole: 'rest' }),
      bin('plain', 0, { linkedDesignId: undefined }),
      bin('model', 0, { linkedDesignId: designId('mesh') }),
    ];
    expect(marginWants(layoutOf(bins)).size).toBe(0);
  });

  it('wants nothing past the overhang that a design can hold', () => {
    expect(wantsOf([bin('a', 0)], 60)).toEqual([null]);
  });

  it('tells a margin that is too wide from no margin', () => {
    const at = (bins: Bin[], left?: number) => marginWants(layoutOf(bins, left));
    const plain = bin('a', 0, { extendToMargin: undefined });
    expect(at([bin('a', 0)], 60).get(TRAY)).toMatchObject([{ tooWide: true }]);
    expect(movedDesigns(at([plain], 60), at([bin('a', 0)], 60))).toEqual([TRAY]);
  });
});

describe('movedDesigns', () => {
  const at = (bins: Bin[], left?: number) => marginWants(layoutOf(bins, left));

  it('names a design whose margin changed, came or went', () => {
    const plain = bin('a', 0, { extendToMargin: undefined });
    expect(movedDesigns(at([plain]), at([bin('a', 0)]))).toEqual([TRAY]);
    expect(movedDesigns(at([bin('a', 0)]), at([plain]))).toEqual([TRAY]);
    expect(movedDesigns(at([bin('a', 0)]), at([bin('a', 0)], 9))).toEqual([TRAY]);
    expect(movedDesigns(new Map(), at([bin('a', 0)]))).toEqual([TRAY]);
  });

  it('leaves out a design that only gained another bin with the same margin', () => {
    const second = bin('b', 0, { y: gridUnits(2) });
    expect(movedDesigns(at([bin('a', 0)]), at([bin('a', 0), second]))).toEqual([]);
  });

  it('names a design whose last extended bin left the layout, and no other that left', () => {
    expect(movedDesigns(at([bin('a', 0)]), at([]))).toEqual([TRAY]);
    expect(movedDesigns(at([bin('a', 0)], 60), at([], 60))).toEqual([TRAY]);
    expect(movedDesigns(at([bin('a', 0, { extendToMargin: undefined })]), at([]))).toEqual([]);
  });

  it('leaves out a design while its extended bin is in the stash, until the bin leaves the layout', () => {
    const stashed = at([bin('a', 0, { layerId: STAGING_ID })]);
    expect(movedDesigns(at([bin('a', 0)]), stashed)).toEqual([]);
    expect(movedDesigns(stashed, at([bin('a', 0)]))).toEqual([TRAY]);
    expect(movedDesigns(stashed, at([]))).toEqual([TRAY]);
    const off = bin('a', 0, { layerId: STAGING_ID, extendToMargin: undefined });
    expect(movedDesigns(stashed, at([off]))).toEqual([TRAY]);
  });
});
