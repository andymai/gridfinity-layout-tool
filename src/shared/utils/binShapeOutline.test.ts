import { describe, expect, it } from 'vitest';
import { binShapeOutline } from './binShapeOutline';

// A 2u × 2u L: the back right grid unit is left out.
const L = {
  x: 3,
  y: 1,
  width: 2,
  depth: 2,
  cellMask: {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  },
};

describe('binShapeOutline', () => {
  it('is null for a plain bin and for a shape that does not apply', () => {
    expect(binShapeOutline({ x: 0, y: 0, width: 2, depth: 2 })).toBeNull();
    expect(binShapeOutline({ ...L, width: 3 })).toBeNull();
  });

  it('draws the outline with y down, so the empty unit is at the top right', () => {
    const shape = binShapeOutline(L);
    expect(shape?.viewBox).toBe('0 0 2 2');
    const points = (shape?.path ?? '')
      .split(/[MLZ]/)
      .map((p) => p.trim())
      .filter(Boolean);
    expect(new Set(points)).toEqual(new Set(['0 0', '1 0', '1 1', '2 1', '2 2', '0 2']));
    expect(shape?.clipPath).toContain('0.5 0.5');
  });

  it('puts the label in the largest rectangle of the shape', () => {
    expect(binShapeOutline(L)?.content).toEqual({ left: 0, top: 50, width: 100, height: 50 });
    expect(binShapeOutline(L)?.contentBox).toEqual({
      position: 'absolute',
      left: '0%',
      top: '50%',
      width: '100%',
      height: '50%',
    });
  });

  it('finds the largest filled rectangle across rows of different widths', () => {
    // 3u × 3u: the two front rows fill the left 2u, the back row fills all 3u.
    const cells: (0 | 1)[] = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) cells.push(r >= 4 || c < 4 ? 1 : 0);
    const shape = binShapeOutline({
      x: 0,
      y: 0,
      width: 3,
      depth: 3,
      cellMask: { cols: 6, rows: 6, cells },
    });
    expect(shape?.content).toEqual({ left: 0, top: 0, width: (2 / 3) * 100, height: 100 });
  });

  it('turns with the bin', () => {
    const shape = binShapeOutline({ ...L, halfTurned: true });
    const points = (shape?.path ?? '')
      .split(/[MLZ]/)
      .map((p) => p.trim())
      .filter(Boolean);
    expect(new Set(points)).toEqual(new Set(['0 0', '2 0', '2 2', '1 2', '1 1', '0 1']));
  });
});
