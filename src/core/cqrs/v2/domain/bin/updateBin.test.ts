import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { produce } from 'immer';
import { isErr, isOk } from '@/core/result';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { resizedCopy, updateBin } from './updateBin';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { makeLayout, makeBin } from './_testHelpers';

describe('v2 bin.update', () => {
  it('captures previous values for the fields being changed', () => {
    const bin = makeBin('bin_1', { x: gridUnits(2), y: gridUnits(3), label: 'old' });
    const layout = makeLayout({ bins: [bin] });

    const result = updateBin.handle(
      { id: 'bin_1', updates: { label: 'new' } },
      { aggregate: layout }
    );

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.previous).toEqual({ label: 'old' });
    expect(result.value.event.payload.changes).toEqual({ label: 'new' });
  });

  it('errors when the bin does not exist', () => {
    const layout = makeLayout();
    const result = updateBin.handle(
      { id: 'bin_gone', updates: { label: 'x' } },
      { aggregate: layout }
    );
    expect(result.ok).toBe(false);
  });

  it('errors when spatial update would collide', () => {
    const a = makeBin('bin_a', { x: gridUnits(0), y: gridUnits(0) });
    const b = makeBin('bin_b', { x: gridUnits(2), y: gridUnits(0) });
    const layout = makeLayout({ bins: [a, b] });

    // Try to move bin_b to bin_a's position
    const result = updateBin.handle(
      { id: 'bin_b', updates: { x: 0, y: 0 } },
      { aggregate: layout }
    );
    expect(result.ok).toBe(false);
  });

  describe('restacking', () => {
    const twoLayers = {
      layers: [
        { id: layerId('layer_1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer_2'), name: 'Layer 2', height: heightUnits(3) },
      ],
    };

    it('refuses a height that lifts the bin on top past the drawer', () => {
      const layout = makeLayout({
        ...twoLayers,
        bins: [
          makeBin('low', { height: heightUnits(3) }),
          makeBin('top', { layerId: layerId('layer_2'), height: heightUnits(4) }),
        ],
      });
      // drawer.height = 7: 3 + 4 fits, 4 + 4 does not.
      expect(
        updateBin.handle({ id: 'low', updates: { height: 4 } }, { aggregate: layout }).ok
      ).toBe(false);
      expect(
        updateBin.handle({ id: 'low', updates: { height: 2 } }, { aggregate: layout }).ok
      ).toBe(true);
    });

    it('refuses clearance that the bin on top would rest on', () => {
      const layout = makeLayout({
        ...twoLayers,
        bins: [
          makeBin('low', { height: heightUnits(3) }),
          makeBin('top', { layerId: layerId('layer_2'), height: heightUnits(2) }),
        ],
      });
      const result = updateBin.handle(
        { id: 'low', updates: { clearanceHeight: 1 } },
        { aggregate: layout }
      );
      expect(result.ok).toBe(false);
    });

    it('never refuses linking or unlinking a design', () => {
      const layout = makeLayout({
        drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(2) },
        bins: [makeBin('over', { height: heightUnits(5), linkedDesignId: designId('d') })],
      });
      const result = updateBin.handle(
        { id: 'over', updates: { linkedDesignId: null } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
    });
  });

  it('skips placement validation for staging bins', () => {
    const bin = makeBin('bin_1', { layerId: STAGING_ID });
    const layout = makeLayout({ bins: [bin] });

    const result = updateBin.handle(
      { id: 'bin_1', updates: { x: 99, y: 99 } },
      { aggregate: layout }
    );
    expect(isOk(result)).toBe(true);
  });

  it('apply() round-trip equals native Object.assign', () => {
    const bin = makeBin('bin_1', { label: 'old' });
    const layout = makeLayout({ bins: [bin] });
    const result = updateBin.handle(
      { id: 'bin_1', updates: { label: 'new' } },
      { aggregate: layout }
    );
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      updateBin.apply({ type: 'bin.updated', payload: result.value.event.payload }, draft);
    });
    const native = produce(layout, (draft) => {
      const b = draft.bins.find((b) => b.id === binId('bin_1'));
      if (b) Object.assign(b, { label: 'new' });
    });

    expect(applied).toEqual(native);
  });

  describe('overhang', () => {
    const OH = { enabled: true, left: 0, right: 14, front: 0, back: 0 };

    it('sets an explicit overhang', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { overhang: OH } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.overhang).toEqual(OH);
    });

    it('clears it when null is sent, and captures the previous value for undo', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { overhang: OH })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { overhang: null } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.overhang).toBeUndefined();
      expect(result.value.event.payload.previous.overhang).toEqual(OH);
    });

    // The values only hold for the position they were computed for, so a bare
    // move must not leave the bin extending into space it no longer borders.
    it('drops a stale overhang when the bin moves', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { overhang: OH })] });
      const result = updateBin.handle({ id: 'bin_1', updates: { x: 3 } }, { aggregate: layout });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('overhang' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.overhang).toBeUndefined();
      expect(result.value.event.payload.previous.overhang).toEqual(OH);
    });

    it('keeps an overhang supplied alongside the move (reposition + re-extend)', () => {
      const next = { enabled: true, left: 7, right: 7, front: 0, back: 0 };
      const layout = makeLayout({ bins: [makeBin('bin_1', { overhang: OH })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { x: 3, overhang: next } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.overhang).toEqual(next);
    });

    it('leaves a non-spatial update alone', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { overhang: OH })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { label: 'x' } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('overhang' in result.value.event.payload.changes).toBe(false);
    });
  });

  describe('half turn', () => {
    it('sets it, keeping the previous for undo', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const set = updateBin.handle(
        { id: 'bin_1', updates: { halfTurned: true } },
        { aggregate: layout }
      );
      expect(isOk(set) && set.value.event.payload.changes.halfTurned).toBe(true);
      expect(isOk(set) && set.value.event.payload.previous.halfTurned).toBeUndefined();
    });

    it("refuses one that would swing a design's end support out of the drawer", () => {
      const design = designId('leaning');
      registerLinkedSlantResolver(() => ({
        config: { angleDeg: 40, side: 'back', endSupport: true },
      }));
      const layout = makeLayout({ bins: [makeBin('bin_1', { linkedDesignId: design })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { halfTurned: true } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(false);
    });
  });

  describe('cell mask', () => {
    const L_MASK = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const square = { width: gridUnits(2), depth: gridUnits(2) };

    it('sets a shape and clears it with null, keeping the previous for undo', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', square)] });
      const set = updateBin.handle(
        { id: 'bin_1', updates: { cellMask: L_MASK } },
        { aggregate: layout }
      );
      expect(isOk(set) && set.value.event.payload.changes.cellMask).toEqual(L_MASK);
      expect(isOk(set) && set.value.event.payload.previous.cellMask).toBeUndefined();

      const shaped = makeLayout({ bins: [makeBin('bin_1', { ...square, cellMask: L_MASK })] });
      const cleared = updateBin.handle(
        { id: 'bin_1', updates: { cellMask: null } },
        { aggregate: shaped }
      );
      expect(isOk(cleared) && 'cellMask' in cleared.value.event.payload.changes).toBe(true);
      expect(isOk(cleared) && cleared.value.event.payload.changes.cellMask).toBeUndefined();
    });

    it('stores no shape for a mask that is not one', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', square)] });
      const full = { cols: 4, rows: 4, cells: new Array<0 | 1>(16).fill(1) };
      const result = updateBin.handle(
        { id: 'bin_1', updates: { cellMask: full } },
        { aggregate: layout }
      );
      expect(isOk(result) && result.value.event.payload.changes.cellMask).toBeUndefined();
    });

    it('refuses to clear a shape where the whole rectangle would meet another bin', () => {
      const layout = makeLayout({
        bins: [
          makeBin('bin_1', { ...square, cellMask: L_MASK }),
          makeBin('in_notch', { x: gridUnits(1), y: gridUnits(1) }),
        ],
      });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { cellMask: null } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(false);
    });
  });

  describe('slant', () => {
    const SLANT = { angleDeg: 40, side: 'back' as const, endSupport: true };

    it('sets a placed slant and clears it with null, keeping the previous for undo', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const set = updateBin.handle(
        { id: 'bin_1', updates: { slant: SLANT } },
        { aggregate: layout }
      );
      expect(isOk(set) && set.value.event.payload.changes.slant).toEqual(SLANT);
      const slanted = makeLayout({ bins: [makeBin('bin_1', { slant: SLANT })] });
      const cleared = updateBin.handle(
        { id: 'bin_1', updates: { slant: null } },
        { aggregate: slanted }
      );
      expect(isOk(cleared)).toBe(true);
      if (!isOk(cleared)) return;
      expect(cleared.value.event.payload.changes.slant).toBeUndefined();
      expect(cleared.value.event.payload.previous.slant).toEqual(SLANT);
    });

    it('refuses a lean of zero that lets a held slant land its support on another bin', () => {
      const held = makeBin('bin_1', {
        slant: SLANT,
        extendToMargin: true,
        marginTaper: { enabled: true, profile: 'draft', bandHeight: 0, angleDeg: 3 },
      });
      const layout = makeLayout({ bins: [held, makeBin('behind', { y: gridUnits(1) })] });
      const result = updateBin.handle(
        {
          id: 'bin_1',
          updates: {
            marginTaper: { enabled: true, profile: 'draft', bandHeight: 0, angleDeg: 0 },
          },
        },
        { aggregate: layout }
      );
      expect(result.ok).toBe(false);
    });

    it('refuses a slant whose end support lands on another bin', () => {
      const layout = makeLayout({
        bins: [makeBin('bin_1'), makeBin('behind', { y: gridUnits(1) })],
      });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { slant: SLANT } },
        { aggregate: layout }
      );
      expect(result.ok).toBe(false);
    });

    it('clears a slant whose support already overlaps', () => {
      const layout = makeLayout({
        bins: [makeBin('bin_1', { slant: SLANT }), makeBin('behind', { y: gridUnits(1) })],
      });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { slant: null } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
    });

    describe("a design's own support coming back", () => {
      afterEach(() => registerLinkedSlantResolver(null));
      const behind = makeBin('behind', { y: gridUnits(1) });

      it('refuses clearing a placed slant when the design support would cover a bin', () => {
        registerLinkedSlantResolver(() => ({ config: SLANT }));
        const linked = makeBin('bin_1', {
          linkedDesignId: designId('d'),
          slant: { angleDeg: 40, side: 'back' },
        });
        const layout = makeLayout({ bins: [linked, behind] });
        const result = updateBin.handle(
          { id: 'bin_1', updates: { slant: null } },
          { aggregate: layout }
        );
        expect(result.ok).toBe(false);
      });

      it('refuses resetting the overhang that keeps such a bin upright', () => {
        registerLinkedSlantResolver(() => ({ config: SLANT }));
        const expanded = makeBin('bin_1', {
          linkedDesignId: designId('d'),
          overhang: { left: 5, right: 0, front: 0, back: 0 },
        });
        const layout = makeLayout({ bins: [expanded, behind] });
        const result = updateBin.handle(
          { id: 'bin_1', updates: { overhang: null } },
          { aggregate: layout }
        );
        expect(result.ok).toBe(false);
      });
    });

    // Nothing in a slant depends on where the bin stands, unlike an overhang.
    it('keeps the slant when the bin moves', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { slant: SLANT })] });
      const result = updateBin.handle({ id: 'bin_1', updates: { x: 3 } }, { aggregate: layout });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('slant' in result.value.event.payload.changes).toBe(false);
    });
  });

  describe('linkedDesignId', () => {
    const DESIGN = designId('design_1');

    it('sets a new design id', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { linkedDesignId: 'design_2' } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;

      const next = produce(layout, (draft) => {
        updateBin.apply({ type: 'bin.updated', payload: result.value.event.payload }, draft);
      });
      expect(next.bins[0].linkedDesignId).toBe('design_2');
    });

    it('clears it when null is sent, and captures the previous value for undo', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { linkedDesignId: DESIGN })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { linkedDesignId: null } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('linkedDesignId' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.linkedDesignId).toBeUndefined();
      expect(result.value.event.payload.previous.linkedDesignId).toBe(DESIGN);

      const next = produce(layout, (draft) => {
        updateBin.apply({ type: 'bin.updated', payload: result.value.event.payload }, draft);
      });
      expect(next.bins[0].linkedDesignId).toBeUndefined();
    });
  });

  describe("the linked design's shape", () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const L = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const shaped = { width: gridUnits(2), depth: gridUnits(2) };
    const notch = makeBin('notch', { x: gridUnits(1), y: gridUnits(1) });
    const link = (layout: ReturnType<typeof makeLayout>, updates: Record<string, unknown>) =>
      updateBin.handle({ id: 'bin_1', updates }, { aggregate: layout });

    afterEach(() => registerLinkedSlantResolver(null));

    beforeEach(() =>
      registerLinkedSlantResolver((id) =>
        id === designId('d_l') ? { cellMask: L } : id === designId('d_rect') ? {} : undefined
      )
    );

    it("gives a linked bin its design's shape", () => {
      const result = link(makeLayout({ bins: [makeBin('bin_1', shaped)] }), {
        linkedDesignId: 'd_l',
      });
      expect(isOk(result) && result.value.event.payload.changes.cellMask).toEqual(L);
    });

    it('links a bin whose shape would not fit, and keeps the shape that it has', () => {
      const layout = makeLayout({
        bins: [
          makeBin('bin_1', { ...shaped, cellMask: L, linkedDesignId: designId('d_l') }),
          notch,
        ],
      });
      const result = link(layout, { linkedDesignId: 'd_rect' });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.linkedDesignId).toBe('d_rect');
      expect('cellMask' in result.value.event.payload.changes).toBe(false);
    });

    it("takes a rectangle design's full footprint when the empty cells are free", () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { ...shaped, cellMask: L })] });
      const result = link(layout, { linkedDesignId: 'd_rect' });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('cellMask' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.cellMask).toBeUndefined();
    });

    it('keeps the shape for a design that the registry does not know, and on unlink', () => {
      const layout = makeLayout({
        bins: [makeBin('bin_1', { ...shaped, cellMask: L, linkedDesignId: designId('d_l') })],
      });
      for (const updates of [{ linkedDesignId: 'd_gone' }, { linkedDesignId: null }]) {
        const result = link(layout, updates);
        expect(isOk(result) && 'cellMask' in result.value.event.payload.changes).toBe(false);
      }
    });

    it("gives a linked bin its design's shape when it resizes to the design", () => {
      const layout = makeLayout({
        bins: [
          makeBin('bin_1', { linkedDesignId: designId('d_l') }),
          makeBin('notch', { x: gridUnits(1), y: gridUnits(1) }),
        ],
      });
      const result = link(layout, { width: 2, depth: 2 });
      expect(isOk(result) && result.value.event.payload.changes.cellMask).toEqual(L);
    });

    it('keeps the rest beside a shaped knife block a rectangle when it resizes', () => {
      const layout = makeLayout({
        bins: [
          makeBin('bin_1', { linkedDesignId: designId('d_l'), pairId: 'p_1', pairRole: 'rest' }),
        ],
      });
      const result = link(layout, { width: 2, depth: 2 });
      expect(isOk(result)).toBe(true);
      expect(isOk(result) && 'cellMask' in result.value.event.payload.changes).toBe(false);
    });

    it('leaves the shape alone on an update that neither links nor resizes', () => {
      const layout = makeLayout({
        bins: [makeBin('bin_1', { ...shaped, linkedDesignId: designId('d_l') })],
      });
      const result = link(layout, { label: 'x' });
      expect(isOk(result) && 'cellMask' in result.value.event.payload.changes).toBe(false);
    });

    it('lets a shape set in the same update win over the design', () => {
      const result = link(makeLayout({ bins: [makeBin('bin_1', shaped)] }), {
        linkedDesignId: 'd_l',
        cellMask: null,
      });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.cellMask).toBeUndefined();
    });
  });

  describe('size lock', () => {
    it('rejects a width change on a locked bin', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { locked: true })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { width: 2 } },
        { aggregate: layout }
      );
      expect(result.ok).toBe(false);
    });

    it('rejects a depth or height change on a locked bin', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { locked: true })] });
      expect(
        updateBin.handle({ id: 'bin_1', updates: { depth: 3 } }, { aggregate: layout }).ok
      ).toBe(false);
      expect(
        updateBin.handle({ id: 'bin_1', updates: { height: 5 } }, { aggregate: layout }).ok
      ).toBe(false);
    });

    it('allows moving a locked bin', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { locked: true })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { x: 2, y: 1 } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
    });

    it('allows relabelling and recategorising a locked bin', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { locked: true })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { label: 'M3 screws', notes: 'ready' } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
    });

    it('accepts a dimension re-sent at its current value', () => {
      const bin = makeBin('bin_1', { locked: true, width: gridUnits(2) });
      const layout = makeLayout({ bins: [bin] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { width: 2 } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
    });

    it('resizes when the same update unlocks the bin', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { locked: true })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { locked: false, width: 2 } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.width).toBe(2);
    });

    it('rejects a resize that locks in the same update', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { locked: true, width: 2 } },
        { aggregate: layout }
      );
      expect(result.ok).toBe(false);
    });

    it('round-trips the flag through apply()', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { locked: true } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      const next = produce(layout, (draft) => {
        updateBin.apply({ type: 'bin.updated', payload: result.value.event.payload }, draft);
      });
      expect(next.bins[0].locked).toBe(true);
    });
  });

  describe('printed mark', () => {
    const changesFor = (bin: ReturnType<typeof makeBin>, updates: Record<string, unknown>) => {
      const layout = makeLayout({ bins: [bin] });
      const result = updateBin.handle({ id: bin.id, updates }, { aggregate: layout });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) throw new Error('update refused');
      return result.value.event.payload;
    };

    it('sets the mark and round-trips it through apply()', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { printed: true } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      const next = produce(layout, (draft) => {
        updateBin.apply({ type: 'bin.updated', payload: result.value.event.payload }, draft);
      });
      expect(next.bins[0].printed).toBe(true);
    });

    it('compares a draft at the height of the wall that the bin has', () => {
      // A 2° lean moves the rim of a 6u bin out by 1.3 mm, and that of a lower one by less than 1.
      const drafted = (left: number, inset: number) => {
        const none = { left: 0, right: 0, front: 0, back: 0 };
        const angleDeg = { ...none, left: 2 };
        const taper = { profile: 'draft' as const, bandHeight: 0, ...none, left: inset, angleDeg };
        return { enabled: true, ...none, left, taper };
      };
      const bin = makeBin('bin_1', {
        printed: true,
        height: heightUnits(6),
        overhang: drafted(1.3, 1.3),
      });
      expect('printed' in changesFor(bin, { overhang: drafted(1, 1.3) }).changes).toBe(true);
      expect('printed' in changesFor(bin, { overhang: drafted(0.5, 1) }).changes).toBe(false);
    });

    it('clears the mark when the bin is resized', () => {
      const payload = changesFor(makeBin('bin_1', { printed: true }), { width: 2 });
      expect('printed' in payload.changes).toBe(true);
      expect(payload.changes.printed).toBeUndefined();
      expect(payload.previous.printed).toBe(true);
    });

    it('clears the mark when the height changes', () => {
      const payload = changesFor(makeBin('bin_1', { printed: true }), { height: 4 });
      expect('printed' in payload.changes).toBe(true);
      expect(payload.changes.printed).toBeUndefined();
    });

    it('clears the mark when the bin links to another design', () => {
      const payload = changesFor(makeBin('bin_1', { printed: true }), {
        linkedDesignId: 'design_new',
      });
      expect('printed' in payload.changes).toBe(true);
      expect(payload.changes.printed).toBeUndefined();
    });

    it('clears the mark when the bin is unlinked', () => {
      const bin = makeBin('bin_1', { printed: true, linkedDesignId: designId('design_a') });
      const payload = changesFor(bin, { linkedDesignId: null });
      expect('printed' in payload.changes).toBe(true);
    });

    it('keeps the mark through a quarter turn, which prints the same bin', () => {
      const bin = makeBin('bin_1', { printed: true, width: gridUnits(2), depth: gridUnits(1) });
      const payload = changesFor(bin, { width: 1, depth: 2 });
      expect('printed' in payload.changes).toBe(false);
    });

    it('clears the mark on a quarter turn when the pitch differs in Y', () => {
      const bin = makeBin('bin_1', { printed: true, width: gridUnits(2), depth: gridUnits(1) });
      const layout = { ...makeLayout({ bins: [bin] }), gridUnitMmY: mm(50) };
      const result = updateBin.handle(
        { id: bin.id, updates: { width: 1, depth: 2 } },
        { aggregate: layout }
      );
      if (!isOk(result)) throw new Error('update refused');
      const { changes } = result.value.event.payload;
      expect('printed' in changes).toBe(true);
      expect(changes.printed).toBeUndefined();
    });

    it('keeps the mark through a move, a relabel and a re-send of the same size', () => {
      const bin = makeBin('bin_1', { printed: true });
      expect('printed' in changesFor(bin, { x: 2, y: 1 }).changes).toBe(false);
      expect('printed' in changesFor(bin, { label: 'Screws' }).changes).toBe(false);
      expect('printed' in changesFor(bin, { width: 1, height: 3 }).changes).toBe(false);
    });

    it('clears the mark when the walls change shape', () => {
      const bin = makeBin('bin_1', { printed: true, width: gridUnits(2) });
      const updates = [
        { overhang: { left: 0, right: 7, front: 0, back: 0 } },
        { slant: { angleDeg: 30, side: 'back' } },
        {
          extendToMargin: true,
          marginTaper: { profile: 'draft', bandHeight: 0, angleDeg: 3, enabled: true },
        },
      ];
      for (const update of updates) {
        expect('printed' in changesFor(bin, update).changes).toBe(true);
      }
    });

    it('keeps the mark when a margin setting moves no wall', () => {
      const bin = makeBin('bin_1', { printed: true, width: gridUnits(2) });
      const taper = { profile: 'chamfer', bandHeight: 10, enabled: true, flare: 2 };
      expect('printed' in changesFor(bin, { extendToMargin: true }).changes).toBe(false);
      expect('printed' in changesFor(bin, { marginTaper: taper }).changes).toBe(false);
    });

    it('clears the mark when the cell shape changes', () => {
      const bin = makeBin('bin_1', { printed: true, width: gridUnits(2), depth: gridUnits(2) });
      const payload = changesFor(bin, { cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } });
      expect('printed' in payload.changes).toBe(true);
      expect(payload.changes.printed).toBeUndefined();
    });

    it('clears the mark when a move drops the overhang that the print has', () => {
      const bin = makeBin('bin_1', {
        printed: true,
        overhang: { left: 0, right: 7, front: 0, back: 0 },
      });
      expect('printed' in changesFor(bin, { x: 2 }).changes).toBe(true);
      expect('printed' in changesFor(bin, { x: 0 }).changes).toBe(true);
      const plain = { ...bin, overhang: { left: 0, right: 0, front: 0, back: 0 } };
      expect('printed' in changesFor(plain, { x: 2 }).changes).toBe(false);
    });

    it('clears the mark when a bin that fills the margin leaves its edge or turns', () => {
      const bin = makeBin('bin_1', { printed: true, extendToMargin: true, width: gridUnits(2) });
      const layout = makeLayout({
        bins: [bin],
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: mm(6),
          magnetDepth: mm(2),
          paddingLeft: mm(3),
          paddingRight: mm(0),
          paddingFront: mm(0),
          paddingBack: mm(0),
        },
      });
      const clears = (updates: Record<string, unknown>): boolean => {
        const result = updateBin.handle({ id: bin.id, updates }, { aggregate: layout });
        if (!isOk(result)) throw new Error('update refused');
        return 'printed' in result.value.event.payload.changes;
      };
      expect(clears({ x: 1 })).toBe(true);
      expect(clears({ width: 1, depth: 2 })).toBe(true);
      expect(clears({ y: 1 })).toBe(false);
    });

    it('clears the mark when a half turn puts a wider wall on the other side of the part', () => {
      const linked = {
        printed: true,
        linkedDesignId: designId('design_a'),
        width: gridUnits(2),
      };
      const turn = (overhang: { left: number; right: number; front: number; back: number }) =>
        'printed' in
        changesFor(makeBin('bin_1', { ...linked, overhang }), { halfTurned: true }).changes;
      expect(turn({ left: 0, right: 7, front: 0, back: 0 })).toBe(true);
      expect(turn({ left: 7, right: 7, front: 0, back: 0 })).toBe(false);
      expect('printed' in changesFor(makeBin('bin_1', linked), { halfTurned: true }).changes).toBe(
        false
      );
    });

    it('keeps the mark when the same wall settings are sent again', () => {
      const slant = { angleDeg: 30, side: 'back' as const };
      const bin = makeBin('bin_1', { printed: true, slant });
      expect('printed' in changesFor(bin, { slant: { ...slant } }).changes).toBe(false);
      expect('printed' in changesFor(bin, { extendToMargin: false }).changes).toBe(false);
    });

    it('keeps the mark when the same update resizes and marks the bin', () => {
      const payload = changesFor(makeBin('bin_1'), { width: 2, printed: true });
      expect(payload.changes.printed).toBe(true);
    });
  });

  describe('items', () => {
    const items = [{ id: 'i1', name: 'M3 screws', qty: 40 }];

    it('sets a bin’s items and records the previous list', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1')] });
      const result = updateBin.handle({ id: 'bin_1', updates: { items } }, { aggregate: layout });
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.items).toEqual(items);
      expect(result.value.event.payload.previous.items).toBeUndefined();
    });

    it('clears them with an empty list', () => {
      const layout = makeLayout({ bins: [makeBin('bin_1', { items })] });
      const result = updateBin.handle(
        { id: 'bin_1', updates: { items: [] } },
        { aggregate: layout }
      );
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('items' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.items).toBeUndefined();
    });

    it.each([
      ['two items sharing an id', [items[0], { ...items[0], name: 'Nuts' }]],
      ['an empty name', [{ id: 'i1', name: '  ' }]],
      ['a fractional quantity', [{ id: 'i1', name: 'Screws', qty: 1.5 }]],
      ['a name past the cap', [{ id: 'i1', name: 'x'.repeat(49) }]],
    ])('rejects %s', (_name, list) => {
      expect(updateBin.payload.safeParse({ id: 'bin_1', updates: { items: list } }).success).toBe(
        false
      );
    });
  });

  describe('margin taper', () => {
    const marginTaper = (extra: Record<string, unknown>) =>
      updateBin.payload.safeParse({
        id: 'bin_1',
        updates: { marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, ...extra } },
      }).success;

    it('takes a draft with a lean from 0 to 45 degrees', () => {
      expect(marginTaper({ angleDeg: 0 })).toBe(true);
      expect(marginTaper({ angleDeg: 2.5 })).toBe(true);
      expect(marginTaper({ angleDeg: 45 })).toBe(true);
    });

    it.each([46, -1])('refuses a lean of %s degrees', (angleDeg) => {
      expect(marginTaper({ angleDeg })).toBe(false);
    });
  });
});

describe('resizedCopy', () => {
  const bin = makeBin('one', { width: gridUnits(2), printed: true });
  const layout = makeLayout({ bins: [bin] });

  it('resizes the bin with the effects of an edit, and leaves the layout alone', () => {
    const after = resizedCopy(layout, bin.id, { width: gridUnits(3) });
    if (!isOk(after)) throw new Error('refused');
    expect(after.value.bins[0]).toMatchObject({ width: 3, depth: bin.depth });
    expect(after.value.bins[0].printed).toBeUndefined();
    expect(layout.bins[0]).toBe(bin);
  });

  it('refuses a size that an edit would refuse', () => {
    const height = heightUnits(layout.drawer.height + 1);
    expect(isErr(resizedCopy(layout, bin.id, { height }))).toBe(true);
  });
});
