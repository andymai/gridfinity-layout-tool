import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { isOk } from '@/core/result';
import type { Bin, Layout, StoredBaseplateParams } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import type { DomainEvent } from '@/core/cqrs/events';
import { applyEvent } from '@/core/cqrs/projection/replay';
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
