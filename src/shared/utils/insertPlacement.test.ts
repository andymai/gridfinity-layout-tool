import { describe, expect, it } from 'vitest';
import type { Insert } from '@/shared/types/bin';
import { insertFootprint } from './insertPlacement';

const insert = (over: Partial<Insert>): Insert => ({
  id: 'i',
  templateId: null,
  shape: 'rectangle',
  x: 5,
  y: 7,
  width: 20,
  depth: 10,
  cutDepth: 3,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  ...over,
});

describe('insertFootprint', () => {
  it('reads x and y from the left and front edges of the interior', () => {
    expect(insertFootprint(insert({}), 80, 60)).toEqual({ x: -35, y: -23, width: 20, depth: 10 });
  });

  it('swaps the sides of a quarter turn and keeps its corner', () => {
    for (const rotation of [90, 270] as const) {
      expect(insertFootprint(insert({ rotation }), 80, 60)).toEqual({
        x: -35,
        y: -23,
        width: 10,
        depth: 20,
      });
    }
    expect(insertFootprint(insert({ rotation: 180 }), 80, 60)).toMatchObject({
      width: 20,
      depth: 10,
    });
  });

  it('sizes a circle and a hexagon by their width alone', () => {
    for (const shape of ['circle', 'hexagon'] as const) {
      expect(insertFootprint(insert({ shape, rotation: 90 }), 80, 60)).toMatchObject({
        width: 20,
        depth: 20,
      });
    }
  });
});
