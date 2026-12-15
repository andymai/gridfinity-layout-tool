import { describe, expect, it } from 'vitest';
import { createDefaultLayout } from '@/core/constants';
import { binId, categoryId, gridUnits, heightUnits } from '@/core/types';
import type { Layout } from '@/core/types';
import { findFirstFit } from './findFirstFit';

function layoutWith(width: number, depth: number): Layout {
  const base = createDefaultLayout();
  return { ...base, drawer: { ...base.drawer, width: gridUnits(width), depth: gridUnits(depth) } };
}

describe('findFirstFit', () => {
  it('takes the first free position from the front-left', () => {
    const layout = layoutWith(4, 2);
    const layer = layout.layers[0].id;
    const taken = {
      ...layout,
      bins: [
        {
          id: binId('a'),
          layerId: layer,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: categoryId('coral'),
          label: '',
          notes: '',
        },
      ],
    };
    expect(findFirstFit(taken, layer, 2, 1, heightUnits(3))).toEqual({
      x: 2,
      y: 0,
      width: 2,
      depth: 1,
    });
  });

  it('turns a bin that only fits the other way', () => {
    const layout = layoutWith(2, 4);
    expect(findFirstFit(layout, layout.layers[0].id, 3, 1, heightUnits(3))).toEqual({
      x: 0,
      y: 0,
      width: 1,
      depth: 3,
    });
  });

  it('keeps a bin that may not turn as authored, so it fits only that way', () => {
    const layout = layoutWith(2, 4);
    const fit = (turn: boolean) =>
      findFirstFit(layout, layout.layers[0].id, 3, 1, heightUnits(3), { turn });
    expect(fit(false)).toBeNull();
    expect(fit(true)).toMatchObject({ width: 1, depth: 3 });
  });

  it('steps in half units and honours a further check', () => {
    const layout = layoutWith(3, 1);
    const rect = findFirstFit(layout, layout.layers[0].id, 1, 1, heightUnits(3), {
      step: 0.5,
      accept: (r) => r.x > 0,
    });
    expect(rect).toEqual({ x: 0.5, y: 0, width: 1, depth: 1 });
  });

  it('half-turns a shaped bin when only that turn fits around a bin in its empty cells', () => {
    const layout = layoutWith(2, 2);
    const layer = layout.layers[0].id;
    const taken: Layout = {
      ...layout,
      bins: [
        {
          id: binId('a'),
          layerId: layer,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: categoryId('coral'),
          label: '',
          notes: '',
        },
      ],
    };
    // A 2x2 L with its back-right unit empty: half-turned, the empty unit is front-left.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    expect(findFirstFit(taken, layer, 2, 2, heightUnits(3), { cellMask })).toEqual({
      x: 0,
      y: 0,
      width: 2,
      depth: 2,
      halfTurned: true,
    });
    expect(findFirstFit(taken, layer, 2, 2, heightUnits(3))).toBeNull();
    expect(findFirstFit(taken, layer, 2, 2, heightUnits(3), { cellMask, turn: false })).toBeNull();
    expect(
      findFirstFit(taken, layer, 2, 2, heightUnits(3), { cellMask, turn: false, halfTurned: true })
    ).toEqual({ x: 0, y: 0, width: 2, depth: 2, halfTurned: true });
  });
});
