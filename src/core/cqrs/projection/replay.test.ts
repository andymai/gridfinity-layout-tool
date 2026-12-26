import { describe, it, expect } from 'vitest';
import { applyEvent, replayEvents } from './replay';
import type { Layout, Bin } from '@/core/types';
import { binId, layerId, categoryId, layoutId, gridUnits, heightUnits, mm } from '@/core/types';
import { eventId, correlationId, commandId } from '../types';
import type { DomainEvent } from '../events';
import { STAGING_ID } from '@/core/constants';

const baseMeta = {
  id: eventId('evt_1'),
  timestamp: Date.now(),
  correlationId: correlationId('cor_1'),
  commandId: commandId('cmd_1'),
  aggregateId: layoutId('layout_1'),
  version: 1,
  schemaVersion: 1,
};

function makeLayout(bins: Bin[] = []): Layout {
  return {
    version: '1.0',
    name: 'Test',
    drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(7) },
    printBedSize: mm(256),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    categories: [{ id: categoryId('cat_1'), name: 'Default', color: '#808080' }],
    layers: [{ id: layerId('layer_1'), name: 'Layer 1', height: heightUnits(1) }],
    bins,
  };
}

function makeBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId('bin_1'),
    layerId: layerId('layer_1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(1),
    category: categoryId('cat_1'),
    label: '',
    notes: '',
    ...overrides,
  };
}

