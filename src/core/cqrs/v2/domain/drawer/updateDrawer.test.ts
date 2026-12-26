import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isOk } from '@/core/result';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import type { DrawerOutline, Layout } from '@/core/types';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import { normalizeDrawerOutline } from '@/shared/utils/drawerOutline';
import { updateDrawer } from './updateDrawer';
import { makeLayout, makeBin } from './_testHelpers';
import { applyEvent } from '../../../projection/replay';

describe('v2 drawer.update', () => {
  it('clamps width to GRID_MAX', () => {
    const layout = makeLayout();
    const result = updateDrawer.handle({ width: 9999 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.width).toBe(gridUnits(CONSTRAINTS.GRID_MAX));
  });

  it('clamps an empty drawer to the smallest grid and the lowest layer', () => {
    const layout = makeLayout({ bins: [] });
    const result = updateDrawer.handle(
      { width: 0.1, depth: 0.1, height: 1 },
      { aggregate: layout }
    );
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.changes).toMatchObject({
      width: CONSTRAINTS.GRID_MIN,
      depth: CONSTRAINTS.GRID_MIN,
      height: CONSTRAINTS.MIN_LAYER_HEIGHT,
    });
  });

  it('stores the edges that hold the partial cells', () => {
    const layout = makeLayout();
    const result = updateDrawer.handle(
      { fractionalEdgeX: 'start', fractionalEdgeY: 'start' },
      { aggregate: layout }
    );
    if (!isOk(result)) throw new Error('handle failed');
    const { payload } = result.value.event;
    const after = produce(layout, (draft) => {
      updateDrawer.apply({ type: 'drawer.updated', payload }, draft);
    });
    expect(after.drawer).toMatchObject({ fractionalEdgeX: 'start', fractionalEdgeY: 'start' });
  });

  it('clamps height to the tallest stack, not the sum of layer heights', () => {
    const layout = makeLayout({
      layers: [
        { id: 'layer_1' as never, name: 'L1', height: heightUnits(6) },
        { id: 'layer_2' as never, name: 'L2', height: heightUnits(6) },
      ],
      bins: [makeBin('low', 0, 0), { ...makeBin('high', 0, 0, 'layer_2'), height: heightUnits(2) }],
    });
    const result = updateDrawer.handle({ height: 1 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    // Layers sum to 12u, but the only stack is 3u + 2u.
    expect(result.value.event.payload.changes.height).toBe(heightUnits(5));
  });

  it('floors the height on the bins left after a resize stashes the rest', () => {
    const layout = makeLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(12) },
      bins: [{ ...makeBin('far', 5, 0), height: heightUnits(8) }],
    });
    const result = updateDrawer.handle({ width: 4, height: 2 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.displacedBinIds).toEqual([binId('far')]);
    expect(result.value.event.payload.changes.height).toBe(heightUnits(2));
  });

  it('never raises a drawer already shorter than its tallest stack', () => {
    const layout = makeLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(4) },
      layers: [
        { id: 'layer_1' as never, name: 'L1', height: heightUnits(3) },
        { id: 'layer_2' as never, name: 'L2', height: heightUnits(3) },
      ],
      bins: [makeBin('low', 0, 0), makeBin('high', 0, 0, 'layer_2')],
    });
    const result = updateDrawer.handle({ height: 2 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.height).toBe(heightUnits(4));
  });

  it('captures displacedBinIds when shrinking the drawer', () => {
    // Drawer is 6x4. Bin at (5, 0) with size 1x1 fits. Shrink to 4x4 — bin
    // is now out of bounds and should be in displacedBinIds.
    const layout = makeLayout({ bins: [makeBin('bin_a', 5, 0), makeBin('bin_b', 0, 0)] });
    const result = updateDrawer.handle({ width: 4 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.displacedBinIds).toEqual([binId('bin_a')]);
    expect(result.value.event.payload.binsDisplacedToStaging).toBe(1);
  });

  it('does not displace bins already in staging', () => {
    const stagingBin = makeBin('bin_s', 99, 99, STAGING_ID);
    const layout = makeLayout({ bins: [stagingBin] });
    const result = updateDrawer.handle({ width: 1 }, { aggregate: layout });

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.displacedBinIds).toEqual([]);
  });

  it('apply() updates drawer AND moves displaced bins to STAGING_ID', () => {
    const layout = makeLayout({ bins: [makeBin('bin_a', 5, 0), makeBin('bin_b', 0, 0)] });
    const result = updateDrawer.handle({ width: 4 }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      updateDrawer.apply({ type: 'drawer.updated', payload: result.value.event.payload }, draft);
    });

    expect(applied.drawer.width).toBe(gridUnits(4));
    expect(applied.bins.find((b) => b.id === binId('bin_a'))?.layerId).toBe(STAGING_ID);
    expect(applied.bins.find((b) => b.id === binId('bin_b'))?.layerId).not.toBe(STAGING_ID);
  });
});

