import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import { CONSTRAINTS, DEFAULT_LAYER_HEIGHT } from '@/core/constants';
import { DEFAULT_SETTINGS } from '@/core/store/settings.types';
import { addLayer } from './addLayer';
import { gridUnits, heightUnits } from '@/core/types';
import { makeLayout, makeLayer } from './_testHelpers';

describe('v2 layer.add', () => {
  it('emits an event with a generated layer no taller than the drawer', () => {
    const layout = makeLayout(); // drawer.height = 7
    const result = addLayer.handle({}, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.layer.height).toBeLessThanOrEqual(7);
    expect(result.value.event.payload.layer.height).toBeGreaterThanOrEqual(
      CONSTRAINTS.MIN_LAYER_HEIGHT
    );
    expect(result.value.event.payload.layer.id).toBe(result.value.value);
  });

  it('takes the default layer height of its caller, and the app default without one', () => {
    const layout = makeLayout();
    const heightWith = (ctx: { defaultLayerHeight?: number }) => {
      const result = addLayer.handle({}, { ...ctx, aggregate: layout });
      return isOk(result) ? result.value.event.payload.layer.height : null;
    };
    expect(heightWith({ defaultLayerHeight: 5 })).toBe(5);
    expect(heightWith({})).toBe(DEFAULT_LAYER_HEIGHT);
    expect(DEFAULT_SETTINGS.defaultLayerHeight).toBe(DEFAULT_LAYER_HEIGHT);
  });

  it('gives a new layer whole units under a drawer of a fractional height', () => {
    const layout = makeLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(2.5) },
    });
    const result = addLayer.handle({}, { defaultLayerHeight: 3, aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.layer.height).toBe(2);
  });

  it('errors when the layer-count limit is reached', () => {
    const layers = Array.from({ length: CONSTRAINTS.LAYERS_MAX }, (_, i) =>
      makeLayer(`layer_${String(i)}`, 1)
    );
    const layout = makeLayout({ layers });
    const result = addLayer.handle({}, { aggregate: layout });
    expect(result.ok).toBe(false);
  });

  it('adds a layer when existing layer heights already fill the drawer', () => {
    // Layer heights are defaults for new bins, so they never share out the drawer.
    const layout = makeLayout({ layers: [makeLayer('layer_1', 7)] });
    const result = addLayer.handle({}, { aggregate: layout });
    expect(result.ok).toBe(true);
  });

  it('apply() pushes the new layer onto the draft', () => {
    const layout = makeLayout();
    const result = addLayer.handle({}, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      addLayer.apply({ type: 'layer.added', payload: result.value.event.payload }, draft);
    });

    expect(applied.layers).toHaveLength(2);
    expect(applied.layers[1]).toEqual(result.value.event.payload.layer);
  });
});