describe('applyEvent', () => {
  it('applies bin.added', () => {
    const layout = makeLayout();
    const bin = makeBin();
    const event: DomainEvent = {
      type: 'bin.added',
      payload: { bin },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.bins).toHaveLength(1);
    expect(result.bins[0].id).toBe('bin_1');
    // Original not mutated
    expect(layout.bins).toHaveLength(0);
  });

  it('applies bin.updated', () => {
    const bin = makeBin();
    const layout = makeLayout([bin]);
    const event: DomainEvent = {
      type: 'bin.updated',
      payload: {
        id: binId('bin_1'),
        changes: { label: 'Updated' },
        previous: { label: '' },
      },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.bins[0].label).toBe('Updated');
  });

  it('keeps the printed mark on bin.expandedToFit when the walls are unchanged', () => {
    const overhang = { enabled: true, left: 21, right: 21, front: 0, back: 0, feet: false };
    const layout = makeLayout([makeBin({ printed: true, overhang })]);
    const event: DomainEvent = {
      type: 'bin.expandedToFit',
      payload: {
        placements: [{ id: binId('bin_1'), x: gridUnits(0.5), y: gridUnits(0), overhang }],
        previous: [{ id: binId('bin_1'), x: gridUnits(0.5), y: gridUnits(0), overhang }],
      },
      meta: baseMeta,
    };

    expect(applyEvent(layout, event).bins[0].printed).toBe(true);
  });

  it('clears the printed mark on bin.expandedToFit when the walls grow', () => {
    const layout = makeLayout([makeBin({ printed: true })]);
    const event: DomainEvent = {
      type: 'bin.expandedToFit',
      payload: {
        placements: [
          {
            id: binId('bin_1'),
            x: gridUnits(0.5),
            y: gridUnits(0),
            overhang: { enabled: true, left: 21, right: 21, front: 0, back: 0 },
          },
        ],
        previous: [{ id: binId('bin_1'), x: gridUnits(0), y: gridUnits(0) }],
      },
      meta: baseMeta,
    };

    expect(applyEvent(layout, event).bins[0].printed).toBeUndefined();
  });

  it('clears printed marks when a layout unit changes', () => {
    const layout = makeLayout([makeBin({ printed: true })]);
    const events: DomainEvent[] = [
      { type: 'layout.heightUnitMmSet', payload: { mm: 10, previousMm: 7 }, meta: baseMeta },
      { type: 'layout.gridUnitMmSet', payload: { mm: 40, previousMm: 42 }, meta: baseMeta },
      { type: 'layout.gridUnitMmYSet', payload: { mm: 40, previousMmY: null }, meta: baseMeta },
      {
        type: 'layout.lowProfileBaseSet',
        payload: { enabled: true, previousEnabled: false },
        meta: baseMeta,
      },
    ];

    for (const event of events) {
      expect(applyEvent(layout, event).bins[0].printed).toBeUndefined();
    }
  });

  it('keeps printed marks when a layout unit is set to its current value', () => {
    const layout = makeLayout([makeBin({ printed: true })]);
    const events: DomainEvent[] = [
      { type: 'layout.heightUnitMmSet', payload: { mm: 7, previousMm: 7 }, meta: baseMeta },
      { type: 'layout.gridUnitMmYSet', payload: { mm: 42, previousMmY: null }, meta: baseMeta },
    ];

    for (const event of events) {
      expect(applyEvent(layout, event).bins[0].printed).toBe(true);
    }
  });

  it('applies bin.deleted', () => {
    const bin = makeBin();
    const layout = makeLayout([bin]);
    const event: DomainEvent = {
      type: 'bin.deleted',
      payload: { bin },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.bins).toHaveLength(0);
  });

  it('applies bin.batchMovedToStaging — stashes the listed bins in place', () => {
    const a = makeBin({ id: binId('bin_a'), x: gridUnits(2), y: gridUnits(1) });
    const b = makeBin({ id: binId('bin_b'), x: gridUnits(3) });
    const layout = makeLayout([a, b]);
    const event: DomainEvent = {
      type: 'bin.batchMovedToStaging',
      payload: { moves: [{ id: a.id, previousLayerId: layerId('layer_1') }] },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.bins.map((bin) => [bin.id, bin.layerId, bin.x, bin.y])).toEqual([
      [binId('bin_a'), STAGING_ID, 2, 1],
      [binId('bin_b'), layerId('layer_1'), 3, 0],
    ]);
  });

  it('applies bin.restoredFromStaging — returns the listed bins in place, without an overhang', () => {
    const overhang = { left: 0, right: 4, front: 0, back: 0 };
    const a = makeBin({ id: binId('bin_a'), layerId: STAGING_ID, x: gridUnits(2), overhang });
    const b = makeBin({ id: binId('bin_b'), layerId: STAGING_ID, x: gridUnits(3) });
    const layout = makeLayout([a, b]);
    const event: DomainEvent = {
      type: 'bin.restoredFromStaging',
      payload: { layerId: layerId('layer_1'), moves: [{ id: a.id, previousOverhang: overhang }] },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.bins.map((bin) => [bin.id, bin.layerId, bin.x, bin.overhang])).toEqual([
      [binId('bin_a'), layerId('layer_1'), 2, undefined],
      [binId('bin_b'), STAGING_ID, 3, undefined],
    ]);
  });

  it('applies layer.added', () => {
    const layout = makeLayout();
    const event: DomainEvent = {
      type: 'layer.added',
      payload: { layer: { id: layerId('layer_2'), name: 'Layer 2', height: heightUnits(1) } },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.layers).toHaveLength(2);
  });

  it('applies layer.deleted — removes layer and moves its bins to staging', () => {
    const bin1 = makeBin({ id: binId('bin_1'), layerId: layerId('layer_1') });
    const bin2 = makeBin({ id: binId('bin_2'), layerId: layerId('layer_2') });
    const layout = makeLayout([bin1, bin2]);
    layout.layers.push({ id: layerId('layer_2'), name: 'Layer 2', height: heightUnits(1) });

    const event: DomainEvent = {
      type: 'layer.deleted',
      payload: {
        layer: { id: layerId('layer_1'), name: 'Layer 1', height: heightUnits(1) },
        deletedBinCount: 1,
      },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.layers).toHaveLength(1);
    expect(result.layers[0].id).toBe('layer_2');
    expect(result.bins).toHaveLength(2);
    const displaced = result.bins.find((b) => b.id === 'bin_1');
    expect(displaced?.layerId).toBe(STAGING_ID);
    const untouched = result.bins.find((b) => b.id === 'bin_2');
    expect(untouched?.layerId).toBe('layer_2');
  });

  it('applies category.deleted — removes category only', () => {
    const layout = makeLayout();
    layout.categories.push({ id: categoryId('cat_2'), name: 'Tools', color: '#ff0000' });

    const event: DomainEvent = {
      type: 'category.deleted',
      payload: { category: { id: categoryId('cat_2'), name: 'Tools', color: '#ff0000' } },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.categories).toHaveLength(1);
    expect(result.categories[0].id).toBe('cat_1');
  });

  it('applies layout.nameSet', () => {
    const layout = makeLayout();
    const event: DomainEvent = {
      type: 'layout.nameSet',
      payload: { name: 'New Name', previousName: 'Test' },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.name).toBe('New Name');
  });

  it('applies drawer.updated', () => {
    const layout = makeLayout();
    const event: DomainEvent = {
      type: 'drawer.updated',
      payload: {
        changes: { width: gridUnits(8) },
        previous: { width: gridUnits(6) },
        binsDisplacedToStaging: 0,
      },
      meta: baseMeta,
    };

    const result = applyEvent(layout, event);
    expect(result.drawer.width).toBe(8);
  });
});

describe('replayEvents', () => {
  it('replays a sequence of events', () => {
    const layout = makeLayout();
    const bin = makeBin();

    const events: DomainEvent[] = [
      { type: 'bin.added', payload: { bin }, meta: { ...baseMeta, version: 1 } },
      {
        type: 'bin.updated',
        payload: {
          id: binId('bin_1'),
          changes: { label: 'Hello' },
          previous: { label: '' },
        },
        meta: { ...baseMeta, version: 2 },
      },
      {
        type: 'layout.nameSet',
        payload: { name: 'Replayed', previousName: 'Test' },
        meta: { ...baseMeta, version: 3 },
      },
    ];

    const result = replayEvents(layout, events);
    expect(result.bins).toHaveLength(1);
    expect(result.bins[0].label).toBe('Hello');
    expect(result.name).toBe('Replayed');
  });

  it('does not mutate the base layout', () => {
    const layout = makeLayout();
    const bin = makeBin();

    replayEvents(layout, [{ type: 'bin.added', payload: { bin }, meta: baseMeta }]);

    expect(layout.bins).toHaveLength(0);
  });
});
