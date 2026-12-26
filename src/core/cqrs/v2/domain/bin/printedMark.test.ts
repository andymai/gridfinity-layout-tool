import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Bin, Layout, StoredBaseplateParams } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import type { DomainEvent } from '@/core/cqrs/events';
import { applyEvent } from '@/core/cqrs/projection/replay';
import { updateDrawer } from '../drawer/updateDrawer';
import { setActiveBaseplate } from '../layout/setActiveBaseplate';
import { setBaseplateParams } from '../layout/setBaseplateParams';
import { makeBin, makeLayout } from './_testHelpers';

const params = {
  magnetHoles: false,
  magnetDiameter: mm(6),
  magnetDepth: mm(2),
  paddingLeft: mm(3),
  paddingRight: mm(0),
  paddingFront: mm(0),
  paddingBack: mm(0),
} satisfies StoredBaseplateParams;

const meta = { eventId: 'e', timestamp: 0 } as unknown as DomainEvent['meta'];

function printedAfter(bin: Partial<Bin>, change: Partial<typeof params> & { overTile?: boolean }) {
  const layout: Layout = makeLayout({
    bins: [makeBin('bin_1', { printed: true, extendToMargin: true, ...bin })],
    baseplateParams: params,
  });
  const next = { ...params, ...change };
  const set = setBaseplateParams.handle({ params: next }, { aggregate: layout });
  const active = setActiveBaseplate.handle(
    { designId: 'baseplate_1', params: next },
    { aggregate: layout }
  );
  if (!isOk(set) || !isOk(active)) throw new Error('handle failed');
  const setEvent = {
    type: 'layout.baseplateParamsSet' as const,
    payload: set.value.event.payload,
    meta,
  };
  const activeEvent = {
    type: 'layout.activeBaseplateSet' as const,
    payload: active.value.event.payload,
    meta,
  };
  const marks = [
    produce(layout, (draft) => setBaseplateParams.apply(setEvent, draft)),
    produce(layout, (draft) => setActiveBaseplate.apply(activeEvent, draft)),
    applyEvent(layout, setEvent),
    applyEvent(layout, activeEvent),
  ].map((after) => after.bins[0].printed === true);
  expect(new Set(marks).size).toBe(1);
  return marks[0];
}

describe('the printed mark when the baseplate padding changes', () => {
  it('goes from a bin whose walls reach the padding that changed', () => {
    expect(printedAfter({}, { paddingLeft: mm(8) })).toBe(false);
    expect(printedAfter({}, { overTile: true })).toBe(false);
  });

  it('stays on a bin that the padding does not reach', () => {
    expect(printedAfter({}, { paddingRight: mm(8) })).toBe(true);
    expect(printedAfter({ x: gridUnits(1) }, { paddingLeft: mm(8) })).toBe(true);
    expect(printedAfter({ extendToMargin: undefined }, { paddingLeft: mm(8) })).toBe(true);
  });

  it('stays when the bin has its own overhang, which wins over the padding', () => {
    const overhang = { left: 5, right: 0, front: 0, back: 0 };
    expect(printedAfter({ overhang }, { paddingLeft: mm(8) })).toBe(true);
  });

  it('stays when the change leaves the padding as it was', () => {
    expect(printedAfter({}, { magnetDepth: mm(3) })).toBe(true);
  });
});

describe('the printed mark when the drawer takes another size', () => {
  const padded = { ...params, paddingLeft: mm(0), paddingRight: mm(8) };
  const resized = (
    bin: Partial<Bin>,
    from: number,
    update: Parameters<typeof updateDrawer.handle>[0]
  ): Bin => {
    const base = makeLayout({
      bins: [makeBin('bin_1', { printed: true, extendToMargin: true, ...bin })],
      baseplateParams: padded,
    });
    const layout: Layout = { ...base, drawer: { ...base.drawer, width: gridUnits(from) } };
    const handled = updateDrawer.handle(update, { aggregate: layout });
    if (!isOk(handled)) throw new Error('handle failed');
    const event = { type: 'drawer.updated' as const, payload: handled.value.event.payload, meta };
    const [live, replayed] = [
      produce(layout, (draft) => updateDrawer.apply(event, draft)),
      applyEvent(layout, event),
    ].map((after) => after.bins[0]);
    expect(replayed).toEqual(live);
    return live;
  };
  const x = gridUnits(3);

  it('goes from a bin that comes to a padded edge, or leaves one', () => {
    expect(resized({ x }, 4.5, { width: 4 }).printed).toBeUndefined();
    expect(resized({ x }, 4, { width: 5 }).printed).toBeUndefined();
  });

  it('stays on a bin whose walls keep their reach', () => {
    expect(resized({ x: gridUnits(1) }, 4.5, { width: 4 }).printed).toBe(true);
    expect(resized({ x }, 4, { depth: 6 }).printed).toBe(true);
    expect(resized({ x, extendToMargin: undefined }, 4.5, { width: 4 }).printed).toBe(true);
    const overhang = { left: 0, right: 5, front: 0, back: 0 };
    expect(resized({ x, overhang }, 4.5, { width: 4 }).printed).toBe(true);
  });

  describe('at an edge with no padding', () => {
    const chamfer = { profile: 'chamfer' as const, bandHeight: 10, enabled: true, flare: 4 };
    const leavesBack = (bin: Partial<Bin>): Bin['printed'] =>
      resized({ x: gridUnits(1), y: gridUnits(3), ...bin }, 4, { depth: 5 }).printed;

    it('goes from a bin whose taper flares there', () => {
      expect(leavesBack({ marginTaper: chamfer })).toBeUndefined();
      const draft = { ...chamfer, profile: 'draft' as const, flare: undefined, angleDeg: 5 };
      expect(leavesBack({ marginTaper: draft })).toBeUndefined();
    });

    it('stays on a bin with straight walls there', () => {
      expect(leavesBack({})).toBe(true);
      expect(leavesBack({ marginTaper: { ...chamfer, enabled: false } })).toBe(true);
      expect(leavesBack({ marginTaper: { ...chamfer, flare: 0 } })).toBe(true);
      const cellMask = {
        cols: 4,
        rows: 4,
        cells: Array.from({ length: 16 }, (_, i): 0 | 1 => (i ? 1 : 0)),
      };
      const shaped = { cellMask, y: gridUnits(2), width: gridUnits(2), depth: gridUnits(2) };
      expect(leavesBack({ ...shaped, marginTaper: chamfer })).toBe(true);
    });
  });

  it('stays on a bin that moves with the edge', () => {
    const moved = resized({ x: gridUnits(3.5) }, 4.5, { width: 4, shiftBins: { x: -0.5, y: 0 } });
    expect(moved).toMatchObject({ x: 3, printed: true });
  });

  it('stays on a bin that goes to the stash', () => {
    const { layerId, printed } = resized({ x: gridUnits(4) }, 5, { width: 4 });
    expect({ layerId, printed }).toEqual({ layerId: STAGING_ID, printed: true });
  });
});
