import { describe, it, expect, onTestFinished } from 'vitest';
import { resolveExpandToFit } from './expandToFit';
import type { ExpandPlacement, ExpandResult } from './expandToFit';
import { createTestLayout, createTestBin } from '@/test/testUtils';
import { STAGING_ID } from '@/core/constants';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, BinId, Layout, StoredBaseplateParams } from '@/core/types';

const LAYER = layerId('layer-1');

function layout(width: number, depth: number, extra: Partial<Layout> = {}): Layout {
  const base = createTestLayout();
  return {
    ...base,
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    drawer: { width: gridUnits(width), depth: gridUnits(depth), height: heightUnits(6) },
    layers: [{ id: LAYER, name: 'L1', height: heightUnits(6) }],
    bins: [],
    ...extra,
  };
}

let seq = 0;
function bin(x: number, y: number, w: number, d: number, over: Partial<Bin> = {}): Bin {
  seq += 1;
  return createTestBin({
    id: binId(`bin_${seq}`),
    layerId: LAYER,
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(w),
    depth: gridUnits(d),
    ...over,
  });
}

function baseplate(o: Partial<StoredBaseplateParams> = {}): StoredBaseplateParams {
  return {
    magnetHoles: false,
    magnetDiameter: mm(6),
    magnetDepth: mm(2),
    paddingLeft: mm(0),
    paddingRight: mm(0),
    paddingFront: mm(0),
    paddingBack: mm(0),
    ...o,
  };
}

/** The placement for a bin, or a failed assertion — keeps the body maths free of
 *  undefined-handling noise. */
function placementFor(placements: readonly ExpandPlacement[], id: BinId): ExpandPlacement {
  const found = placements.find((p) => p.binId === id);
  if (!found) throw new Error(`no placement for ${id}`);
  return found;
}

/** A placement's body extent along X, in mm. */
function bodyX(p: ExpandPlacement, w: number): { start: number; end: number } {
  const start = p.x * 42 - p.overhang.left;
  return { start, end: start + w * 42 + p.overhang.left + p.overhang.right };
}

