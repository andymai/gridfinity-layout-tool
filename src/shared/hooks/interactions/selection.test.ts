import { describe, it, expect } from 'vitest';
import { getSelectionBounds, constrainGroupDelta } from './selection';
import { createTestBin } from '@/test/testUtils';
import { binId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';

const testBin = (id: string, x: number, y: number, width = 1, depth = 1): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
  });

describe('getSelectionBounds', () => {
  it('returns zero rect for empty array', () => {
    const bounds = getSelectionBounds([]);
    expect(bounds).toEqual({ x: 0, y: 0, width: 0, depth: 0 });
  });

  it('returns bin dimensions for single bin', () => {
    const bin = testBin('test-bin', 2, 3, 4, 5);
    const bounds = getSelectionBounds([bin]);
    expect(bounds).toEqual({ x: 2, y: 3, width: 4, depth: 5 });
  });

  it('calculates bounding box for multiple bins', () => {
    const bins = [testBin('a', 0, 0, 2, 2), testBin('b', 5, 3, 3, 2)];
    const bounds = getSelectionBounds(bins);
    // minX=0, minY=0, maxX=5+3=8, maxY=3+2=5
    expect(bounds).toEqual({ x: 0, y: 0, width: 8, depth: 5 });
  });

  it('handles bins in a row (same y)', () => {
    const bins = [testBin('a', 0, 2, 1, 1), testBin('b', 3, 2, 1, 1), testBin('c', 6, 2, 1, 1)];
    const bounds = getSelectionBounds(bins);
    expect(bounds).toEqual({ x: 0, y: 2, width: 7, depth: 1 });
  });

  it('handles overlapping bins', () => {
    const bins = [testBin('a', 0, 0, 3, 3), testBin('b', 1, 1, 3, 3)];
    const bounds = getSelectionBounds(bins);
    // minX=0, minY=0, maxX=1+3=4, maxY=1+3=4
    expect(bounds).toEqual({ x: 0, y: 0, width: 4, depth: 4 });
  });
});

describe('constrainGroupDelta', () => {
  const drawer = { width: 10, depth: 10 };

  it('returns zero delta for empty bins', () => {
    const result = constrainGroupDelta([], 5, 5, drawer);
    expect(result).toEqual({ deltaX: 0, deltaY: 0 });
  });

  it('allows movement within bounds', () => {
    const bins = [testBin('test-bin', 2, 2, 2, 2)];
    const result = constrainGroupDelta(bins, 3, 3, drawer);
    expect(result).toEqual({ deltaX: 3, deltaY: 3 });
  });

  it('constrains movement to right edge', () => {
    // Bin at x=7, width=2, maxX=9, drawer.width=10
    // Can only move right by 1 (10-9=1)
    const bins = [testBin('test-bin', 7, 0, 2, 1)];
    const result = constrainGroupDelta(bins, 5, 0, drawer);
    expect(result).toEqual({ deltaX: 1, deltaY: 0 });
  });

  it('constrains movement to left edge', () => {
    // Bin at x=2, can only move left by 2
    const bins = [testBin('test-bin', 2, 0, 1, 1)];
    const result = constrainGroupDelta(bins, -5, 0, drawer);
    expect(result).toEqual({ deltaX: -2, deltaY: 0 });
  });

  it('constrains movement to top edge', () => {
    // Bin at y=6, depth=3, maxY=9, drawer.depth=10
    // Can only move up by 1
    const bins = [testBin('test-bin', 0, 6, 1, 3)];
    const result = constrainGroupDelta(bins, 0, 5, drawer);
    expect(result).toEqual({ deltaX: 0, deltaY: 1 });
  });

  it('constrains movement to bottom edge', () => {
    // Bin at y=3, can only move down by 3
    const bins = [testBin('test-bin', 0, 3, 1, 1)];
    const result = constrainGroupDelta(bins, 0, -5, drawer);
    expect(result).toEqual({ deltaX: 0, deltaY: -3 });
  });

  it('constrains group based on bounding box, not individual bins', () => {
    // Two bins: one at x=0, one at x=7 (width 2)
    // Group spans x=0 to x=9, can only move right by 1
    const bins = [testBin('a', 0, 0, 1, 1), testBin('b', 7, 0, 2, 1)];
    const result = constrainGroupDelta(bins, 5, 0, drawer);
    expect(result).toEqual({ deltaX: 1, deltaY: 0 });
  });

  it('stops at the edge with the arrangement of the group intact', () => {
    const bins = [testBin('a', 0, 0, 2, 2), testBin('b', 2, 0, 2, 1), testBin('c', 0, 2, 1, 2)];
    expect(constrainGroupDelta(bins, 100, 100, drawer)).toEqual({ deltaX: 6, deltaY: 6 });
  });

  it.each([
    [100, 0],
    [-100, 0],
    [0, 100],
    [0, -100],
    [100, 100],
  ])('keeps every bin in the drawer for a move of %s, %s', (dx, dy) => {
    const bins = [testBin('a', 1, 1, 2, 2), testBin('b', 5, 0, 3, 3)];
    const { deltaX, deltaY } = constrainGroupDelta(bins, dx, dy, drawer);
    for (const bin of bins) {
      expect(bin.x + deltaX).toBeGreaterThanOrEqual(0);
      expect(bin.y + deltaY).toBeGreaterThanOrEqual(0);
      expect(bin.x + deltaX + bin.width).toBeLessThanOrEqual(drawer.width);
      expect(bin.y + deltaY + bin.depth).toBeLessThanOrEqual(drawer.depth);
    }
  });

  it('constrains diagonally', () => {
    // Bin at (7, 7), size 2x2, in 10x10 drawer
    // Can move right by 1, up by 1
    const bins = [testBin('test-bin', 7, 7, 2, 2)];
    const result = constrainGroupDelta(bins, 5, 5, drawer);
    expect(result).toEqual({ deltaX: 1, deltaY: 1 });
  });
});
