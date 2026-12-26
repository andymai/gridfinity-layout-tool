import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import type { DrawerOutline, Layout, StoredBaseplateParams } from '@/core/types';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { applyEvent } from '@/core/cqrs/projection/replay';
import { commandId, correlationId, eventId } from '@/core/cqrs/types';
import { STAGING_ID } from '@/core/constants';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';
import { BASEPLATE_CONNECTOR_STYLES } from '@/shared/types/bin';
import { setBaseplateParams } from './setBaseplateParams';
import { makeLayout } from './_testHelpers';

// `satisfies` (not `: StoredBaseplateParams`) keeps the literal's narrow
// inferred type — e.g. omitting `connectorStyle` entirely — so this value
// stays assignable both to Layout.baseplateParams (the full stored shape)
// and to setBaseplateParams.handle()'s narrower raw Zod-inferred payload
// (which only permits a subset of connectorStyle's values).
const baseParams = {
  magnetHoles: false,
  magnetDiameter: mm(6),
  magnetDepth: mm(2),
  paddingLeft: mm(0),
  paddingRight: mm(0),
  paddingFront: mm(0),
  paddingBack: mm(0),
} satisfies StoredBaseplateParams;

describe('v2 layout.setBaseplateParams', () => {
  it('clamps padding values to >= 0', () => {
    const layout = makeLayout();
    const params = { ...baseParams, paddingLeft: mm(-5) } satisfies StoredBaseplateParams;
    const result = setBaseplateParams.handle({ params }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.params.paddingLeft).toBe(0);
  });

  it('clamps magnetDiameter to [0.5, 20]', () => {
    const layout = makeLayout();
    const params = { ...baseParams, magnetDiameter: mm(999) } satisfies StoredBaseplateParams;
    const result = setBaseplateParams.handle({ params }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.params.magnetDiameter).toBe(20);
  });

  it('captures previousParams when present', () => {
    const layout = makeLayout({ baseplateParams: baseParams });
    const result = setBaseplateParams.handle(
      { params: { ...baseParams, magnetHoles: true } },
      { aggregate: layout }
    );
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.previousParams).toEqual(baseParams);
  });

  it('preserves paddingAnchor through the handler', () => {
    const layout = makeLayout();
    const params = { ...baseParams, paddingAnchor: 'tr' } satisfies StoredBaseplateParams;
    const result = setBaseplateParams.handle({ params }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    expect(result.value.event.payload.params.paddingAnchor).toBe('tr');
  });

  it.each(BASEPLATE_CONNECTOR_STYLES)(
    'payload schema accepts the %s connector style',
    (connectorStyle) => {
      const parsed = setBaseplateParams.payload.safeParse({
        params: { ...baseParams, connectorNubs: true, connectorStyle },
      });
      expect(parsed.success).toBe(true);
    }
  );

  it('apply() installs the new params', () => {
    const layout = makeLayout();
    const result = setBaseplateParams.handle({ params: baseParams }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');

    const applied = produce(layout, (draft) => {
      setBaseplateParams.apply(
        { type: 'layout.baseplateParamsSet', payload: result.value.event.payload },
        draft
      );
    });
    expect(applied.baseplateParams).toEqual(result.value.event.payload.params);
  });

  describe('with a grid shift', () => {
    // The tip past the grid on the right gives the grid room to slide left.
    const ARROW: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 168, y: 0 },
        { x: 252, y: 63 },
        { x: 168, y: 126 },
        { x: 0, y: 126 },
      ],
      authoring: { kind: 'pen' },
    };
    const shaped = (shift: { gridShiftX?: number } = {}): Layout =>
      createTestLayout({
        drawer: {
          width: gridUnits(4),
          depth: gridUnits(3),
          height: heightUnits(12),
          outline: ARROW,
          ...(shift.gridShiftX === undefined ? {} : { gridShiftX: mm(shift.gridShiftX) }),
        },
        baseplateParams: baseParams,
        bins: [
          createTestBin({ id: binId('left'), x: gridUnits(0), y: gridUnits(0) }),
          createTestBin({ id: binId('right'), x: gridUnits(2), y: gridUnits(0) }),
        ],
      });
    const padded = { ...baseParams, paddingFront: mm(10.5) } satisfies StoredBaseplateParams;

    function run(layout: Layout, payload: Parameters<typeof setBaseplateParams.handle>[0]) {
      const { event } = expectOk(setBaseplateParams.handle(payload, { aggregate: layout }));
      const live = produce(layout, (draft) => {
        setBaseplateParams.apply({ type: setBaseplateParams.emitted, ...event }, draft);
      });
      const replayed = applyEvent(layout, {
        type: setBaseplateParams.emitted,
        payload: event.payload,
        meta: {
          id: eventId('evt'),
          timestamp: 0,
          correlationId: correlationId('cor'),
          commandId: commandId('cmd'),
          aggregateId: layoutId('layout'),
          version: 1,
          schemaVersion: 1,
        },
      });
      expect(replayed).toEqual(live);
      expect(Object.keys(replayed.drawer)).toEqual(Object.keys(live.drawer));
      return { live, payload: event.payload };
    }
    const stashed = (layout: Layout) =>
      layout.bins.filter((bin) => bin.layerId === STAGING_ID).map((bin) => bin.id);

    it('places the bins by the new params and the new shift together', () => {
      expect(stashed(run(shaped(), { params: padded }).live)).toEqual(['right']);
      const { live } = run(shaped(), { params: padded, gridShift: { gridShiftX: -44 } });
      expect(live.baseplateParams?.paddingFront).toBe(10.5);
      expect(live.drawer.gridShiftX).toBe(-44);
      expect(stashed(live)).toEqual([]);
    });

    it('takes only the shift from an update that has more', () => {
      const plain = shaped();
      const layout = { ...plain, drawer: { ...plain.drawer, outline: undefined } };
      const wider = { gridShiftX: 0, width: 2 };
      const { live, payload } = run(layout, { params: baseParams, gridShift: wider });
      expect(live.drawer.width).toBe(4);
      expect(stashed(live)).toEqual([]);
      expect(payload.gridShift).not.toHaveProperty('width');
    });

    it('limits the shift by the new params, not by the old ones', () => {
      const far = { gridShiftX: -44 };
      const old = run(shaped(), { params: baseParams, gridShift: far }).live.drawer.gridShiftX;
      expect(old).toBeGreaterThan(-44);
      expect(run(shaped(), { params: padded, gridShift: far }).live.drawer.gridShiftX).toBe(-44);
    });

    it('stores a zero shift as an absent key, and keeps the shift that it does not name', () => {
      const from = shaped({ gridShiftX: -4 });
      expect(
        run(from, { params: padded, gridShift: { gridShiftX: 0 } }).live.drawer
      ).not.toHaveProperty('gridShiftX');
      const other = run(from, { params: padded, gridShift: { gridShiftY: 1 } }).live.drawer;
      expect(other).toMatchObject({ gridShiftX: -4, gridShiftY: 1 });
      const none = run(from, { params: padded });
      expect(none.live.drawer.gridShiftX).toBe(-4);
      expect(none.payload).not.toHaveProperty('gridShift');
    });
  });
});