describe('resolveExpandToFit — the reported scenario', () => {
  // IKEA Alex, 7 units wide, three columns of sleeved trading cards. 294/3 = 98mm,
  // which is 2 1/3 grid units and therefore not expressible as a footprint.
  it('splits a 7-unit width into three 98mm columns', () => {
    const bins = [bin(0, 0, 2, 12), bin(2, 0, 2, 12), bin(4, 0, 2, 12)];
    const l = layout(7, 12, { bins });

    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byId = new Map(result.placements.map((p) => [p.binId, p]));

    expect(byId.get(bins[0].id)).toMatchObject({ x: 0 });
    expect(byId.get(bins[1].id)).toMatchObject({ x: 2.5 });
    expect(byId.get(bins[2].id)).toMatchObject({ x: 5 });

    // Every body is exactly 98mm and they tile 0..294 with no gaps.
    const bodies = bins.map((b) => bodyX(placementFor(result.placements, b.id), 2));
    for (const body of bodies) expect(body.end - body.start).toBeCloseTo(98, 6);
    expect(bodies[0].start).toBeCloseTo(0, 6);
    expect(bodies[0].end).toBeCloseTo(bodies[1].start, 6);
    expect(bodies[1].end).toBeCloseTo(bodies[2].start, 6);
    expect(bodies[2].end).toBeCloseTo(294, 6);
  });

  it('gives the middle column symmetric feet and the outer ones a single ledge', () => {
    const bins = [bin(0, 0, 2, 12), bin(2, 0, 2, 12), bin(4, 0, 2, 12)];
    const l = layout(7, 12, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byId = new Map(result.placements.map((p) => [p.binId, p]));

    expect(byId.get(bins[0].id)?.overhang).toMatchObject({ left: 0, right: 14 });
    expect(byId.get(bins[1].id)?.overhang).toMatchObject({ left: 7, right: 7 });
    expect(byId.get(bins[2].id)?.overhang).toMatchObject({ left: 14, right: 0 });
  });

  it('never adds feet under the overhang', () => {
    const bins = [bin(0, 0, 2, 12), bin(2, 0, 2, 12), bin(4, 0, 2, 12)];
    const l = layout(7, 12, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const p of result.placements) expect(p.overhang.feet).toBe(false);
  });
});

describe('resolveExpandToFit — span growth', () => {
  it('grows past gaps to the drawer edge when nothing blocks', () => {
    // Three 2u bins packed at the left of a 7u drawer still reach x=7.
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4), bin(4, 0, 2, 4)];
    const l = layout(7, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const body = bodyX(placementFor(result.placements, bins[2].id), 2);
    expect(body.end).toBeCloseTo(294, 6);
  });

  it('stops at a neighbouring bin instead of the wall', () => {
    const selected = [bin(0, 0, 2, 4), bin(2, 0, 2, 4)];
    const blocker = bin(6, 0, 1, 4);
    const all = [...selected, blocker];
    const l = layout(7, 4, { bins: all });
    const result = resolveExpandToFit(
      all,
      selected.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Span is 0..6u = 252mm over two bins → 126mm each, not 147mm.
    const body = bodyX(placementFor(result.placements, selected[0].id), 2);
    expect(body.end - body.start).toBeCloseTo(126, 6);
  });

  it("stops at a slanted neighbour's end support", () => {
    const selected = [bin(0, 0, 2, 4), bin(2, 0, 2, 4)];
    const slanted = bin(6, 0, 1, 4, {
      height: heightUnits(6),
      slant: { angleDeg: 45, side: 'left', endSupport: true },
    });
    const all = [...selected, slanted];
    const result = resolveExpandToFit(
      all,
      selected.map((b) => b.id),
      layout(7, 4, { bins: all }),
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const body = bodyX(placementFor(result.placements, selected[0].id), 2);
    expect(body.end - body.start).toBeCloseTo(105, 6);
  });

  it('claims baseplate padding when the span reaches a drawer edge', () => {
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4), bin(4, 0, 2, 4)];
    const l = layout(7, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      baseplate({ paddingLeft: mm(6), paddingRight: mm(6) })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 294 + 12 = 306mm over three bins → 102mm each.
    for (const b of bins) {
      const body = bodyX(placementFor(result.placements, b.id), 2);
      expect(body.end - body.start).toBeCloseTo(102, 6);
    }
  });
});

describe('resolveExpandToFit — single bin', () => {
  it('absorbs the gap around one bin', () => {
    const selected = bin(0, 0, 2, 4);
    const blocker = bin(3, 0, 1, 4);
    const all = [selected, blocker];
    const l = layout(7, 4, { bins: all });
    const result = resolveExpandToFit(all, [selected.id], l, undefined);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Span 0..3u = 126mm; a 2u socket leaves 42mm of slack, capped per side at 21.
    const body = bodyX(result.placements[0], 2);
    expect(body.start).toBeCloseTo(0, 6);
    expect(body.end).toBeCloseTo(126, 6);
  });
});

describe('resolveExpandToFit — blocked', () => {
  it('reports no-slack when the bins already meet their neighbours', () => {
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4)];
    const l = layout(4, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result).toEqual({ ok: false, reason: 'no-slack' });
  });

  it('reports locked when any selected bin has its size frozen', () => {
    // A 2u pair in a 5u drawer has slack, so only the lock can block this.
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4, { locked: true })];
    const l = layout(5, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result).toEqual({ ok: false, reason: 'locked' });
  });

  it('reports slack-exceeds-overhang when the bins are too small for the span', () => {
    // One 1u bin in a 7u drawer: 294 - 42 = 252mm of slack, 126 per side.
    const only = bin(0, 0, 1, 4);
    const l = layout(7, 4, { bins: [only] });
    const result = resolveExpandToFit([only], [only.id], l, undefined);
    expect(result).toEqual({ ok: false, reason: 'slack-exceeds-overhang' });
  });

  // Sub-millimetre padding on an exactly-filled grid: the span starts off-grid
  // and each share (0.67mm) is a fraction of a half-unit, so no legal socket
  // origin fits its slice. Distinct from 'ragged' — the selection is fine, the
  // arithmetic just has nowhere to put the feet.
  it('reports no-grid-alignment when the slack cannot hold a socket origin', () => {
    const bins = [bin(0, 0, 1, 4), bin(1, 0, 1, 4), bin(2, 0, 1, 4)];
    const l = layout(3, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      baseplate({ paddingLeft: mm(1), paddingRight: mm(1) })
    );
    expect(result).toEqual({ ok: false, reason: 'no-grid-alignment' });
  });

  it('rejects a ragged (non-grid) selection', () => {
    // L-shape: lanes imply a 2x2 grid but only 3 bins are present.
    const bins = [bin(0, 0, 1, 1), bin(1, 0, 1, 1), bin(0, 1, 1, 1)];
    const l = layout(7, 7, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result).toEqual({ ok: false, reason: 'ragged' });
  });

  it('rejects a selection spanning two layers', () => {
    const other = layerId('layer-2');
    const a = bin(0, 0, 1, 1);
    const b = bin(2, 0, 1, 1, { layerId: other });
    const l = layout(7, 7, {
      bins: [a, b],
      layers: [
        { id: LAYER, name: 'L1', height: heightUnits(6) },
        { id: other, name: 'L2', height: heightUnits(6) },
      ],
    });
    const result = resolveExpandToFit([a, b], [a.id, b.id], l, undefined);
    expect(result).toEqual({ ok: false, reason: 'ragged' });
  });

  it('ignores staging bins', () => {
    const staged = bin(0, 0, 1, 1, { layerId: STAGING_ID });
    const l = layout(7, 7, { bins: [staged] });
    const result = resolveExpandToFit([staged], [staged.id], l, undefined);
    expect(result).toEqual({ ok: false, reason: 'ragged' });
  });

  it('rejects a column whose bins differ in width', () => {
    const bins = [bin(0, 0, 1, 1), bin(0, 2, 2, 1)];
    const l = layout(7, 7, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result).toEqual({ ok: false, reason: 'ragged' });
  });
});

