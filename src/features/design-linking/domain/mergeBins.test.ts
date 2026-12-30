import { describe, it, expect } from 'vitest';
import { planMergedBin } from './mergeBins';
import { createTestBin, createTestLayout, expectOk, expectErr } from '@/test/testUtils';
import { UNEVEN_MERGED_BIN } from '@/test/mergedBin';
import type { Bin } from '@/core/types';
import { validateParamsCompartments } from '@/features/bin-designer';
import { compartmentInterior, dividerBounds } from '@/shared/utils/compartmentCavities';
import { validateDesignerShare } from '../../../../api/_lib/designerValidation.js';
import { binId, gridUnits, heightUnits, layerId, mm } from '@/core/types';

function bin(
  id: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  overrides: Partial<Bin> = {}
): Bin {
  return createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    ...overrides,
  });
}

describe('planMergedBin', () => {
  const layout = createTestLayout();

  it('rejects an empty selection', () => {
    expect(expectErr(planMergedBin([], layout)).kind).toBe('too-few-bins');
  });

  it('rejects a single bin, which would only copy it into one compartment', () => {
    const reason = expectErr(planMergedBin([bin('a', 0, 0, 1, 1)], layout));

    expect(reason.kind).toBe('too-few-bins');
    if (reason.kind === 'too-few-bins') expect(reason.count).toBe(1);
  });

  it('maps two side-by-side bins onto a 2x1 compartment grid', () => {
    const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

    expect(plan.params.width).toBe(2);
    expect(plan.params.depth).toBe(1);
    expect(plan.params.compartments.cols).toBe(2);
    expect(plan.params.compartments.rows).toBe(1);
    expect(plan.params.compartments.cells).toEqual([0, 1]);
    expect(plan.isRectangular).toBe(true);
    expect(plan.compartmentCount).toBe(2);
  });

  it('is translation invariant — the bounding box, not the drawer origin, sets the footprint', () => {
    const atOrigin = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));
    const offset = expectOk(planMergedBin([bin('a', 3, 2, 1, 1), bin('b', 4, 2, 1, 1)], layout));

    expect(offset.params.width).toBe(atOrigin.params.width);
    expect(offset.params.compartments).toEqual(atOrigin.params.compartments);
  });

  describe('cell resolution', () => {
    it('coarsens to the GCD so whole-unit bins do not burn compartment columns', () => {
      // Four grid units wide, but every edge lands on a 2-unit boundary.
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 2, 1), bin('b', 2, 0, 2, 1)], layout));

      expect(plan.params.width).toBe(4);
      expect(plan.params.compartments.cols).toBe(2);
    });

    it('falls to half-unit cells when a bin edge needs them', () => {
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 0.5, 1), bin('b', 0.5, 0, 1.5, 1)], layout)
      );

      expect(plan.params.width).toBe(2);
      expect(plan.params.compartments.cols).toBe(4);
      expect(plan.params.compartments.cells).toEqual([0, 1, 1, 1]);
    });

    it('resolves each axis independently', () => {
      // X needs half-units; Y is happy at 1 unit.
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 0.5, 2), bin('b', 0.5, 0, 0.5, 2)], layout)
      );

      expect(plan.params.compartments.cols).toBe(2);
      expect(plan.params.compartments.rows).toBe(1);
    });
  });

  describe('blocked selections', () => {
    it('blocks when the cell grid exceeds MAX_COMPARTMENT_GRID', () => {
      // 7 units of half-bins = 14 columns, over the limit of 12.
      const bins = Array.from({ length: 14 }, (_, i) => bin(`b${i}`, i * 0.5, 0, 0.5, 1));
      const reason = expectErr(planMergedBin(bins, layout));

      expect(reason.kind).toBe('grid-overflow');
      if (reason.kind === 'grid-overflow') {
        expect(reason.cols).toBe(14);
        expect(reason.max).toBe(12);
      }
    });

    it('blocks a footprint past MAX_DIMENSION', () => {
      const wide = createTestLayout({
        drawer: { width: gridUnits(60), depth: gridUnits(8), height: heightUnits(12) },
      });
      // Two 26-unit bins: a 52-unit span whose GCD keeps the grid at 2 columns,
      // so this reaches the size cap rather than tripping grid-overflow first.
      const reason = expectErr(
        planMergedBin([bin('a', 0, 0, 26, 1), bin('b', 26, 0, 26, 1)], wide)
      );

      expect(reason.kind).toBe('too-large');
    });

    it('blocks a footprint past MAX_FOOTPRINT', () => {
      const big = createTestLayout({
        drawer: { width: gridUnits(40), depth: gridUnits(40), height: heightUnits(12) },
      });
      // 40 × 33 is 1320 square units, past 1024, while each side is within 50.
      const reason = expectErr(
        planMergedBin([bin('a', 0, 0, 20, 33), bin('b', 20, 0, 20, 33)], big)
      );

      expect(reason).toEqual({ kind: 'footprint-too-large', width: 40, depth: 33, max: 1024 });
    });

    it('allows a 50 × 20 rectangle', () => {
      const wide = createTestLayout({
        drawer: { width: gridUnits(50), depth: gridUnits(20), height: heightUnits(12) },
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 25, 20), bin('b', 25, 0, 25, 20)], wide));

      expect(plan.params.width).toBe(50);
      expect(plan.params.depth).toBe(20);
    });

    it('allows a rectangle up to MAX_DIMENSION, since no cellMask caps it at 10', () => {
      const wide = createTestLayout({
        drawer: { width: gridUnits(40), depth: gridUnits(8), height: heightUnits(12) },
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 8, 1), bin('b', 8, 0, 8, 1)], wide));

      expect(plan.params.width).toBe(16);
      expect(plan.params.cellMask).toBeUndefined();
    });
  });

  describe('gaps', () => {
    it('turns an uncovered cell into its own compartment and flags the selection', () => {
      // Bottom-right unit empty.
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 2, 1), bin('b', 0, 1, 1, 1), bin('c', 1, 1, 2, 1)], layout)
      );

      expect(plan.isRectangular).toBe(false);
      expect(plan.warnings.gapCompartmentCount).toBe(1);
      expect(plan.params.compartments.cols).toBe(3);
      // Every cell belongs to some compartment — no holes, no cellMask.
      expect(plan.params.compartments.cells).toHaveLength(6);
      expect(plan.params.cellMask).toBeUndefined();
    });

    it('extends a gap rectangle sideways rather than emitting one per cell', () => {
      // 3x2 bounding box; the top row's right two cells are uncovered.
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 3, 1), bin('b', 0, 1, 1, 1)], layout));

      expect(plan.warnings.gapCompartmentCount).toBe(1);
      expect(plan.compartmentCount).toBe(3);
    });

    it('extends a gap rectangle downwards too, not just along the row', () => {
      // 3x2 bounding box with a full-height 1x2 channel down the middle. The
      // stacked 1x1 bins on the left are what force two rows — two bins each
      // spanning the full depth would coarsen the Y axis to a single row.
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 0, 1, 1, 1), bin('c', 2, 0, 1, 2)], layout)
      );

      expect(plan.params.compartments.cols).toBe(3);
      expect(plan.params.compartments.rows).toBe(2);
      // One 1x2 gap compartment, not two stacked single cells.
      expect(plan.warnings.gapCompartmentCount).toBe(1);
      expect(plan.compartmentCount).toBe(4);

      // And it really is one compartment spanning both rows.
      const { cells, cols } = plan.params.compartments;
      expect(cells[1]).toBe(cells[cols + 1]);
    });

    it('reports which compartment IDs are gaps, renumbered to match cells', () => {
      // 3x2 with the bottom-right unit empty.
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 2, 1), bin('b', 0, 1, 1, 1), bin('c', 1, 1, 2, 1)], layout)
      );

      expect(plan.gapCompartmentIds).toHaveLength(1);
      // The ID has to index `cells` directly, i.e. it must be post-normalize.
      const gapId = plan.gapCompartmentIds[0];
      expect(plan.params.compartments.cells).toContain(gapId);
      // Bottom row, rightmost column is the empty unit.
      const { cells, cols } = plan.params.compartments;
      expect(cells[cols - 1]).toBe(gapId);
    });

    it('reports no gap IDs for a selection that tiles its bounding box', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.gapCompartmentIds).toEqual([]);
    });

    it('never emits a cellMask, because a masked bin would export undivided', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 2, 2, 1, 1)], layout));

      expect(plan.params.cellMask).toBeUndefined();
      expect(plan.isRectangular).toBe(false);
    });
  });

  describe('height', () => {
    it('takes the tallest bin and reports the ones raised to meet it', () => {
      const plan = expectOk(
        planMergedBin(
          [
            bin('short', 0, 0, 1, 1, { height: heightUnits(3) }),
            bin('tall', 1, 0, 1, 1, { height: heightUnits(6) }),
          ],
          layout
        )
      );

      expect(plan.params.height).toBe(6);
      expect(plan.warnings.raisedHeightBinIds).toEqual([binId('short')]);
    });

    it('reports nothing raised when heights already agree', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.warnings.raisedHeightBinIds).toEqual([]);
    });
  });

  describe('labels', () => {
    it('carries bin labels onto their compartments and enables tabs', () => {
      const plan = expectOk(
        planMergedBin(
          [bin('a', 0, 0, 1, 1, { label: 'Screws' }), bin('b', 1, 0, 1, 1, { label: 'Nuts' })],
          layout
        )
      );

      expect(plan.params.compartments.compartmentTexts).toEqual(['Screws', 'Nuts']);
      expect(plan.params.label.enabled).toBe(true);
    });

    it('keeps texts aligned with cells when scan order renumbers compartments', () => {
      // Listed top-row-first, but cells are built bottom-row-first, so the
      // compartment IDs come out in a different order than the input array.
      const plan = expectOk(
        planMergedBin(
          [
            bin('top', 0, 1, 1, 1, { label: 'TOP' }),
            bin('bottom', 0, 0, 1, 1, { label: 'BOTTOM' }),
          ],
          layout
        )
      );

      const { cells, compartmentTexts } = plan.params.compartments;
      // cells is row-major with row 0 at the bottom.
      expect(compartmentTexts?.[cells[0]]).toBe('BOTTOM');
      expect(compartmentTexts?.[cells[1]]).toBe('TOP');
    });

    it('leaves tabs off when no bin carries a label', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.params.label.enabled).toBe(false);
      expect(plan.params.compartments.compartmentTexts).toBeUndefined();
    });
  });

  describe('warnings', () => {
    it('reports bins whose linked design geometry cannot be carried', () => {
      const plan = expectOk(
        planMergedBin(
          [
            bin('plain', 0, 0, 1, 1),
            bin('linked', 1, 0, 1, 1, { linkedDesignId: 'design_1' as Bin['linkedDesignId'] }),
          ],
          layout
        )
      );

      expect(plan.warnings.linkedDesignBinIds).toEqual([binId('linked')]);
    });
  });

  describe('print bed', () => {
    it('enables split connectors when the piece overruns the bed', () => {
      const small = createTestLayout({
        printBedSize: mm(180),
        drawer: { width: gridUnits(20), depth: gridUnits(8), height: heightUnits(12) },
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 4, 1), bin('b', 4, 0, 4, 1)], small));

      expect(plan.warnings.splitEnabled).toBe(true);
      expect(plan.params.splitConnectors?.enabled).toBe(true);
      expect(plan.params.splitConnectors?.wallConnector).toBe('key');
    });

    it('leaves them alone when the piece fits', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.warnings.splitEnabled).toBe(false);
    });

    it('lets the piece lie across a non-square bed', () => {
      const bed = createTestLayout({
        printBedSize: mm(256),
        printBedDepth: mm(210),
        drawer: { width: gridUnits(20), depth: gridUnits(20), height: heightUnits(12) },
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 4, 3), bin('b', 0, 3, 4, 3)], bed));

      expect(plan.warnings.splitEnabled).toBe(false);
    });

    it('checks depth against printBedDepth on a non-square bed', () => {
      const shallow = createTestLayout({
        printBedSize: mm(400),
        printBedDepth: mm(120),
        drawer: { width: gridUnits(20), depth: gridUnits(20), height: heightUnits(12) },
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 4, 2), bin('b', 0, 2, 4, 2)], shallow));

      expect(plan.warnings.splitEnabled).toBe(true);
    });
  });

  describe('layout settings', () => {
    it('copies the grid and height pitch off the layout, not the drawer', () => {
      const custom = createTestLayout({
        gridUnitMm: mm(40),
        gridUnitMmY: mm(35),
        heightUnitMm: mm(6),
      });
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], custom));

      expect(plan.params.gridUnitMm).toBe(40);
      expect(plan.params.gridUnitMmY).toBe(35);
      expect(plan.params.heightUnitMm).toBe(6);
    });

    it('falls back to a square Y pitch when the layout has none', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.params.gridUnitMmY).toBe(plan.params.gridUnitMm);
    });
  });

  describe('base style', () => {
    it('defaults to a Gridfinity base', () => {
      const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

      expect(plan.params.base.style).toBe('standard');
    });

    it('produces a socketless insert when asked for flat', () => {
      const plan = expectOk(
        planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout, { baseStyle: 'flat' })
      );

      expect(plan.params.base.style).toBe('flat');
    });
  });

  it('uses the designer default divider thickness', () => {
    const plan = expectOk(planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout));

    expect(plan.params.compartments.thickness).toBe(1.2);
  });

  it('takes an explicit divider thickness', () => {
    const plan = expectOk(
      planMergedBin([bin('a', 0, 0, 1, 1), bin('b', 1, 0, 1, 1)], layout, {
        dividerThickness: 2.4,
      })
    );

    expect(plan.params.compartments.thickness).toBe(2.4);
  });

  describe('height', () => {
    it('defaults to the tallest bin, the only value that cannot crop what one holds', () => {
      const plan = expectOk(
        planMergedBin(
          [
            bin('a', 0, 0, 1, 1, { height: heightUnits(3) }),
            bin('b', 1, 0, 1, 1, { height: heightUnits(6) }),
          ],
          layout
        )
      );

      expect(plan.params.height).toBe(6);
      expect(plan.warnings.raisedHeightBinIds).toEqual([binId('a')]);
    });

    it('takes an explicit height and reports every bin it raises', () => {
      const plan = expectOk(
        planMergedBin(
          [
            bin('a', 0, 0, 1, 1, { height: heightUnits(3) }),
            bin('b', 1, 0, 1, 1, { height: heightUnits(6) }),
          ],
          layout,
          { heightUnits: 9 }
        )
      );

      expect(plan.params.height).toBe(9);
      expect(plan.warnings.raisedHeightBinIds).toEqual([binId('a'), binId('b')]);
    });
  });

  describe('bins on uneven grid lines', () => {
    const column = [bin('front', 0, 0, 1, 6), bin('back', 0, 6, 1, 7)];
    const four = [
      bin('a', 0, 0, 5, 3.5, { label: 'A' }),
      bin('b', 5, 0, 7, 3.5, { label: 'B' }),
      bin('c', 0, 3.5, 3.5, 6, { label: 'C' }),
      bin('d', 3.5, 3.5, 8.5, 6, { label: 'D' }),
    ];

    it.each([
      ['two bins in a column', column, 1, 11, 1],
      ['four bins on 12 x 9.5 units', four, 12, 11, 4],
    ])('gives each of %s its share of the inside', (_, bins, cols, rows, moved) => {
      const { params } = expectOk(planMergedBin(bins, layout));
      const { compartments } = params;
      expect(compartments).toMatchObject({ cols, rows });
      expect(compartments.dividerOverrides).toHaveLength(moved);

      const interior = compartmentInterior(params);
      const { innerW, innerD } = interior;
      const walls = dividerBounds(params, interior, { z0: 1, z1: 2 });
      const share = (from: number, size: number, full: number, inner: number): number =>
        (size / full) * inner -
        ((from > 0 ? 1 : 0) + (from + size < full ? 1 : 0)) * (compartments.thickness / 2);
      const opening = (boxes: typeof walls, x: number, y: number, inner: number): number => {
        const beside = boxes.filter(({ y0, y1 }) => y0 < y && y1 > y);
        const from = Math.max(-inner / 2, ...beside.map(({ x1 }) => x1).filter((x1) => x1 < x));
        const to = Math.min(inner / 2, ...beside.map(({ x0 }) => x0).filter((x0) => x0 > x));
        return to - from;
      };
      const turned = walls.map(({ x0, y0, x1, y1 }) => ({ x0: y0, y0: x0, x1: y1, y1: x1 }));
      for (const { x, y, width, depth } of bins) {
        const cx = ((x + width / 2) / params.width - 0.5) * innerW;
        const cy = ((y + depth / 2) / params.depth - 0.5) * innerD;
        const missedX = opening(walls, cx, cy, innerW) - share(x, width, params.width, innerW);
        const missedY = opening(turned, cy, cx, innerD) - share(y, depth, params.depth, innerD);
        expect(Math.max(Math.abs(missedX), Math.abs(missedY))).toBeLessThan(0.01);
      }

      expectOk(validateParamsCompartments(params));
      expect(validateDesignerShare({ type: 'designer', version: 1, params }, 2000)).toMatchObject({
        valid: true,
      });
    });

    it('gives the bin that the kernel test builds', () => {
      const bins = four.map((b) => ({ ...b, label: '' }));
      expect(expectOk(planMergedBin(bins, layout)).params).toEqual(UNEVEN_MERGED_BIN);
    });

    it('gives all pieces of one dividing line the same shift', () => {
      const { compartments } = expectOk(planMergedBin(four, layout)).params;
      const overrides = compartments.dividerOverrides ?? [];
      const pairs = overrides.map((o) => `${o.compartmentA}|${o.compartmentB}`);
      expect(pairs.sort()).toEqual(['0|2', '0|3', '1|3', '2|3']);
      expect(overrides.every((o) => o.offsetStart === o.offsetEnd)).toBe(true);
      const backOfFrontRow = overrides.filter((o) => o.compartmentA < 2);
      expect(new Set(backOfFrontRow.map((o) => o.offsetStart)).size).toBe(1);
    });

    it('counts the compartments that lose their label tab, and keeps their captions', () => {
      const plan = expectOk(planMergedBin(four, layout));
      expect(plan.warnings.withoutLabelTabCount).toBe(2);
      expect(plan.params.compartments.compartmentTexts).toEqual(['A', 'B', 'C', 'D']);
      const plain = expectOk(planMergedBin(column, layout));
      expect(plain.warnings.withoutLabelTabCount).toBe(0);
    });

    it('gives the real place of each wall for the plan', () => {
      const plan = expectOk(planMergedBin(four, layout));
      const { cells, cols } = plan.params.compartments;
      expect(plan.columnLines[cells.indexOf(1)]).toBe(5);
      expect(plan.columnLines[cells.indexOf(3) % cols]).toBe(3.5);
      expect(plan.rowLines[Math.floor(cells.indexOf(2) / cols)]).toBe(3.5);
      expect(plan.rowLines.at(-1)).toBe(9.5);
    });

    it('refuses walls that no grid can hold, with that reason', () => {
      const wide = [bin('a', 0, 0, 0.5, 1), bin('b', 0.5, 0, 0.5, 1), bin('c', 1, 0, 49, 1)];
      expect(expectErr(planMergedBin(wide, layout))).toEqual({ kind: 'no-grid', max: 12 });
    });
  });

  describe('trapped bins', () => {
    const inside = bin('trapped', 1, 0, 1, 1);
    const chosenPair = [bin('a', 0, 0, 1, 1), bin('c', 2, 0, 1, 1)];

    it('reports an unchosen bin standing inside the footprint', () => {
      // The piece spans x 0..3, so 'trapped' at x=1 is built straight through.
      const plan = expectOk(
        planMergedBin(chosenPair, createTestLayout({ bins: [...chosenPair, inside] }))
      );

      expect(plan.warnings.trappedBinIds).toEqual([binId('trapped')]);
    });

    it('ignores bins outside the footprint', () => {
      const outside = bin('outside', 8, 0, 1, 1);
      const plan = expectOk(
        planMergedBin(chosenPair, createTestLayout({ bins: [...chosenPair, outside] }))
      );

      expect(plan.warnings.trappedBinIds).toEqual([]);
    });

    it('ignores bins on other layers, which sit at a different height', () => {
      const elsewhere = bin('other-layer', 1, 0, 1, 1, { layerId: layerId('layer2') });
      const plan = expectOk(
        planMergedBin(chosenPair, createTestLayout({ bins: [...chosenPair, elsewhere] }))
      );

      expect(plan.warnings.trappedBinIds).toEqual([]);
    });

    it('never reports a chosen bin as trapped', () => {
      const three = [...chosenPair, inside];
      const plan = expectOk(planMergedBin(three, createTestLayout({ bins: three })));

      expect(plan.warnings.trappedBinIds).toEqual([]);
    });

    it('treats a merely touching bin as clear, not trapped', () => {
      // Edge-adjacent at x=3 shares a boundary but no area.
      const touching = bin('touching', 3, 0, 1, 1);
      const plan = expectOk(
        planMergedBin(chosenPair, createTestLayout({ bins: [...chosenPair, touching] }))
      );

      expect(plan.warnings.trappedBinIds).toEqual([]);
    });
  });
});
