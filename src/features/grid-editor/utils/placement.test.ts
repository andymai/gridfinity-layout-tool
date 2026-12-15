import { describe, it, expect } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import type { Placement, PlacementGhost } from '@/core/store/interaction';
import {
  checkGhost,
  ghostUnderPointer,
  linkTargetAt,
  nextFreeGhost,
  nudgeGhost,
  restsOnLastDrop,
  turnGhost,
} from './placement';

const LAYER = layerId('layer-1');

function layoutWith(bins: Bin[] = [], width = 6, depth = 4): Layout {
  const base = createDefaultLayout();
  return {
    ...base,
    drawer: { ...base.drawer, width: gridUnits(width), depth: gridUnits(depth) },
    layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
    bins,
  };
}

function bin(x: number, y: number, width = 1, depth = 1): Bin {
  return {
    id: binId(`b${x}-${y}`),
    layerId: LAYER,
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    height: heightUnits(3),
    category: categoryId('cat'),
    label: '',
    notes: '',
  };
}

function ghost(x: number, y: number, width: number, depth: number): PlacementGhost {
  return { x: gridUnits(x), y: gridUnits(y), width: gridUnits(width), depth: gridUnits(depth) };
}

function placement(at: PlacementGhost, extra: Partial<Placement['request']> = {}): Placement {
  return {
    request: { source: 'designer', layoutId: null, name: 'Tray', height: heightUnits(3), ...extra },
    ghost: at,
    placedIds: [],
  };
}

// A 2x2 L as designed: its back-right unit is empty.
const L = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
};

describe('ghostUnderPointer', () => {
  const drawer = layoutWith().drawer;

  it('puts the pointer cell at the middle of an odd-sized ghost', () => {
    expect(
      ghostUnderPointer({ x: gridUnits(3), y: gridUnits(2) }, ghost(0, 0, 3, 3), drawer, 1)
    ).toMatchObject({ x: 2, y: 1 });
  });

  it('puts the pointer in the front-left middle cell of an even-sized ghost', () => {
    expect(
      ghostUnderPointer({ x: gridUnits(3), y: gridUnits(2) }, ghost(0, 0, 2, 2), drawer, 1)
    ).toMatchObject({ x: 3, y: 2 });
  });

  it('keeps the ghost inside the drawer at its edges', () => {
    expect(
      ghostUnderPointer({ x: gridUnits(5), y: gridUnits(3) }, ghost(0, 0, 3, 2), drawer, 1)
    ).toMatchObject({ x: 3, y: 2 });
    expect(
      ghostUnderPointer({ x: gridUnits(0), y: gridUnits(0) }, ghost(0, 0, 3, 3), drawer, 1)
    ).toMatchObject({ x: 0, y: 0 });
  });

  it('centres on half cells in half-grid mode', () => {
    expect(
      ghostUnderPointer({ x: gridUnits(2.5), y: gridUnits(1) }, ghost(0, 0, 1.5, 1), drawer, 0.5)
    ).toMatchObject({ x: 2, y: 1 });
  });
});

describe('nudgeGhost', () => {
  it('moves by the step and stops at the drawer edge', () => {
    const drawer = layoutWith().drawer;
    expect(nudgeGhost(ghost(1, 1, 2, 2), 1, -1, drawer)).toMatchObject({ x: 2, y: 0 });
    expect(nudgeGhost(ghost(4, 2, 2, 2), 1, 1, drawer)).toMatchObject({ x: 4, y: 2 });
  });
});

describe('turnGhost', () => {
  const drawer = layoutWith().drawer;

  it('swaps width and depth, as Rotate does to a placed bin', () => {
    expect(turnGhost(placement(ghost(0, 0, 3, 1)), drawer)).toMatchObject({ width: 1, depth: 3 });
  });

  it('pulls a turned ghost back inside the drawer', () => {
    expect(turnGhost(placement(ghost(5, 0, 1, 3)), drawer)).toMatchObject({
      x: 3,
      width: 3,
      depth: 1,
    });
  });

  it('half turns a square linked design in place of a quarter turn', () => {
    const square = placement(ghost(0, 0, 2, 2), { designId: designId('d'), cellMask: L });
    expect(turnGhost(square, drawer)).toMatchObject({ width: 2, depth: 2, halfTurned: true });
  });
});

describe('checkGhost', () => {
  it('passes a free spot and names the bin that blocks an occupied one', () => {
    const layout = layoutWith([bin(0, 0)]);
    expect(checkGhost(placement(ghost(1, 0, 2, 2)), layout, LAYER).valid).toBe(true);
    const blocked = checkGhost(placement(ghost(0, 0, 2, 2)), layout, LAYER);
    expect(blocked).toMatchObject({ valid: false, reason: 'collision' });
  });

  it("lets a shaped design take a spot whose bin stands in the shape's empty cells", () => {
    const layout = layoutWith([bin(1, 1)]);
    const plain = placement(ghost(0, 0, 2, 2));
    const shaped = placement(ghost(0, 0, 2, 2), { cellMask: L });
    expect(checkGhost(plain, layout, LAYER).valid).toBe(false);
    expect(checkGhost(shaped, layout, LAYER).valid).toBe(true);
    expect(
      checkGhost({ ...shaped, ghost: { ...shaped.ghost, halfTurned: true } }, layout, LAYER).valid
    ).toBe(false);
  });
});