describe('resolveExpandToFit — invariants', () => {
  // The property that makes zero gaps structural rather than a rounding
  // accident: the body always spans its slice, whatever the socket position.
  // Drawer width scales with the count so the per-bin slack stays inside the
  // 21mm cap: n bins of 1.5u (63mm) in a 2n-unit drawer leaves 21mm each.
  it('tiles exactly for every column count', () => {
    for (const n of [2, 3, 4, 5]) {
      const bins = Array.from({ length: n }, (_, i) => bin(i * 1.5, 0, 1.5, 4));
      const l = layout(n * 2, 4, { bins });
      const result = resolveExpandToFit(
        bins,
        bins.map((b) => b.id),
        l,
        undefined
      );
      expect(result.ok, `n=${n}`).toBe(true);
      if (!result.ok) continue;
      const bodies = bins.map((b) => bodyX(placementFor(result.placements, b.id), 1.5));
      // Seams meet exactly, and the run covers the whole drawer.
      expect(bodies[0].start, `n=${n} start`).toBeCloseTo(0, 6);
      for (let i = 1; i < bodies.length; i++) {
        expect(bodies[i].start, `n=${n} seam ${i}`).toBeCloseTo(bodies[i - 1].end, 6);
      }
      expect(bodies[bodies.length - 1].end, `n=${n} end`).toBeCloseTo(n * 2 * 42, 6);
    }
  });

  it('keeps every side within the 21mm outward cap', () => {
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4), bin(4, 0, 2, 4)];
    const l = layout(7, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const p of result.placements) {
      for (const side of [p.overhang.left, p.overhang.right, p.overhang.front, p.overhang.back]) {
        expect(side).toBeGreaterThanOrEqual(0);
        expect(side).toBeLessThanOrEqual(21);
      }
    }
  });

  it('leaves an axis with no slack untouched', () => {
    // 7 wide (slack) x 4 deep (exactly filled): only X should gain overhang.
    const bins = [bin(0, 0, 2, 4), bin(2, 0, 2, 4), bin(4, 0, 2, 4)];
    const l = layout(7, 4, { bins });
    const result = resolveExpandToFit(
      bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const p of result.placements) {
      expect(p.overhang.front).toBeCloseTo(0, 6);
      expect(p.overhang.back).toBeCloseTo(0, 6);
      expect(p.y).toBe(0);
    }
  });
});

