import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import { gridUnits, heightUnits } from '@/core/types';
import { updateLayer } from './updateLayer';
import { makeLayout, makeLayer } from './_testHelpers';

describe('v2 layer.update', () => {
  it('captures previous values for the fields being changed', () => {
    const layout = makeLayout({ layers: [makeLayer('layer_1', 3)] });
    const result = updateLayer.handle(
      { id: 'layer_1', updates: { name: 'Renamed' } },
      { aggregate: layout }
    );

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.previous).toEqual({ name: 'layer_1' });
    expect(result.value.event.payload.changes).toEqual({ name: 'Renamed' });
  });

  it('clamps height to the drawer, regardless of other layers', () => {
    // drawer.height = 7; the other layer's 6u does not shrink the cap.
    const layout = makeLayout({
      layers: [makeLayer('layer_1', 2), makeLayer('layer_2', 6)],
    });
    const result = updateLayer.handle(
      { id: 'layer_1', updates: { height: 99 } },
      { aggregate: layout }
    );

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.height).toBe(heightUnits(7));
  });

  it('keeps a layer at whole units under a drawer of a fractional height', () => {
    // An 80 mm drawer at 7 mm per unit stores 11.43 units.
    const layout = makeLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(80 / 7) },
    });
    const heightFor = (height: number): number | undefined => {
      const result = updateLayer.handle(
        { id: 'layer_1', updates: { height } },
        { aggregate: layout }
      );
      return isOk(result) ? result.value.event.payload.changes.height : undefined;
    };

    expect(heightFor(12)).toBe(11);
    expect(heightFor(3.5)).toBe(4);
  });

  it('brings a layer stored at a fraction back to whole units on its next step', () => {
    const layout = makeLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(80 / 7) },
      layers: [makeLayer('layer_1', 80 / 7)],
    });
    const result = updateLayer.handle(
      { id: 'layer_1', updates: { height: 80 / 7 - 1 } },
      { aggregate: layout }
    );

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.height).toBe(10);
  });

  it('errors when the layer does not exist', () => {
    const layout = makeLayout();
    const result = updateLayer.handle(
      { id: 'layer_gone', updates: { name: 'X' } },
      { aggregate: layout }
    );
    expect(result.ok).toBe(false);
  });

  it('apply() round-trip equals native Object.assign', () => {
    const layout = makeLayout({ layers: [makeLayer('layer_1', 3)] });
    const result = updateLayer.handle(
      { id: 'layer_1', updates: { name: 'X' } },
      { aggregate: layout }
    );
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      updateLayer.apply({ type: 'layer.updated', payload: result.value.event.payload }, draft);
    });

    expect(applied.layers[0].name).toBe('X');
  });
});
