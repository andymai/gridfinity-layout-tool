import { describe, expect, it } from 'vitest';
import type { Bin } from '@/core/types';
import { GRIDFINITY_SPEC } from '@/shared/printSettings';
import { INSPIRATION_LAYOUTS } from './index';

function overlaps(a: Bin, b: Bin): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.depth && b.y < a.y + a.depth;
}

describe('INSPIRATION_LAYOUTS', () => {
  it('gives every layout its own id', () => {
    const ids = INSPIRATION_LAYOUTS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(INSPIRATION_LAYOUTS.map((l) => [l.id, l.layout] as const))(
    '%s keeps its bins inside the drawer, apart from each other',
    (_id, layout) => {
      for (const bin of layout.bins) {
        expect(bin.x).toBeGreaterThanOrEqual(0);
        expect(bin.y).toBeGreaterThanOrEqual(0);
        expect(bin.x + bin.width).toBeLessThanOrEqual(layout.drawer.width);
        expect(bin.y + bin.depth).toBeLessThanOrEqual(layout.drawer.depth);
      }
      const clashes = layout.bins.flatMap((a, i) =>
        layout.bins
          .slice(i + 1)
          .filter((b) => b.layerId === a.layerId && overlaps(a, b))
          .map((b) => `${a.label} / ${b.label}`)
      );
      expect(clashes).toEqual([]);
    }
  );

  it('stands a sleeved card in each card bin with more than half of it above the rim', () => {
    const layout = INSPIRATION_LAYOUTS.find((l) => l.id === 'card-collection')?.layout;
    expect(layout).toBeDefined();
    if (!layout) return;
    const sleeve = { width: 66, height: 91 };
    const wallMm = 1.2;
    const cardTopMm = GRIDFINITY_SPEC.BASE_HEIGHT + sleeve.height;
    expect(layout.drawer.height * layout.heightUnitMm).toBeGreaterThan(cardTopMm);

    const cardBins = layout.bins.filter((b) => b.depth === 3);
    expect(cardBins).toHaveLength(8);
    for (const bin of cardBins) {
      const insideWidth = bin.width * layout.gridUnitMm - GRIDFINITY_SPEC.TOLERANCE - 2 * wallMm;
      expect(insideWidth).toBeGreaterThan(sleeve.width);
      const rimMm = bin.height * layout.heightUnitMm + GRIDFINITY_SPEC.LIP_HEIGHT;
      expect(cardTopMm - rimMm).toBeGreaterThan(sleeve.height / 2);
    }
  });
});