describe('resolveExpandToFit and the resting stack', () => {
  const UPPER = layerId('layer-2');
  // Expanding three 2-unit columns across 7 units moves the third to x = 5,
  // under a bin on the layer above that sat on the plate at x = 6.
  const run = (third: Partial<Bin>, upperHeight: number) => {
    const bins = [bin(0, 0, 2, 12), bin(2, 0, 2, 12), bin(4, 0, 2, 12, third)];
    const upper = bin(6, 0, 1, 1, { layerId: UPPER, height: heightUnits(upperHeight) });
    const l = layout(7, 12, {
      bins: [...bins, upper],
      layers: [
        { id: LAYER, name: 'L1', height: heightUnits(3) },
        { id: UPPER, name: 'L2', height: heightUnits(3) },
      ],
    });
    return resolveExpandToFit(
      l.bins,
      bins.map((b) => b.id),
      l,
      undefined
    );
  };

  it('refuses a shift that lifts a stacked bin past the drawer top', () => {
    // 3u + 4u passes the 6u drawer.
    expect(run({}, 4)).toEqual({ ok: false, reason: 'lifts-stack' });
    expect(run({}, 3).ok).toBe(true);
  });

  it('still expands a bin in a stack that is already over the drawer', () => {
    // A 5u bin under a 4u one is 9u in an 8u drawer. Expanding the upper bin
    // keeps its socket where it is, so the overflow does not change.
    const lower = bin(0, 0, 2, 1, { height: heightUnits(5) });
    const upper = bin(0.5, 0, 1, 1, { layerId: UPPER, height: heightUnits(4) });
    const l = layout(2, 1, {
      bins: [lower, upper],
      drawer: { width: gridUnits(2), depth: gridUnits(1), height: heightUnits(8) },
      layers: [
        { id: LAYER, name: 'L1', height: heightUnits(3) },
        { id: UPPER, name: 'L2', height: heightUnits(3) },
      ],
    });
    const result = resolveExpandToFit(l.bins, [upper.id], l, undefined);
    expect(result.ok).toBe(true);
  });

  it('refuses a shift that sets a stacked bin down on reserved clearance', () => {
    // It would land on the third bin's 2u of clearance, still inside the drawer.
    expect(run({ clearanceHeight: heightUnits(2) }, 1)).toEqual({
      ok: false,
      reason: 'rests-on-clearance',
    });
  });
});

describe('resolveExpandToFit: a custom shape', () => {
  // A 2x2 L: its back-right unit is empty.
  const cellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  };

  const only = (bins: Bin[], width: number, depth: number) => {
    const l = layout(width, depth, { bins });
    return resolveExpandToFit(l.bins, [bins[0].id], l, undefined);
  };

  it('centers in its space when its empty cells are free', () => {
    const result = only([bin(0, 0, 2, 2, { cellMask })], 3, 2);
    expect(result.ok && result.placements[0].x).toBe(0.5);
  });

  it('stays clear of a bin that stands in its empty cells', () => {
    const result = only([bin(0, 0, 2, 2, { cellMask }), bin(1, 1, 1, 1)], 2.5, 2);
    expect(result.ok && result.placements[0]).toMatchObject({
      x: 0,
      y: 0,
      overhang: { right: 21 },
    });
  });

  it('moves on one axis alone when the other would hit a neighbour', () => {
    const result = only([bin(0, 0, 2, 2, { cellMask }), bin(1.5, 1, 0.5, 1)], 3, 2.5);
    expect(result.ok && result.placements[0]).toMatchObject({
      x: 0.5,
      y: 0,
      overhang: { left: 21, right: 21, front: 0, back: 21 },
    });
  });

  it('keeps its grown walls off a neighbour that its cells already clear', () => {
    // At y 0.5 the cells clear the neighbour, but the right wall of the lower arm would reach it.
    const result = only([bin(1, 0, 2, 2, { cellMask }), bin(2.5, 1, 0.5, 1)], 3, 2.5);
    expect(result.ok && result.placements[0]).toMatchObject({
      x: 0.5,
      y: 0,
      overhang: { left: 21, right: 21, back: 21 },
    });
  });

  it('refuses when its grown walls reach a neighbour in each place', () => {
    const result = only([bin(1, 0, 2, 2, { cellMask }), bin(2.5, 0.5, 0.5, 1)], 3, 2);
    expect(result).toEqual({ ok: false, reason: 'no-grid-alignment' });
  });

  it('tries each place in its share of a row', () => {
    const row = [bin(0, 0, 2, 2), bin(2, 0, 2, 2, { cellMask }), bin(4, 0, 2, 2)];
    const l = layout(7.5, 2, { bins: [...row, bin(3.5, 1, 0.5, 1)] });
    const result = resolveExpandToFit(
      l.bins,
      row.map((b) => b.id),
      l,
      undefined
    );
    if (!result.ok) throw new Error(result.reason);
    expect(placementFor(result.placements, row[1].id)).toMatchObject({
      x: 2.5,
      overhang: { left: 0, right: 21 },
    });
  });
});

