import { describe, expect, it } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { defaultArrayConfig } from '@/shared/utils/cutoutArray';
import { drawnPockets, maskFloorPaths } from './scanLandingDrawing';

const box = (partial: Partial<Cutout> = {}): Cutout =>
  ({
    id: 'c',
    shape: 'rectangle',
    x: 10,
    y: 20,
    width: 30,
    depth: 10,
    rotation: 0,
    cornerRadius: 0,
    ...partial,
  }) as Cutout;

const extent = (ring: readonly (readonly [number, number])[]) => ({
  minX: Math.min(...ring.map(([x]) => x)),
  maxX: Math.max(...ring.map(([x]) => x)),
  minY: Math.min(...ring.map(([, y]) => y)),
  maxY: Math.max(...ring.map(([, y]) => y)),
});

describe('drawnPockets', () => {
  it('draws one pocket for a plain cutout, where the cutout is', () => {
    const pockets = drawnPockets(box(), undefined);
    expect(pockets).toHaveLength(1);
    expect(extent(pockets[0].rings[0])).toEqual({ minX: 10, maxX: 40, minY: 20, maxY: 30 });
  });

  it('draws each copy of a repeated cutout, each at its own place', () => {
    const pockets = drawnPockets(
      box({ array: { ...defaultArrayConfig(30, 10), mode: 'grid', cols: 3, rows: 1 } }),
      undefined
    );
    expect(pockets).toHaveLength(3);
    expect(new Set(pockets.map((pocket) => pocket.key)).size).toBe(3);
    expect(new Set(pockets.map((pocket) => extent(pocket.rings[0]).minX)).size).toBe(3);
  });

  it('draws a mesh cutout by the outlines of its mesh', () => {
    const asset = {
      sizeMm: { x: 30, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 30, y: 0 },
          { x: 15, y: 10 },
        ],
      ],
    } as unknown as MeshAssetEntry;
    const pockets = drawnPockets(box({ shape: 'mesh', meshId: 'm' }), {
      m: asset,
    });
    expect(pockets[0].rings).toHaveLength(1);
    expect(pockets[0].rings[0]).toHaveLength(3);
    expect(extent(pockets[0].rings[0])).toEqual({ minX: 10, maxX: 40, minY: 20, maxY: 30 });
  });

  it('draws a mesh cutout with no outline as its box, so it does not vanish', () => {
    const pockets = drawnPockets(box({ shape: 'mesh', meshId: 'gone' }), {});
    expect(pockets).toHaveLength(1);
    expect(extent(pockets[0].rings[0])).toEqual({ minX: 10, maxX: 40, minY: 20, maxY: 30 });
  });
});

describe('maskFloorPaths', () => {
  // An L: the top right cell of a 2 × 2 floor is missing. Row 0 is the bottom row.
  const mask = { cols: 2, rows: 2, cells: [1, 1, 1, 0] as (0 | 1)[] };

  it('fills only the cells that the floor has', () => {
    const { fill } = maskFloorPaths(mask, 80, 80);
    expect(fill.match(/M/g)).toHaveLength(3);
    expect(fill).not.toContain('M40 40');
  });

  it('draws an edge only at the outside of the floor', () => {
    const { edge } = maskFloorPaths(mask, 80, 80);
    // An L of three cells has eight unit edges at its outside and two inside.
    expect(edge.match(/M/g)).toHaveLength(8);
    // The inside edges: between the two bottom cells, and between the two left cells.
    expect(edge).not.toContain('M40 0V40');
    expect(edge).not.toContain('M0 40H40');
    // The notch: the top of the bottom right cell, and the right of the top left cell.
    expect(edge).toContain('M40 40H80');
    expect(edge).toContain('M40 40V80');
  });
});
