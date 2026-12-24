/**
 * Property tests for the v2 `bin.add` command.
 *
 * Two invariants every defineCommand should hold:
 *
 * 1. handle() determinism — a pure function of (payload, ctx). Calling it
 *    twice against the same frozen layout snapshot must produce structurally
 *    identical output (modulo the freshly-generated BinId).
 *
 * 2. apply() round-trip — applying the event produced by handle() to the
 *    same starting layout must give the layout that holds the new bin: the
 *    event payload and apply alone reproduce the mutation.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import type { Bin, Layout } from '@/core/types';
import { binId, designId, layerId, categoryId, heightUnits, gridUnits } from '@/core/types';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { addBin } from './addBin';

function makeLayout(overrides: Partial<Layout> = {}): Layout {
  return {
    version: '1.0',
    name: 'Test',
    drawer: { width: 6, depth: 4, height: 7 } as Layout['drawer'],
    printBedSize: 256 as Layout['printBedSize'],
    gridUnitMm: 42 as Layout['gridUnitMm'],
    heightUnitMm: 7 as Layout['heightUnitMm'],
    categories: [{ id: categoryId('cat_1'), name: 'Default', color: '#808080' }],
    layers: [{ id: layerId('layer_1'), name: 'Layer 1', height: heightUnits(3) }],
    bins: [],
    ...overrides,
  };
}

const validPayload = {
  layerId: layerId('layer_1'),
  x: 0,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  category: categoryId('cat_1'),
  label: '',
  notes: '',
};

describe('v2 bin.add', () => {
  describe('handle()', () => {
    it('checks the bin with the overhang that it arrives with', () => {
      const slanted = {
        ...validPayload,
        slant: { angleDeg: 40, side: 'front' as const, endSupport: true },
      };
      const overhang = { left: 0, right: 0, front: 5, back: 0 };
      const add = (payload: Parameters<typeof addBin.handle>[0]): boolean =>
        isOk(addBin.handle(payload, { aggregate: makeLayout() }));
      expect(add(slanted)).toBe(false);
      expect(add({ ...slanted, overhang })).toBe(true);
    });

    it('returns ok with new bin in event payload when placement is valid', () => {
      const layout = makeLayout();
      const result = addBin.handle(validPayload, { aggregate: layout });

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(typeof result.value.value).toBe('string');
      expect(result.value.value.length).toBeGreaterThan(0);
      expect(result.value.event.payload.bin).toMatchObject(validPayload);
      expect(result.value.event.payload.bin.id).toBe(result.value.value);
    });

    it('returns err when layerId references a non-existent layer', () => {
      const layout = makeLayout();
      const result = addBin.handle(
        { ...validPayload, layerId: layerId('layer_gone') },
        { aggregate: layout }
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe('VALIDATION_INVALID_LAYER');
    });

    it('returns err when placement collides with existing bin', () => {
      const existing: Bin = {
        id: binId('bin_existing'),
        layerId: layerId('layer_1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: categoryId('cat_1'),
        label: '',
        notes: '',
      };
      const layout = makeLayout({ bins: [existing] });
      const result = addBin.handle(validPayload, { aggregate: layout });

      expect(result.ok).toBe(false);
    });

    it("returns err when the new bin's end support lands on another bin", () => {
      const behind: Bin = {
        id: binId('bin_behind'),
        layerId: layerId('layer_1'),
        x: gridUnits(0),
        y: gridUnits(1),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: categoryId('cat_1'),
        label: '',
        notes: '',
      };
      const slant = { angleDeg: 40, side: 'back' as const, endSupport: true };
      const layout = makeLayout({ bins: [behind] });
      expect(addBin.handle({ ...validPayload, slant }, { aggregate: layout }).ok).toBe(false);
      expect(addBin.handle(validPayload, { aggregate: layout }).ok).toBe(true);
    });

    it('is deterministic: two invocations against same layout produce structurally identical events (modulo BinId)', () => {
      const layout = makeLayout();
      const r1 = addBin.handle(validPayload, { aggregate: layout });
      const r2 = addBin.handle(validPayload, { aggregate: layout });

      expect(isOk(r1) && isOk(r2)).toBe(true);
      if (!isOk(r1) || !isOk(r2)) return;

      // BinIds differ (generateBinId is non-deterministic by design — fresh
      // id per call). Everything else must match exactly.
      const { id: id1, ...rest1 } = r1.value.event.payload.bin;
      const { id: id2, ...rest2 } = r2.value.event.payload.bin;
      expect(id1).not.toBe(id2);
      expect(rest1).toEqual(rest2);
    });
  });

  describe('apply() round-trip', () => {
    it('applying the event to L0 yields the same bin set as native push', () => {
      const layout = makeLayout();
      const result = addBin.handle(validPayload, { aggregate: layout });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;

      // Apply path: produce a draft, apply the event
      const applied = produce(layout, (draft) => {
        addBin.apply({ type: 'bin.added', payload: result.value.event.payload }, draft);
      });

      // Native equivalent: push the bin directly
      const native = produce(layout, (draft) => {
        draft.bins.push(result.value.event.payload.bin);
      });

      expect(applied.bins).toEqual(native.bins);
      expect(applied).toEqual(native);
    });

    it('applying the event onto an empty layout produces exactly one bin', () => {
      const layout = makeLayout();
      const result = addBin.handle(validPayload, { aggregate: layout });
      if (!isOk(result)) throw new Error('handle failed');

      const applied = produce(layout, (draft) => {
        addBin.apply({ type: 'bin.added', payload: result.value.event.payload }, draft);
      });

      expect(applied.bins).toHaveLength(1);
      expect(applied.bins[0]).toEqual(result.value.event.payload.bin);
    });
  });

  describe('definition metadata', () => {
    it('declares the expected static fields', () => {
      expect(addBin.type).toBe('bin.add');
      expect(addBin.aggregate).toBe('layout');
      expect(addBin.emitted).toBe('bin.added');
      expect(addBin.schemaVersion).toBe(1);
    });
  });

  describe('items', () => {
    it('keeps the items a re-added bin carries', () => {
      const items = [{ id: 'i1', name: 'M3 screws' }];
      const parsed = addBin.payload.parse({ ...validPayload, items });
      const result = addBin.handle(parsed, { aggregate: makeLayout() });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.bin.items).toEqual(items);
    });

    it('leaves the field off for an empty list', () => {
      const parsed = addBin.payload.parse({ ...validPayload, items: [] });
      const result = addBin.handle(parsed, { aggregate: makeLayout() });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.bin).not.toHaveProperty('items');
    });
  });

  describe("a linked design's shape", () => {
    const L = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const inNotch: Bin = {
      ...validPayload,
      id: binId('notch'),
      x: gridUnits(1),
      y: gridUnits(1),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
    };
    const linked = { ...validPayload, width: 2, depth: 2, linkedDesignId: 'd_l' };

    afterEach(() => registerLinkedSlantResolver(null));

    it("places a linked bin by its design's shape, around a bin in its empty cells", () => {
      registerLinkedSlantResolver((id) => (id === designId('d_l') ? { cellMask: L } : undefined));
      const result = addBin.handle(linked, { aggregate: makeLayout({ bins: [inNotch] }) });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.bin.cellMask).toEqual(L);
    });

    it('keeps the rest beside a shaped knife block a rectangle', () => {
      registerLinkedSlantResolver((id) => (id === designId('d_l') ? { cellMask: L } : undefined));
      const rest = { ...linked, pairId: 'p_1', pairRole: 'rest' as const };
      const result = addBin.handle(rest, { aggregate: makeLayout() });
      expect(isOk(result) && result.value.event.payload.bin.cellMask).toBeUndefined();
      expect(isOk(addBin.handle(rest, { aggregate: makeLayout({ bins: [inNotch] }) }))).toBe(false);
    });

    it('takes the full rectangle for a design that the registry does not know', () => {
      registerLinkedSlantResolver(() => undefined);
      expect(addBin.handle(linked, { aggregate: makeLayout({ bins: [inNotch] }) }).ok).toBe(false);
    });

    it('keeps a half turn', () => {
      registerLinkedSlantResolver((id) => (id === designId('d_l') ? { cellMask: L } : undefined));
      const result = addBin.handle({ ...linked, halfTurned: true }, { aggregate: makeLayout() });
      expect(isOk(result) && result.value.event.payload.bin.halfTurned).toBe(true);
    });
  });
});
