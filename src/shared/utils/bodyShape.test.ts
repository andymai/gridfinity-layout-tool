import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from './cellMask';
import { hashMask, isRegionFilled, maskToPolygon } from './cellMask';
import { bodyMask, bodyOverhang, bodyOverhangEnabled, withShapeOverhang } from './bodyShape';

/** A 2×2 L with its front-right cell off. */
const L: CellMask = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
};
const SIDES = { left: 4.2, right: 8.4, front: 2.1, back: 0 };

const shaped = (overhang: BinParams['overhang'], cellMask: CellMask = L): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: cellMask.cols / 2,
  depth: cellMask.rows / 2,
  cellMask,
  overhang,
});

describe('bodyMask', () => {
  it('moves the outermost edge of each side and leaves the inner ones', () => {
    const mask = bodyMask(shaped({ ...SIDES, customShape: true }));
    expect(mask).toBeDefined();
    if (!mask) return;
    const xs = [...new Set(maskToPolygon(mask)[0].map((p) => p.x.toFixed(3)))].sort();
    const ys = [...new Set(maskToPolygon(mask)[0].map((p) => p.y.toFixed(3)))].sort();
    expect(xs).toEqual(['-0.100', '1.000', '2.200']);
    expect(ys).toEqual(['-0.050', '1.000', '2.000']);
  });

  it('keeps the cells, so the feet stay on the grid', () => {
    const mask = bodyMask(shaped({ ...SIDES, customShape: true }));
    expect(mask?.cells).toBe(L.cells);
    expect(mask && isRegionFilled(mask, 1, 0, 1, 1)).toBe(false);
  });

  it('scales front and back by the Y pitch', () => {
    const params = { ...shaped({ ...SIDES, customShape: true }), gridUnitMmY: 21 };
    const mask = bodyMask(params);
    expect(mask && Math.min(...maskToPolygon(mask)[0].map((p) => p.y))).toBeCloseTo(-0.1);
  });

  it('leaves the edges of a hole where they are', () => {
    const cells = Array.from({ length: 36 }, (_, i): 0 | 1 =>
      [14, 15, 20, 21].includes(i) ? 0 : 1
    );
    const mask = bodyMask(shaped({ ...SIDES, customShape: true }, { cols: 6, rows: 6, cells }));
    const hole = mask && maskToPolygon(mask)[1];
    expect(hole?.every((p) => (p.x === 1 || p.x === 2) && (p.y === 1 || p.y === 2))).toBe(true);
  });

  it('is stable, idempotent, and follows a change of the overhang', () => {
    const params = shaped({ ...SIDES, customShape: true });
    const mask = bodyMask(params);
    expect(bodyMask(params)).toBe(mask);
    expect(bodyMask({ ...params, cellMask: mask })).toBe(mask);
    const off = bodyMask({ ...params, cellMask: mask, overhang: undefined });
    expect(off && maskToPolygon(off)).toEqual(maskToPolygon(L));
  });

  it('changes the hash that the shape caches key on', () => {
    const hash = (right: number): string | undefined => {
      const mask = bodyMask(shaped({ ...SIDES, right, customShape: true }));
      return mask && hashMask(mask);
    };
    expect(hash(1)).not.toBe(hash(2));
    expect(hash(1)).not.toBe(hashMask(L));
  });
});

describe('bodyOverhang', () => {
  it('ignores an overhang that was never set for the custom shape', () => {
    const params = shaped({ ...SIDES, enabled: true });
    expect(bodyOverhang(params)).toMatchObject({ left: 0, right: 0, front: 0, back: 0 });
    expect(bodyOverhangEnabled(params)).toBe(false);
    expect(bodyMask(params)).toBe(L);
  });

  it('takes the width at the base, with no feet and no taper', () => {
    const taper = { profile: 'chamfer', bandHeight: 10, left: 0, right: 3, front: 0, back: 0 };
    expect(
      bodyOverhang(
        shaped({ ...SIDES, feet: true, customShape: true, taper: { ...taper, profile: 'chamfer' } })
      )
    ).toEqual({ left: 4.2, right: 5.4, front: 2.1, back: 0, feet: false, taper: null });
  });

  it('leaves a rectangle as it was', () => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, overhang: { ...SIDES, feet: true } };
    expect(bodyOverhang(params)).toMatchObject({ ...SIDES, feet: true });
    expect(bodyMask(params)).toBeUndefined();
  });
});

describe('withShapeOverhang', () => {
  const rect: BinParams = { ...DEFAULT_BIN_PARAMS, overhang: { ...SIDES, enabled: true } };

  it('keeps an overhang that is on when a rectangle becomes a custom shape', () => {
    expect(withShapeOverhang(rect, { ...rect, cellMask: L }).overhang?.customShape).toBe(true);
  });

  it('does not wake one that an older custom shape holds', () => {
    const old = shaped({ ...SIDES, enabled: true });
    expect(withShapeOverhang(old, { ...old, height: 9 }).overhang?.customShape).toBeUndefined();
  });

  it('marks one that is edited on a custom shape', () => {
    const old = shaped({ ...SIDES, enabled: true });
    const next: BinParams = { ...old, overhang: { ...SIDES, enabled: true, right: 1 } };
    expect(withShapeOverhang(old, next).overhang?.customShape).toBe(true);
  });
});