describe('nextFreeGhost', () => {
  it('finds the first free spot for the ghost as it stands', () => {
    const layout = layoutWith([bin(0, 0, 2, 2)]);
    expect(nextFreeGhost(placement(ghost(0, 0, 2, 2)), layout, LAYER, 1)).toMatchObject({
      x: 2,
      y: 0,
      width: 2,
      depth: 2,
    });
  });

  it('checks a half-turned shape with its own cells', () => {
    // The L half turned leaves its front-left unit empty; a bin at 1,1 blocks it there.
    const layout = layoutWith([bin(1, 1)], 2, 2);
    const turned = placement({ ...ghost(0, 0, 2, 2), halfTurned: true }, { cellMask: L });
    expect(nextFreeGhost(turned, layout, LAYER, 1)).toBeNull();
  });

  it('finds a spot where only the half-turned shape fits', () => {
    // Half turned, the L leaves its front-left unit empty for the bin at 0,0.
    const layout = layoutWith([bin(0, 0)], 2, 2);
    const turned = placement({ ...ghost(1, 1, 2, 2), halfTurned: true }, { cellMask: L });
    expect(nextFreeGhost(turned, layout, LAYER, 1)).toEqual({
      ...ghost(0, 0, 2, 2),
      halfTurned: true,
    });
    expect(
      nextFreeGhost(placement(ghost(1, 1, 2, 2), { cellMask: L }), layout, LAYER, 1)
    ).toBeNull();
  });

  it('returns null when nothing is free', () => {
    const layout = layoutWith([bin(0, 0, 6, 4)]);
    expect(nextFreeGhost(placement(ghost(0, 0, 1, 1)), layout, LAYER, 1)).toBeNull();
  });
});

describe('restsOnLastDrop', () => {
  const dropped = { ...bin(2, 1, 2, 1), id: binId('dropped') };
  const layout = layoutWith([dropped]);
  const after = (at: PlacementGhost): Placement => ({
    ...placement(at),
    placedIds: [binId('dropped')],
  });

  it('holds while the ghost covers the bin of the last drop exactly', () => {
    expect(restsOnLastDrop(after(ghost(2, 1, 2, 1)), layout)).toBe(true);
  });

  it('ends once the ghost moves, turns, or nothing was dropped', () => {
    expect(restsOnLastDrop(after(ghost(3, 1, 2, 1)), layout)).toBe(false);
    expect(restsOnLastDrop(after({ ...ghost(2, 1, 2, 1), halfTurned: true }), layout)).toBe(false);
    expect(restsOnLastDrop(placement(ghost(2, 1, 2, 1)), layout)).toBe(false);
  });
});

describe('linkTargetAt', () => {
  const cell = (x: number, y: number) => ({ x: gridUnits(x), y: gridUnits(y) });
  const design = ghost(0, 0, 2, 1);

  it('takes a bin with no design that has the design footprint, as designed or turned', () => {
    const wide = bin(1, 1, 2, 1);
    const tall = bin(4, 0, 1, 2);
    const layout = layoutWith([wide, tall]);
    expect(linkTargetAt(layout, LAYER, cell(2, 1), 1, design)).toEqual({
      binId: wide.id,
      fits: true,
    });
    expect(linkTargetAt(layout, LAYER, cell(4, 1), 1, design)).toEqual({
      binId: tall.id,
      fits: true,
    });
  });

  it('marks a bin of another size, so the bar can say why', () => {
    const square = bin(1, 1, 2, 2);
    expect(linkTargetAt(layoutWith([square]), LAYER, cell(1, 2), 1, design)).toEqual({
      binId: square.id,
      fits: false,
    });
  });

  it('skips linked bins, other layers, empty cells and the cells a shape leaves out', () => {
    const linked = { ...bin(0, 0, 2, 1), linkedDesignId: designId('other') };
    const below = { ...bin(0, 2, 2, 1), layerId: layerId('layer-0') };
    // An L: the top right half-unit cells of the 2×2 box are empty.
    const shaped: Bin = {
      ...bin(3, 2, 2, 2),
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
    };
    const layout = layoutWith([linked, below, shaped]);
    expect(linkTargetAt(layout, LAYER, cell(0, 0), 1, design)).toBeNull();
    expect(linkTargetAt(layout, LAYER, cell(0, 2), 1, design)).toBeNull();
    expect(linkTargetAt(layout, LAYER, cell(5, 0), 1, design)).toBeNull();
    expect(linkTargetAt(layout, LAYER, cell(4, 3), 1, design)).toBeNull();
    expect(linkTargetAt(layout, LAYER, cell(3, 3), 1, design)?.binId).toBe(shaped.id);
  });

  it('reads the half cell under the pointer in half-grid mode', () => {
    const half = bin(1.5, 0, 2, 1);
    const layout = layoutWith([half]);
    expect(linkTargetAt(layout, LAYER, cell(1, 0), 0.5, design)).toBeNull();
    expect(linkTargetAt(layout, LAYER, cell(1.5, 0), 0.5, design)?.fits).toBe(true);
  });
});
