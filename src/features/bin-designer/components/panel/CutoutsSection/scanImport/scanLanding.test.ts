import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { getRotatedBounds } from '../geometryCore';
import type { ParsedCutoutSpec } from '../svgImport/types';
import { MIN_MATERIAL_MM } from '../pocketChecks';
import { landingTools, planScanLanding } from './scanLanding';

const bin = (width: number, depth: number): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width,
  depth,
  cutouts: [],
});

function spec(partial: Partial<ParsedCutoutSpec> = {}): ParsedCutoutSpec {
  return {
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cornerRadius: 0,
    rotation: 0,
    ...partial,
  };
}

const OPTIONS = { grow: true, halfGridMode: false } as const;

const corner = (x: number, y: number) => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

function insideFloor(cutouts: readonly Cutout[], params: BinParams): boolean {
  const { innerW, innerD } = cutoutInterior(params);
  return cutouts.every((cutout) => {
    const b = getRotatedBounds(cutout);
    return b.minX >= -0.01 && b.minY >= -0.01 && b.maxX <= innerW + 0.01 && b.maxY <= innerD + 0.01;
  });
}

describe('planScanLanding', () => {
  it('keeps the bin for a scan that fits its floor', () => {
    const params = bin(3, 3);
    const landing = planScanLanding(params, [spec({ width: 60, depth: 20 })], OPTIONS);
    expect(landing.size).toBeNull();
    expect(landing.fits).toBe(true);
    expect(landing.board.width).toBeCloseTo(cutoutInterior(params).innerW, 6);
    expect(insideFloor(landing.cutouts, params)).toBe(true);
  });

  it('grows the bin to the smallest size that holds the scan, and lands the scan inside it', () => {
    const params = bin(2, 2);
    const landing = planScanLanding(params, [spec({ width: 190, depth: 59 })], OPTIONS);
    expect(landing.size).toEqual({ width: 5, depth: 2 });
    expect(landing.fits).toBe(true);
    const grown = { ...params, width: 5, depth: 2 };
    expect(landing.board.width).toBeCloseTo(cutoutInterior(grown).innerW, 6);
    expect(insideFloor(landing.cutouts, grown)).toBe(true);
    // One size less is too small, so 5 is the smallest.
    expect(cutoutInterior({ ...params, width: 4 }).innerW).toBeLessThan(190);
  });

  it('leaves the bin alone when it may not grow, and says that the scan hangs past the floor', () => {
    const params = bin(2, 2);
    const landing = planScanLanding(params, [spec({ width: 190, depth: 59 })], {
      grow: false,
      halfGridMode: false,
    });
    expect(landing.size).toBeNull();
    expect(landing.fits).toBe(false);
  });

  it('says that a scan hangs past the floor when no bin size can hold it', () => {
    const landing = planScanLanding(bin(2, 2), [spec({ width: 5000, depth: 20 })], OPTIONS);
    expect(landing.size).toBeNull();
    expect(landing.fits).toBe(false);
  });

  it('grows in half units when the editor works in half units', () => {
    const params = bin(1, 1);
    const whole = planScanLanding(params, [spec({ width: 50, depth: 20 })], OPTIONS);
    const half = planScanLanding(params, [spec({ width: 50, depth: 20 })], {
      grow: true,
      halfGridMode: true,
    });
    expect(whole.size).toEqual({ width: 2, depth: 1 });
    expect(half.size).toEqual({ width: 1.5, depth: 1 });
  });

  it('lands several tools apart, as one group, and counts each one', () => {
    const params = bin(4, 4);
    const landing = planScanLanding(
      params,
      [spec({ width: 80, depth: 20 }), spec({ x: 100, width: 40, depth: 30 })],
      OPTIONS
    );
    expect(landing.cutouts).toHaveLength(2);
    const [a, b] = landing.cutouts.map((cutout) => getRotatedBounds(cutout));
    const apart = a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY;
    expect(apart).toBe(true);
    const groups = new Set(landing.cutouts.map((cutout) => cutout.parentGroups?.[0]));
    expect(groups.size).toBe(1);
    expect([...groups][0]).toBeTruthy();
    expect(landingTools(landing.cutouts)).toHaveLength(2);
  });

  describe('in a bin that holds cutouts already', () => {
    const old = (x: number, y: number, width: number, depth: number): Cutout =>
      ({ id: `old-${x}-${y}`, shape: 'rectangle', x, y, width, depth, rotation: 0 }) as Cutout;
    const clear = (landing: { cutouts: readonly Cutout[] }, taken: readonly Cutout[]): boolean =>
      landing.cutouts.every((fresh) => {
        const a = getRotatedBounds(fresh);
        return taken.every((before) => {
          const b = getRotatedBounds(before);
          return a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY;
        });
      });

    it('lands in the middle when the middle is free', () => {
      const params = { ...bin(4, 4), cutouts: [old(5, 5, 20, 20)] };
      const landing = planScanLanding(params, [spec({ width: 40, depth: 20 })], OPTIONS);
      const b = getRotatedBounds(landing.cutouts[0]);
      expect((b.minX + b.maxX) / 2).toBeCloseTo(landing.board.width / 2, 3);
      expect(landing.size).toBeNull();
      expect(landing.fits).toBe(true);
    });

    it('moves to free floor when the middle is taken, and keeps the bin', () => {
      const params = bin(4, 4);
      const { innerW, innerD } = cutoutInterior(params);
      const taken = [old(innerW / 2 - 20, innerD / 2 - 20, 40, 40)];
      const landing = planScanLanding(
        { ...params, cutouts: taken },
        [spec({ width: 40, depth: 20 })],
        OPTIONS
      );
      expect(landing.size).toBeNull();
      expect(landing.fits).toBe(true);
      expect(clear(landing, taken)).toBe(true);
      expect(insideFloor(landing.cutouts, params)).toBe(true);
    });

    it('grows the bin when the free floor is too small, and lands clear of the old cutouts', () => {
      const params = bin(2, 2);
      const { innerW, innerD } = cutoutInterior(params);
      const taken = [old(4, 4, innerW - 8, innerD - 8)];
      const landing = planScanLanding(
        { ...params, cutouts: taken },
        [spec({ width: 60, depth: 30 })],
        OPTIONS
      );
      expect(landing.fits).toBe(true);
      expect(clear(landing, taken)).toBe(true);
      const grown = { ...params, ...landing.size };
      expect(insideFloor(landing.cutouts, grown)).toBe(true);
      // The growth is the smaller of the two ways: 60 mm more width or 30 mm more depth.
      expect(landing.size).toEqual({ width: 2, depth: 3 });
    });

    it('grows the bin in width when that takes less floor than depth', () => {
      const params = bin(2, 2);
      const { innerW, innerD } = cutoutInterior(params);
      const taken = [old(4, 4, innerW - 8, innerD - 8)];
      const landing = planScanLanding(
        { ...params, cutouts: taken },
        [spec({ width: 30, depth: 70 })],
        OPTIONS
      );
      expect(landing.size).toEqual({ width: 3, depth: 2 });
      expect(clear(landing, taken)).toBe(true);
    });

    const gapBetween = (fresh: Cutout, before: Cutout): number => {
      const a = getRotatedBounds(fresh);
      const b = getRotatedBounds(before);
      return Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY);
    };
    const tool = spec({
      shape: 'path',
      width: 40,
      depth: 20,
      path: [corner(0, 0), corner(40, 0), corner(40, 20), corner(0, 20)],
    });

    it('moves a scan that would land a hair from an old cutout, so plastic stays between the cuts', () => {
      const params = bin(4, 4);
      const { innerW, innerD } = cutoutInterior(params);
      const taken = [old(innerW / 2 + 20.5, innerD / 2 - 10, 20, 20)];
      const landing = planScanLanding({ ...params, cutouts: taken }, [tool], OPTIONS);
      const [fresh] = landing.cutouts;
      const reach = (fresh.clearance ?? 0) + (fresh.chamferWidth ?? 0);
      expect(reach).toBeGreaterThan(0);
      expect(gapBetween(fresh, taken[0])).toBeGreaterThanOrEqual(
        MIN_MATERIAL_MM + 2 * reach - 1e-6
      );
      expect(landing.fits).toBe(true);
    });

    it('keeps the distance that the fit of an old cutout needs', () => {
      const params = bin(4, 4);
      const { innerW, innerD } = cutoutInterior(params);
      // The packer starts in the corner, so the scan goes right beside the cutout there.
      const wide = { ...old(0, 0, 30, 30), clearance: 3 };
      const middle = old(innerW / 2 - 10, innerD / 2 - 10, 20, 20);
      const landing = planScanLanding({ ...params, cutouts: [wide, middle] }, [tool], OPTIONS);
      const distance = gapBetween(landing.cutouts[0], wide);
      expect(distance).toBeGreaterThanOrEqual(MIN_MATERIAL_MM + 2 * 3 - 1e-6);
      expect(distance).toBeLessThan(MIN_MATERIAL_MM + 2 * 3 + 1);
    });

    it('lands on the old cutouts, and says so, when the bin is full and may not grow', () => {
      const params = bin(2, 2);
      const { innerW, innerD } = cutoutInterior(params);
      const taken = [old(4, 4, innerW - 8, innerD - 8)];
      const landing = planScanLanding(
        { ...params, cutouts: taken },
        [spec({ width: 60, depth: 30 })],
        {
          grow: false,
          halfGridMode: false,
        }
      );
      expect(landing.size).toBeNull();
      expect(landing.fits).toBe(false);
      expect(insideFloor(landing.cutouts, params)).toBe(true);
    });

    it('takes no notice of a hidden cutout, or of cutouts that the scan does not join', () => {
      const params = bin(4, 4);
      const { innerW, innerD } = cutoutInterior(params);
      const middle = old(innerW / 2 - 20, innerD / 2 - 20, 40, 40);
      const hidden = planScanLanding(
        { ...params, cutouts: [{ ...middle, hidden: true }] },
        [spec({ width: 40, depth: 20 })],
        OPTIONS
      );
      const other = planScanLanding(
        { ...params, cutouts: [middle] },
        [spec({ width: 40, depth: 20 })],
        {
          ...OPTIONS,
          beside: [],
        }
      );
      for (const landing of [hidden, other]) {
        const b = getRotatedBounds(landing.cutouts[0]);
        expect((b.minX + b.maxX) / 2).toBeCloseTo(landing.board.width / 2, 3);
      }
    });
  });

  it('gives a lone tool no group, and the fit that a scan starts with', () => {
    const [cutout] = planScanLanding(
      bin(3, 3),
      [
        spec({
          shape: 'path',
          width: 60,
          depth: 20,
          path: [corner(0, 0), corner(60, 0), corner(60, 20), corner(0, 20)],
        }),
      ],
      OPTIONS
    ).cutouts;
    expect(cutout.parentGroups ?? []).toEqual([]);
    expect(cutout.clearance).toBe(0.4);
    expect(cutout.chamferWidth).toBeGreaterThan(0);
  });
});

describe('landingTools', () => {
  const box = (id: string, x: number, y: number, width: number, depth: number): Cutout =>
    ({ id, shape: 'rectangle', x, y, width, depth, rotation: 0 }) as Cutout;

  it('counts an outline and the detail inside it as one tool', () => {
    const tools = landingTools([box('outer', 0, 0, 100, 40), box('detail', 10, 10, 20, 10)]);
    expect(tools.map((tool) => tool.id)).toEqual(['outer']);
  });

  it('counts tools that lie side by side, or that only overlap, one by one', () => {
    const tools = landingTools([
      box('a', 0, 0, 50, 20),
      box('b', 60, 0, 50, 20),
      box('c', 40, 10, 30, 30),
    ]);
    expect(tools.map((tool) => tool.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps one of two outlines with the same box', () => {
    const tools = landingTools([box('first', 0, 0, 50, 20), box('second', 0, 0, 50, 20)]);
    expect(tools.map((tool) => tool.id)).toEqual(['first']);
  });
});