describe('resolveExpandToFit: the walls of the neighbors', () => {
  const grown = { enabled: true, left: 0, right: 0, front: 0, back: 0, feet: false };
  const expand = (bins: Bin[], l: Layout, plate?: StoredBaseplateParams): ExpandPlacement => {
    const result = resolveExpandToFit(bins, [bins[0].id], l, plate);
    if (!result.ok) throw new Error(result.reason);
    return result.placements[0];
  };

  it('stops at the walls of a neighbor that is already expanded', () => {
    const bins = [bin(0, 0, 1, 1), bin(2, 0, 1, 1, { overhang: { ...grown, left: 21 } })];
    const placed = expand(bins, layout(3, 1, { bins }));
    expect(bodyX(placed, 1)).toEqual({ start: 0, end: 63 });
  });

  it('has no slack once an expanded neighbor fills the gap', () => {
    const bins = [bin(0, 0, 1, 1), bin(1.5, 0, 1, 1, { overhang: { ...grown, left: 21 } })];
    const result = resolveExpandToFit(bins, [bins[0].id], layout(2.5, 1, { bins }), undefined);
    expect(result).toEqual({ ok: false, reason: 'no-slack' });
  });

  it('gives two bins that expand one after the other no shared space', () => {
    const start = [bin(0, 0, 2, 1), bin(3, 0, 2, 1)];
    const l = layout(5, 1, { bins: start });
    const first = expand(start, l);
    const after = [{ ...start[0], x: gridUnits(first.x), overhang: first.overhang }, start[1]];
    const second = resolveExpandToFit(after, [start[1].id], { ...l, bins: after }, undefined);
    expect(second).toEqual({ ok: false, reason: 'no-slack' });
  });

  it('keeps its corner off a bin that stands diagonally', () => {
    const bins = [bin(0, 0, 1, 1), bin(1, 1, 0.5, 0.5)];
    const placed = expand(bins, layout(1.5, 1.5, { bins }));
    expect(bodyX(placed, 1)).toEqual({ start: 0, end: 63 });
    expect(placed.y).toBe(0);
    expect(placed.overhang).toMatchObject({ front: 0, back: 0 });
  });

  it('stops at the walls that the design of a neighbor gives it, as the neighbor stands', () => {
    // The design leans out 21 mm to its right, and half a turn puts that side on the left.
    registerLinkedSlantResolver(() => ({
      width: 1,
      depth: 1,
      overhangMm: { left: 0, right: 21, front: 0, back: 0 },
    }));
    onTestFinished(() => registerLinkedSlantResolver(null));
    const linkedDesignId = designId('d_wide');
    const bins = [bin(0, 0, 1, 1), bin(2, 0, 1, 1, { linkedDesignId, halfTurned: true })];
    expect(bodyX(expand(bins, layout(3, 1, { bins })), 1)).toEqual({ start: 0, end: 63 });
  });

  it('refuses to close a gap in the selection that the walls of a neighbor reach into', () => {
    const row = [bin(0, 0, 1, 1), bin(2, 0, 1, 1)];
    const ids = row.map((b) => b.id);
    const run = (front: number): ExpandResult => {
      const bins = [...row, bin(1, 1, 1, 1, { overhang: { ...grown, front } })];
      return resolveExpandToFit(bins, ids, layout(3, 2, { bins }), undefined);
    };
    expect(run(0).ok).toBe(true);
    expect(run(10)).toEqual({ ok: false, reason: 'no-grid-alignment' });
  });

  it('keeps the parts of a turned holder clear, whatever overhang its placement has', () => {
    // The parts stand 21 mm out of the back, which a quarter turn puts on the left.
    registerLinkedSlantResolver(() => ({
      kind: 'assembly',
      blocked: true,
      width: 2,
      depth: 1,
      overhangMm: { left: 0, right: 0, front: 0, back: 21 },
    }));
    onTestFinished(() => registerLinkedSlantResolver(null));
    const holder = { linkedDesignId: designId('d_holder'), overhang: { ...grown, left: 10 } };
    const bins = [bin(0, 0, 1, 2), bin(2, 0, 1, 2, holder)];
    expect(bodyX(expand(bins, layout(3, 2, { bins })), 1)).toEqual({ start: 0, end: 63 });
  });

  it('keeps the walls of a custom shape off an expanded bin in its empty cells', () => {
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const nested = bin(1.5, 1, 0.5, 1, { overhang: { ...grown, left: 10 } });
    const bins = [bin(0, 0, 2, 2, { cellMask }), nested];
    // At x 0.5 the back arm would end at 63 mm, and the walls of the nested bin start at 53 mm.
    expect(expand(bins, layout(2.5, 2, { bins })).x).toBe(0);
  });
});
