import { describe, expect, it } from 'vitest';
import { mm } from '@/core/types';
import { createShapedTestLayout, createTestLayout } from '@/test/testUtils';
import { outlineOnGrid } from './outlineOnGrid';

describe('outlineOnGrid', () => {
  it('is undefined for a rectangle', () => {
    expect(outlineOnGrid(createTestLayout())).toBeUndefined();
  });

  it('gives grid units, and moves with the grid shift as placement does', () => {
    const layout = createShapedTestLayout();
    expect(outlineOnGrid(layout)?.[2]).toEqual({ x: 6, y: 2 });
    const shifted = { ...layout, drawer: { ...layout.drawer, gridShiftX: mm(4.2) } };
    expect(outlineOnGrid(shifted)?.[2].x).toBeCloseTo(5.9, 6);
  });
});