describe('v2 drawer.update with a bin that has an overhang', () => {
  const layout = makeLayout({
    bins: [
      { ...makeBin('edge', 3, 0), overhang: { left: 0, right: 21, front: 0, back: 0 } },
      {
        ...makeBin('off', 3, 1),
        overhang: { enabled: false, left: 0, right: 21, front: 0, back: 0 },
      },
      { ...makeBin('out', 4, 0), overhang: { left: 0, right: 21, front: 0, back: 0 } },
    ],
  });
  const dropped = (update: Parameters<typeof updateDrawer.handle>[0]) => {
    const result = updateDrawer.handle(update, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    return result.value.event.payload.droppedOverhangIds;
  };

  it('drops the overhang that a smaller drawer has no room for', () => {
    expect(dropped({ width: 4 })).toEqual([binId('edge')]);
  });

  it('keeps each overhang when the drawer keeps its room or its size', () => {
    expect(dropped({ depth: 3 })).toBeUndefined();
    expect(dropped({ height: 7 })).toBeUndefined();
  });
});

describe('v2 drawer.update with a bin shift', () => {
  const halfStart = makeLayout({
    drawer: {
      width: gridUnits(6.5),
      depth: gridUnits(4),
      height: heightUnits(7),
      fractionalEdgeX: 'start',
    },
    bins: [
      { ...makeBin('half', 0, 0), width: gridUnits(0.5) },
      makeBin('near', 0.5, 0),
      { ...makeBin('far', 5.5, 0), overhang: { left: 0, right: 3, front: 0, back: 0 } },
      makeBin('stashed', 2.5, 1, STAGING_ID),
    ],
    baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(5), paddingRight: mm(3) },
  });
  const update = { width: 6, shiftBins: { x: -0.5, y: 0 } };

  const run = (layout: Layout) => {
    const result = updateDrawer.handle(update, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    const { payload } = result.value.event;
    const after = produce(layout, (draft) => {
      updateDrawer.apply({ type: 'drawer.updated', payload }, draft);
    });
    return { payload, after };
  };
  const placeOf = (layout: Layout, id: string) => {
    const bin = layout.bins.find((b) => b.id === binId(id));
    return { x: bin?.x, y: bin?.y, layerId: bin?.layerId };
  };

  it('moves each placed bin with the grid and stashes the ones that leave it', () => {
    const { payload, after } = run(halfStart);
    expect(payload.displacedBinIds).toEqual([binId('half')]);
    expect(after.drawer.width).toBe(6);
    expect(placeOf(after, 'near')).toEqual({ x: 0, y: 0, layerId: 'layer_1' });
    expect(placeOf(after, 'far')).toEqual({ x: 5, y: 0, layerId: 'layer_1' });
    expect(placeOf(after, 'half')).toEqual({ x: 0, y: 0, layerId: STAGING_ID });
  });

  it('keeps a stashed bin where it was and the overhang of a moved one', () => {
    const { after } = run(halfStart);
    expect(placeOf(after, 'stashed')).toEqual({ x: 2.5, y: 1, layerId: STAGING_ID });
    expect(after.bins.find((b) => b.id === binId('far'))?.overhang).toEqual({
      left: 0,
      right: 3,
      front: 0,
      back: 0,
    });
  });

  it('replays to the same layout', () => {
    const { payload, after } = run(halfStart);
    const replayed = applyEvent(halfStart, { type: 'drawer.updated', payload } as never);
    expect(replayed.bins).toEqual(after.bins);
    expect(replayed.drawer).toEqual(after.drawer);
  });

  it('drops only an overhang that the plate no longer holds', () => {
    const sides = { left: 0, right: 0, front: 0, back: 0 };
    const intoHalfCell = { ...makeBin('left', 0.5, 0), overhang: { ...sides, left: 21 } };
    const intoGap = { ...makeBin('gap', 2.5, 1), overhang: { ...sides, left: 21 } };
    const intoMargin = { ...makeBin('margin', 0.5, 2), overhang: { ...sides, left: 5 } };
    const layout = { ...halfStart, bins: [intoHalfCell, intoGap, intoMargin] };

    const { payload, after } = run(layout);

    expect(payload.droppedOverhangIds).toEqual([binId('left')]);
    expect(after.bins.map((bin) => bin.overhang)).toEqual([
      undefined,
      intoGap.overhang,
      intoMargin.overhang,
    ]);
    const replayed = applyEvent(layout, { type: 'drawer.updated', payload } as never);
    expect(replayed.bins).toEqual(after.bins);
  });

  it('leaves the shift out of the drawer', () => {
    const { after } = run(halfStart);
    expect(after.drawer).not.toHaveProperty('shiftBins');
  });
});

describe('v2 drawer.update with an outline', () => {
  const U = 42;
  const L_OUTLINE = {
    vertices: [
      { x: 0, y: 0 },
      { x: 6 * U, y: 0 },
      { x: 6 * U, y: 2 * U },
      { x: 4 * U, y: 2 * U },
      { x: 4 * U, y: 4 * U },
      { x: 0, y: 4 * U },
    ],
  };
  const withOutline = (outline: DrawerOutline = L_OUTLINE): Layout => {
    const base = makeLayout();
    return { ...base, drawer: { ...base.drawer, outline } };
  };

  it('clamps a shrink to the outline bounding grid and never touches the shape (#3149)', () => {
    // The L-shape spans the full 6×4 extent — a shrink below that would cut
    // into the drawn shape, so the width clamps back up to 6.
    const result = updateDrawer.handle({ width: 5 }, { aggregate: withOutline() });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const changes = result.value.event.payload.changes;
    expect(changes.width).toBe(gridUnits(6));
    expect('outline' in changes).toBe(false);
  });

  it('keeps the outline byte-identical across a grow', () => {
    const result = updateDrawer.handle({ width: 8, depth: 6 }, { aggregate: withOutline() });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const payload = result.value.event.payload;
    expect(payload.changes.width).toBe(gridUnits(8));
    expect(payload.changes.depth).toBe(gridUnits(6));
    expect('outline' in payload.changes).toBe(false);

    const next = produce(withOutline(), (draft) => {
      updateDrawer.apply({ payload } as never, draft);
    });
    expect(next.drawer.outline).toBe(L_OUTLINE);
  });

  it('clamps to the half-unit ceiling of a shape that overhangs whole units', () => {
    // Shape reaching to 4.2 units needs a 4.5-unit drawer.
    const layout = withOutline({
      vertices: [
        { x: 0, y: 0 },
        { x: 4.2 * U, y: 0 },
        { x: 4.2 * U, y: 4 * U },
        { x: 0, y: 4 * U },
      ],
    });
    const result = updateDrawer.handle({ width: 3 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.width).toBe(gridUnits(4.5));
  });

  it('floors on the outline MAX, not its width — an offset shape counts from its far edge', () => {
    // Shape spanning [2u, 5u]: only 3 units wide, but the drawer must keep
    // reaching 5 units for it to stay inside.
    const layout = withOutline({
      vertices: [
        { x: 2 * U, y: 0 },
        { x: 5 * U, y: 0 },
        { x: 5 * U, y: 3 * U },
        { x: 2 * U, y: 3 * U },
      ],
    });
    const result = updateDrawer.handle({ width: 3 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.width).toBe(gridUnits(5));
  });

  it('drops a rectangle-equivalent outline when the shrink lands on its bbox', () => {
    // 4×4 rect outline inside the 6×4 drawer (a real shape at 6 wide).
    // Shrinking to exactly 4 makes it trace the full rectangle — normalized
    // to "no outline", same as setOutline and the read-side guard.
    const layout = withOutline({
      vertices: [
        { x: 0, y: 0 },
        { x: 4 * U, y: 0 },
        { x: 4 * U, y: 4 * U },
        { x: 0, y: 4 * U },
      ],
    });
    const result = updateDrawer.handle({ width: 4 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const payload = result.value.event.payload;
    expect(payload.changes.width).toBe(gridUnits(4));
    expect('outline' in payload.changes).toBe(true);
    expect(payload.changes.outline).toBeUndefined();

    const next = produce(layout, (draft) => {
      updateDrawer.apply({ payload } as never, draft);
    });
    expect('outline' in next.drawer).toBe(false);
  });

  it('displaces bins that fall outside the unchanged outline after a grow', () => {
    // Growing depth leaves the shape as-is; a bin in the notch column stays
    // displaced.
    const layout = { ...withOutline(), bins: [makeBin('bin_notch', 5, 3)] };
    const result = updateDrawer.handle({ depth: 6 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.displacedBinIds).toEqual([binId('bin_notch')]);
  });

  it('replay of a legacy outline-reset event still deletes the key', () => {
    // Events persisted carried an adapted (or reset) outline in
    // `changes`; apply()/replay must keep honouring them.
    const event = {
      type: 'drawer.updated',
      payload: {
        changes: { width: gridUnits(4), outline: undefined },
        previous: { width: gridUnits(6), outline: L_OUTLINE },
        binsDisplacedToStaging: 0,
        displacedBinIds: [],
      },
    } as never;
    const replayed = applyEvent(withOutline(), event);
    expect('outline' in replayed.drawer).toBe(false);
  });

  it('leaves the outline untouched when only height changes', () => {
    const result = updateDrawer.handle({ height: 9 }, { aggregate: withOutline() });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect('outline' in result.value.event.payload.changes).toBe(false);
  });

  describe('measuredMm', () => {
    it('stores the measured drawer size', () => {
      const layout = makeLayout();
      const result = updateDrawer.handle(
        { width: 10, measuredMm: { width: 450, depth: 380, height: 60 } },
        { aggregate: layout }
      );

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.measuredMm).toEqual({
        width: 450,
        depth: 380,
        height: 60,
      });
      const applied = produce(layout, (draft) => {
        updateDrawer.apply({ type: 'drawer.updated', payload: result.value.event.payload }, draft);
      });
      expect(applied.drawer.measuredMm).toEqual({ width: 450, depth: 380, height: 60 });
    });

    it('clamps measured values to the sane mm range', () => {
      const result = updateDrawer.handle(
        { measuredMm: { width: 999999, depth: 0 } },
        { aggregate: makeLayout() }
      );

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.measuredMm).toEqual({
        width: CONSTRAINTS.MEASURED_MM_MAX,
        depth: CONSTRAINTS.MEASURED_MM_MIN,
      });
    });

    it('null clears the stored measurement via a present-but-undefined change', () => {
      const layout = {
        ...makeLayout(),
        drawer: { ...makeLayout().drawer, measuredMm: { width: 450, depth: 380 } },
      };
      const result = updateDrawer.handle({ measuredMm: null }, { aggregate: layout });

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('measuredMm' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.measuredMm).toBeUndefined();
      const applied = produce(layout, (draft) => {
        updateDrawer.apply({ type: 'drawer.updated', payload: result.value.event.payload }, draft);
      });
      expect('measuredMm' in applied.drawer).toBe(false);

      // Replay must delete the key the same way apply() does.
      const replayed = applyEvent(layout, {
        type: 'drawer.updated',
        payload: result.value.event.payload,
      } as never);
      expect('measuredMm' in replayed.drawer).toBe(false);
    });

    it('captures the previous measurement for undo', () => {
      const layout = {
        ...makeLayout(),
        drawer: { ...makeLayout().drawer, measuredMm: { width: 450, depth: 380 } },
      };
      const result = updateDrawer.handle(
        { measuredMm: { width: 500, depth: 400 } },
        { aggregate: layout }
      );

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.previous.measuredMm).toEqual({ width: 450, depth: 380 });
    });

    it('leaves the measurement untouched when not in the payload', () => {
      const result = updateDrawer.handle({ width: 8 }, { aggregate: makeLayout() });

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('measuredMm' in result.value.event.payload.changes).toBe(false);
    });
  });

  describe('gridShift (#3157)', () => {
    it('clamps the shift to half the pitch per axis', () => {
      const result = updateDrawer.handle(
        { gridShiftX: 30, gridShiftY: -30 },
        { aggregate: makeLayout() }
      );

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.gridShiftX).toBe(21);
      expect(result.value.event.payload.changes.gridShiftY).toBe(-21);
    });

    it('keeps a large shift on a large-pitch layout (pitch ceiling, not 42mm)', () => {
      const layout = { ...makeLayout(), gridUnitMm: mm(200) };
      const result = updateDrawer.handle({ gridShiftX: 90 }, { aggregate: layout });

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect(result.value.event.payload.changes.gridShiftX).toBe(90);
    });

    it('stores a zero shift as an absent key', () => {
      const layout = {
        ...makeLayout(),
        drawer: { ...makeLayout().drawer, gridShiftX: mm(5) },
      };
      const result = updateDrawer.handle({ gridShiftX: 0 }, { aggregate: layout });

      expect(isOk(result)).toBe(true);
      if (!isOk(result)) return;
      expect('gridShiftX' in result.value.event.payload.changes).toBe(true);
      expect(result.value.event.payload.changes.gridShiftX).toBeUndefined();
      const applied = produce(layout, (draft) => {
        updateDrawer.apply({ type: 'drawer.updated', payload: result.value.event.payload }, draft);
      });
      expect('gridShiftX' in applied.drawer).toBe(false);

      const replayed = applyEvent(layout, {
        type: 'drawer.updated',
        payload: result.value.event.payload,
      } as never);
      expect('gridShiftX' in replayed.drawer).toBe(false);
    });
  });
});

describe('v2 drawer.update with a measured drawer under the shape (#3635)', () => {
  const U = 42;
  // The reported layout: a T traced on a drawer measured 931 x 327mm, laid on
  // a 22 x 8 grid. 22u is 924mm, so the perimeter reaches 7mm past the grid.
  const MEASURED = { width: 931, depth: 327 };
  const T_SHAPE: DrawerOutline = {
    vertices: [
      { x: 0, y: 0 },
      { x: 931, y: 0 },
      { x: 931, y: 327 },
      { x: 672, y: 327 },
      { x: 672, y: 189 },
      { x: 273, y: 189 },
      { x: 273, y: 327 },
      { x: 0, y: 327 },
    ],
  };
  const reportedLayout = (): Layout => {
    const base = makeLayout();
    return {
      ...base,
      gridUnitMm: mm(U),
      drawer: {
        ...base.drawer,
        width: gridUnits(22),
        depth: gridUnits(8),
        measuredMm: MEASURED,
        outline: T_SHAPE,
      },
    };
  };

  it('shrinks the grid inside the measured perimeter', () => {
    const layout = reportedLayout();
    const result = updateDrawer.handle({ width: 21, depth: 7 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const payload = result.value.event.payload;
    expect(payload.changes.width).toBe(gridUnits(21));
    expect(payload.changes.depth).toBe(gridUnits(7));
    // The shape is the material; a smaller grid never touches it.
    expect('outline' in payload.changes).toBe(false);
    const next = produce(layout, (draft) => {
      updateDrawer.apply({ type: 'drawer.updated', payload }, draft);
    });
    expect(next.drawer.outline).toBe(T_SHAPE);
  });

  it('survives the read-side normalizer after the shrink', () => {
    // The floor exists to keep the normalizer from clipping the shape on the
    // next load. Releasing it is only sound because outlineExtentMm reads the
    // measurement — so prove the round trip, not just the clamp.
    const layout = reportedLayout();
    const result = updateDrawer.handle({ width: 12, depth: 4 }, { aggregate: layout });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const shrunk = produce(layout, (draft) => {
      updateDrawer.apply({ type: 'drawer.updated', payload: result.value.event.payload }, draft);
    });
    expect(normalizeDrawerOutline(shrunk).drawer.outline).toEqual(T_SHAPE);
  });

  it('still floors on the shape once the measurement is cleared in the same command', () => {
    // Floors read the measurement that LANDS, not the one being replaced.
    const result = updateDrawer.handle(
      { width: 12, measuredMm: null },
      { aggregate: reportedLayout() }
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.width).toBe(gridUnits(22.5));
  });

  it('releases the floor when the measurement is recorded in the same command', () => {
    const base = reportedLayout();
    const unmeasured: Layout = {
      ...base,
      drawer: { ...base.drawer, measuredMm: undefined },
    };
    const result = updateDrawer.handle(
      { width: 12, measuredMm: MEASURED },
      { aggregate: unmeasured }
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.event.payload.changes.width).toBe(gridUnits(12));
  });
});
