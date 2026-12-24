import { describe, expect, it } from 'vitest';
import { gridOverflowMm } from './gridOverflow';

describe('gridOverflowMm', () => {
  it('is null with no measured drawer', () => {
    expect(gridOverflowMm({ width: 420, depth: 420 }, undefined)).toBeNull();
  });

  it('is null when the grid fits, up to the float noise', () => {
    expect(gridOverflowMm({ width: 420.04, depth: 300 }, { width: 420, depth: 300 })).toBeNull();
  });

  it('gives both axes when one passes the drawer', () => {
    expect(gridOverflowMm({ width: 425, depth: 290 }, { width: 420, depth: 300 })).toEqual({
      width: 5,
      depth: -10,
    });
  });
});
