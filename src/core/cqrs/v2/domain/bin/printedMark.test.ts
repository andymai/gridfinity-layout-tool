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
import { moveOutdatesPrint, printedOverhang } from './printedMark';
import { moveBinFromStaging } from './moveBinFromStaging';
import { restoreBinsFromStaging } from './restoreBinsFromStaging';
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

describe('the printed mark when a bin or its edge moves', () => {
  type Command = { apply: (event: never, draft: Layout) => void };

  function printedAfterEvent(command: Command, event: DomainEvent, layout: Layout): boolean {
    const live = produce(layout, (draft) => command.apply(event as never, draft as Layout));
    const replayed = applyEvent(layout, event);
    expect(replayed.bins[0].printed === true).toBe(live.bins[0].printed === true);
    return live.bins[0].printed === true;
  }
  const layoutOf = (bin: Partial<Bin>): Layout =>
    makeLayout({
      bins: [makeBin('bin_1', { printed: true, extendToMargin: true, ...bin })],
      baseplateParams: { ...params, paddingRight: mm(4) },
    });

  function resize(
    bin: Partial<Bin>,
    width: number,
    shiftBins?: { x: number; y: number },
    layout = layoutOf(bin)
  ): boolean {
    const result = updateDrawer.handle({ width, shiftBins }, { aggregate: layout });
    if (!isOk(result)) throw new Error('handle failed');
    const event = { type: 'drawer.updated' as const, payload: result.value.event.payload, meta };
    return printedAfterEvent(updateDrawer, event, layout);
  }

  it('goes when a resize takes the drawer edge away from the bin', () => {
    expect(resize({ x: gridUnits(5) }, 8)).toBe(false);
    expect(resize({ x: gridUnits(0) }, 8)).toBe(true);
    expect(resize({ x: gridUnits(5), extendToMargin: undefined }, 8)).toBe(true);
  });

  it('compares the bin where the resize shifts it', () => {
    const wide = (x: number): Layout => {
      const layout = layoutOf({ x: gridUnits(x) });
      return { ...layout, drawer: { ...layout.drawer, width: gridUnits(6.5) } };
    };
    const shift = { x: -0.5, y: 0 };
    expect(resize({}, 6, shift, wide(5.5))).toBe(true);
    expect(resize({}, 6, shift, wide(2.5))).toBe(true);
    expect(resize({}, 6, shift, wide(0.5))).toBe(false);
  });

  it('goes when a resize takes the bin off its edge and into the stash', () => {
    const layout = layoutOf({ x: gridUnits(5) });
    expect(resize({}, 5, undefined, layout)).toBe(false);
  });

  it('goes when the bin comes back from the stash off its edge', () => {
    const back = (x: number): boolean => {
      const layout = layoutOf({ layerId: STAGING_ID });
      const result = moveBinFromStaging.handle(
        { id: 'bin_1', layerId: 'layer_1', x, y: 0 },
        { aggregate: layout }
      );
      if (!isOk(result)) throw new Error('handle failed');
      const event = {
        type: 'bin.movedFromStaging' as const,
        payload: result.value.event.payload,
        meta,
      };
      return printedAfterEvent(moveBinFromStaging, event, layout);
    };
    expect(back(2)).toBe(false);
    expect(back(0)).toBe(true);
  });

  it('goes when the stash return drops the overhang that the print has', () => {
    const restore = (overhang: Bin['overhang']): boolean => {
      const layout = layoutOf({ layerId: STAGING_ID, extendToMargin: undefined, overhang });
      const result = restoreBinsFromStaging.handle(
        { ids: ['bin_1'], layerId: 'layer_1' },
        { aggregate: layout }
      );
      if (!isOk(result)) throw new Error('handle failed');
      const event = {
        type: 'bin.restoredFromStaging' as const,
        payload: result.value.event.payload,
        meta,
      };
      return printedAfterEvent(restoreBinsFromStaging, event, layout);
    };
    expect(restore({ left: 0, right: 7, front: 0, back: 0 })).toBe(false);
    expect(restore(undefined)).toBe(true);
  });

  it('goes when a flared bin leaves an edge that has no padding, and stays with no flare', () => {
    const leaves = (marginTaper: Bin['marginTaper']): boolean => {
      const layout = {
        ...layoutOf({ marginTaper, x: gridUnits(5) }),
        baseplateParams: params,
      };
      const result = updateDrawer.handle({ width: 8 }, { aggregate: layout });
      if (!isOk(result)) throw new Error('handle failed');
      const event = { type: 'drawer.updated' as const, payload: result.value.event.payload, meta };
      return !printedAfterEvent(updateDrawer, event, layout);
    };
    const taper = { bandHeight: 10, enabled: true };
    expect(leaves({ ...taper, profile: 'chamfer', flare: 2 })).toBe(true);
    expect(leaves({ ...taper, profile: 'chamfer', flare: 0 })).toBe(false);
    expect(leaves({ ...taper, profile: 'draft', angleDeg: 3 })).toBe(true);
    expect(leaves({ ...taper, profile: 'draft', angleDeg: 0 })).toBe(false);
  });
});

describe('moveOutdatesPrint', () => {
  const { drawer } = makeLayout({});
  const bin = (extra: Partial<Bin>): Bin => makeBin('bin_1', { extendToMargin: true, ...extra });

  it('ignores a flare and feet on a custom shape, which prints with neither', () => {
    const shaped = bin({
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
      marginTaper: { profile: 'chamfer', bandHeight: 10, enabled: true, flare: 2 },
    });
    const padded = { ...params, paddingLeft: mm(4) };
    const away = { ...shaped, x: gridUnits(3), y: gridUnits(3) };
    const overTile = { ...padded, overTile: true };
    const frame = { drawer, baseplateParams: { ...params, paddingLeft: mm(0) } };
    expect(moveOutdatesPrint(shaped, away, frame)).toBe(false);
    const from = { drawer, baseplateParams: padded };
    expect(moveOutdatesPrint(shaped, shaped, from, { drawer, baseplateParams: overTile })).toBe(
      false
    );
    expect(moveOutdatesPrint(shaped, away, from)).toBe(true);
  });

  it('tells a draft from a chamfer that matches it at one wall height only', () => {
    const frame = { drawer, baseplateParams: params };
    const draft = bin({
      marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 10 },
    });
    const twin = printedOverhang(draft, frame)?.taper;
    if (!twin) throw new Error('no taper');
    const chamfer = bin({
      marginTaper: {
        profile: 'chamfer',
        bandHeight: twin.bandHeight,
        enabled: true,
        flare: twin.left,
      },
    });
    expect(printedOverhang(chamfer, frame)?.taper).toEqual(twin);
    expect(moveOutdatesPrint(chamfer, draft, frame)).toBe(true);
    expect(moveOutdatesPrint(draft, { ...draft }, frame)).toBe(false);
  });

  it('compares an expansion with the margin that gives the same walls', () => {
    const frame = { drawer, baseplateParams: { ...params, paddingLeft: mm(4), overTile: false } };
    const expanded = (left: number): Bin =>
      bin({ overhang: { left, right: 0, front: 0, back: 0 } });
    expect(moveOutdatesPrint(expanded(4), bin({}), frame)).toBe(false);
    expect(moveOutdatesPrint(expanded(5), bin({}), frame)).toBe(true);
  });
});
