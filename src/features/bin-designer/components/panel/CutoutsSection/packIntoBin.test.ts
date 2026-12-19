import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { binBoard, offFloorIds, packIntoBin } from './packIntoBin';
import { checkPockets } from './pocketChecks';
import { rectFitsInMask } from './maskFit';
import { getRotatedBounds } from './geometryCore';
import { applyCutoutPreview } from './cutoutHelpers';

const rect = (id: string, width: number, depth: number): Cutout => ({
  id,
  shape: 'rectangle',
  x: 0,
  y: 0,
  width,
  depth,
  cutDepth: 10,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

const bin = (cutouts: Cutout[], width = 2, depth = 2): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  style: 'solid',
  width,
  depth,
  cutouts,
});

function landsInside(params: BinParams, halfGrid = false): boolean {
  const { size, placements } = packIntoBin(params, halfGrid);
  const sized = size ? { ...params, ...size } : params;
  const { innerW, innerD } = cutoutInterior(sized);
  return params.cutouts.every((c) => {
    const b = getRotatedBounds(applyCutoutPreview(c, placements[c.id] ?? {}));
    return b.minX >= -1e-6 && b.minY >= -1e-6 && b.maxX <= innerW + 1e-6 && b.maxY <= innerD + 1e-6;
  });
}

describe('packIntoBin', () => {
  // A scanned outline is a path, which grows by the whole clearance on each side.
  const outline = (id: string): Cutout => ({
    ...rect(id, 30, 12),
    shape: 'path',
    path: [
      { x: 0, y: 0, handleIn: null, handleOut: null, symmetric: false },
      { x: 30, y: 0, handleIn: null, handleOut: null, symmetric: false },
      { x: 30, y: 12, handleIn: null, handleOut: null, symmetric: false },
      { x: 0, y: 12, handleIn: null, handleOut: null, symmetric: false },
    ],
  });

  it.each([
    [
      'a rectangle at 0.4 mm clearance with an entry edge',
      { clearance: 0.4, chamferWidth: 3 },
      rect,
    ],
    [
      'a rectangle at 0.6 mm clearance with an entry edge',
      { clearance: 0.6, chamferWidth: 3 },
      rect,
    ],
    ['a scanned outline at 0.6 mm clearance', { clearance: 0.6 }, outline],
  ] as const)('packs %s far enough apart for the pocket checks', (_, fit, make) => {
    const tool = (id: string): Cutout => ({ ...make(id, 30, 12), ...fit });
    const params = bin([tool('a'), tool('b'), tool('c')], 3, 2);
    const { size, placements } = packIntoBin(params, false);
    const sized = { ...params, ...(size ?? {}) };
    const packed = sized.cutouts.map((c) => applyCutoutPreview(c, placements[c.id] ?? {}));
    const spacing = checkPockets(packed, { ...sized, cutouts: packed }, binBoard(sized)).filter(
      (issue) => issue.kind === 'thin' || issue.kind === 'merge'
    );
    expect(spacing).toEqual([]);
  });

  // A path's cut is offset with mitered corners, so a sharp tip grows past its clearance.
  const pointed = (id: string, points: readonly (readonly [number, number])[]): Cutout => {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return {
      ...rect(id, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
      shape: 'path',
      clearance: 0.6,
      path: points.map(([x, y]) => ({ x, y, handleIn: null, handleOut: null, symmetric: false })),
    };
  };

  it.each([
    [
      'a triangle before a rectangle',
      [
        pointed('tip', [
          [0, 0],
          [30, 10],
          [0, 20],
        ]),
        rect('box', 30, 20),
      ],
    ],
    [
      'two diamonds',
      [0, 1].map((k) =>
        pointed(`d${k}`, [
          [0, 6],
          [15, 0],
          [30, 6],
          [15, 12],
        ])
      ),
    ],
  ] as const)('packs %s far enough apart for the pocket checks at a sharp tip', (_, tools) => {
    const params = bin([...tools], 3, 2);
    const { size, placements } = packIntoBin(params, false, { turn: false });
    const sized = { ...params, ...(size ?? {}) };
    const packed = sized.cutouts.map((c) => applyCutoutPreview(c, placements[c.id] ?? {}));
    const spacing = checkPockets(packed, { ...sized, cutouts: packed }, binBoard(sized)).filter(
      (issue) => issue.kind === 'thin' || issue.kind === 'merge'
    );
    expect(spacing).toEqual([]);
  });

  it('keeps the size when the tools already fit', () => {
    const params = bin([rect('a', 20, 10), rect('b', 15, 15)]);
    expect(packIntoBin(params, false).size).toBeNull();
    expect(landsInside(params)).toBe(true);
  });

  it('grows by half units in half-grid mode', () => {
    const params = bin([rect('a', 95, 20)]);
    expect(packIntoBin(params, true).size).toEqual({ width: 2.5, depth: 2 });
    expect(landsInside(params, true)).toBe(true);
    expect(packIntoBin(params, false).size).toEqual({ width: 3, depth: 2 });
  });

  it('packs new tools around a locked pocket', () => {
    const pinned = { ...rect('pinned', 30, 30), x: 2, y: 2, locked: true };
    const params = bin([pinned, rect('a', 20, 20)]);
    const { placements } = packIntoBin(params, false);
    const a = getRotatedBounds(applyCutoutPreview(rect('a', 20, 20), placements.a));
    const p = getRotatedBounds(pinned);
    expect(placements.pinned).toBeUndefined();
    expect(a.minX >= p.maxX || a.minY >= p.maxY).toBe(true);
  });

  it("keeps tools out of a custom footprint's notch", () => {
    // Masks are half-bin cells, so a 2x2 bin's is 4x4. Its bottom-left grid
    // cell is missing: an L-shaped bin.
    const mask: CellMask = {
      cols: 4,
      rows: 4,
      cells: [0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    };
    const params: BinParams = { ...bin([rect('a', 20, 20)]), cellMask: mask };
    const { innerW, innerD } = cutoutInterior(params);
    const { placements } = packIntoBin(params, false);
    const b = getRotatedBounds(applyCutoutPreview(rect('a', 20, 20), placements.a));
    const cell = { cellMmX: innerW / 4, cellMmY: innerD / 4 };
    expect(rectFitsInMask(mask, b.minX, b.minY, 20, 20, cell)).toBe(true);
  });

  it('leaves hidden pockets, which are never cut, out of the off-floor set', () => {
    const stray = { ...rect('stray', 900, 20), x: 2, y: 2 };
    expect(offFloorIds(bin([stray]))).toEqual(new Set(['stray']));
    expect(offFloorIds(bin([{ ...stray, hidden: true }])).size).toBe(0);
  });

  it('grows the bin until a long tool and its neighbours fit', () => {
    const params = bin([rect('a', 150, 30), rect('b', 40, 20), rect('c', 40, 20)]);
    const { size } = packIntoBin(params, false);
    expect(size).not.toBeNull();
    expect(landsInside(params)).toBe(true);
  });
});
