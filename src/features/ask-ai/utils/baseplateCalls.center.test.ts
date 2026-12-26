import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Bin, Drawer, StoredBaseplateParams } from '@/core/types';
import type { PreparedCall } from '@/agent/client/session';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  applyBaseplateCall,
  currentBaseplateChange,
  prepareBaseplateCall,
  stashedByChange,
} from './baseplateCalls';
import type { BaseplateCallData, BaseplateCheck } from './baseplateCalls';

const call = (center: string) => ({
  id: 'toolu_c',
  name: 'propose_baseplate_changes',
  input: { summary: 'Center the grid', center },
});
const mutations = () => createCqrsMutations(commandBus);
const live = () => useLayoutStore.getState().layout;
const bin = (id: string, x: number, width: number): Bin =>
  createTestBin({
    id: binId(id),
    label: id,
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(width),
    depth: gridUnits(1),
  });
const placeOf = (id: string) => {
  const found = live().bins.find((one) => one.id === id);
  return found && { x: found.x, stashed: found.layerId === STAGING_ID };
};

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: {
        width: gridUnits(4.5),
        depth: gridUnits(3),
        height: heightUnits(6),
        fractionalEdgeX: 'start',
      },
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(12), paddingBack: mm(8) },
      bins: [bin('Pens', 0, 0.5), bin('Tape', 0.5, 2)],
    }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('a card that centers the grid', () => {
  it('evens the margins, and gives the whole-cell grid with the result', async () => {
    const card = prepareBaseplateCall(call('equalMargins'));
    expect(card.settled).toBeUndefined();
    const result = await applyBaseplateCall(card, mutations());
    expect(result).toEqual({
      outcome: 'applied',
      wholeCells: { width: 4, depth: 3, sideMm: 16.5, endMm: 4, stashed: 1 },
    });
    expect(live().baseplateParams).toMatchObject({ paddingLeft: 6, paddingRight: 6 });
    expect(live().drawer.width).toBe(4.5);
    expect(placeOf('Pens')).toEqual({ x: 0, stashed: false });
  });

  it('names the bins that leave, and drops the half cell with one undo step', async () => {
    const before = live();
    const card = prepareBaseplateCall(call('wholeCells'));
    const now = currentBaseplateChange(card);
    expect(now && stashedByChange(card, now)).toEqual(['Pens']);
    const steps = useHistoryStore.getState().past.length;
    expect(await applyBaseplateCall(card, mutations())).toEqual({ outcome: 'applied' });
    expect(live().drawer).toMatchObject({ width: 4, depth: 3 });
    expect(live().baseplateParams).toMatchObject({ paddingLeft: 16.5, paddingRight: 16.5 });
    expect(live().baseplateParams?.syncWithLayout).toBe(before.baseplateParams?.syncWithLayout);
    expect(placeOf('Pens')).toMatchObject({ stashed: true });
    expect(placeOf('Tape')).toEqual({ x: 0, stashed: false });
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
    useHistoryStore.getState().undo();
    expect(live().drawer).toEqual(before.drawer);
    expect(live().bins).toEqual(before.bins);
    expect(live().baseplateParams).toEqual(before.baseplateParams);
  });

  it('trims a bin that fills the old margin to the new one, in the same undo step', async () => {
    const filled = { enabled: true, left: 12, right: 0, front: 0, back: 0 };
    useLayoutStore.setState(({ layout }) => ({
      layout: { ...layout, bins: [{ ...bin('Pens', 0, 0.5), overhang: filled }] },
    }));
    const steps = useHistoryStore.getState().past.length;
    await applyBaseplateCall(prepareBaseplateCall(call('equalMargins')), mutations());
    expect(live().baseplateParams?.paddingLeft).toBe(6);
    expect(live().bins[0].overhang).toEqual({ ...filled, left: 6 });
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
  });

  it('fits the bins to the base that the same card sets', async () => {
    // A low-profile base makes the wall taller, and a taller wall leans out further.
    const none = { left: 0, right: 0, front: 0, back: 0 };
    const angleDeg = { ...none, left: 2 };
    const taper = { profile: 'draft' as const, bandHeight: 0, ...none, angleDeg };
    const drafted = { ...bin('Pens', 0, 0.5), height: heightUnits(6) };
    useLayoutStore.setState(({ layout }) => ({
      layout: { ...layout, bins: [{ ...drafted, overhang: { ...none, left: 12, taper } }] },
    }));
    const steps = useHistoryStore.getState().past.length;
    const both = call('equalMargins');
    const set = [{ path: 'lowProfileBase', value: true }];
    await applyBaseplateCall(
      prepareBaseplateCall({ ...both, input: { ...both.input, set } }),
      mutations()
    );
    expect(live().lowProfileBase).toBe(true);
    expect(live().baseplateParams?.paddingLeft).toBe(6);
    expect(resolveBinOverhang(live().bins[0], live())?.left).toBeCloseTo(6, 6);
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
  });

  describe('with a bin that its overhang keeps upright', () => {
    const held = (x: number): Bin => ({
      ...bin('Knife', x, 1),
      height: heightUnits(6),
      slant: { angleDeg: 45, side: 'left', endSupport: true },
      overhang: { enabled: true, left: 21, right: 0, front: 0, back: 0 },
    });
    const edit = (drawer: Partial<Drawer>, params: Partial<StoredBaseplateParams>, x: number) =>
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, ...drawer },
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
          bins: [held(x)],
        },
      }));
    const warned = (card: PreparedCall): string[] | null => {
      const now = currentBaseplateChange(card);
      return now && stashedByChange(card, now);
    };

    it('names it when whole cells leave no margin for its overhang', async () => {
      edit({ measuredMm: { width: mm(168), depth: mm(126) } }, {}, 0.5);
      const card = prepareBaseplateCall(call('wholeCells'));
      expect(warned(card)).toEqual(['Knife']);
      expect(await applyBaseplateCall(card, mutations())).toEqual({ outcome: 'applied' });
      expect(placeOf('Knife')).toMatchObject({ stashed: true });
    });

    it('leaves it out of the whole-cell offer when the equal margins stash it already', async () => {
      edit({}, { paddingBack: mm(8) }, 0);
      const result = await applyBaseplateCall(
        prepareBaseplateCall(call('equalMargins')),
        mutations()
      );
      expect(placeOf('Knife')).toMatchObject({ stashed: true });
      expect(result).toMatchObject({ wholeCells: { width: 4, stashed: 0 } });
    });

    it('names it when only the old margin kept it upright', async () => {
      const drawer = { width: gridUnits(4), measuredMm: { width: mm(168), depth: mm(126) } };
      edit(drawer, { paddingLeft: mm(20) }, 0);
      useLayoutStore.setState(({ layout }) => ({
        layout: { ...layout, bins: [{ ...held(0), overhang: undefined, extendToMargin: true }] },
      }));
      const card = prepareBaseplateCall(call('equalMargins'));
      expect(warned(card)).toEqual(['Knife']);
      expect(await applyBaseplateCall(card, mutations())).toEqual({ outcome: 'applied' });
      expect(live().baseplateParams?.paddingLeft).toBe(0);
      expect(placeOf('Knife')).toMatchObject({ stashed: true });
    });

    it('names it when equal margins alone stash it, and not for a change that centers nothing', async () => {
      edit({ width: gridUnits(4) }, { paddingBack: mm(8) }, 0);
      const set = [{ path: 'magnetHoles', value: true }];
      const other = {
        id: 'toolu_o',
        name: 'propose_baseplate_changes',
        input: { summary: 'Magnets', set },
      };
      expect(warned(prepareBaseplateCall(other))).toEqual([]);
      const card = prepareBaseplateCall(call('equalMargins'));
      expect(warned(card)).toEqual(['Knife']);
      await applyBaseplateCall(card, mutations());
      expect(placeOf('Knife')).toMatchObject({ stashed: true });
    });
  });

  it('checks each side of the change at its own size', async () => {
    const check = vi.fn<BaseplateCheck>(() => ({ findings: [] }));
    const card = prepareBaseplateCall(call('wholeCells'), check);
    expect((card.data as BaseplateCallData).findings).toEqual([]);
    expect(check.mock.calls[0][0].params).toMatchObject({
      syncWithLayout: false,
      baseplateWidth: 4,
      baseplateDepth: 3,
    });
    check.mockClear();
    await applyBaseplateCall(card, mutations(), check);
    // The drawer has its new size by now, so the plate from before brings its own.
    expect(check.mock.calls[0][1].params).toMatchObject({
      syncWithLayout: false,
      baseplateWidth: 4.5,
      baseplateDepth: 3,
      fractionalEdgeX: 'start',
      paddingLeft: 12,
    });
  });

  it.each([
    [
      'its own size',
      { baseplateWidth: gridUnits(3.5), baseplateDepth: gridUnits(2), fractionalEdgeX: 'end' },
      { baseplateWidth: 3.5, baseplateDepth: 2, fractionalEdgeX: 'end' },
    ],
    [
      'the size of the old drawer',
      {},
      { baseplateWidth: 4.5, baseplateDepth: 3, fractionalEdgeX: 'end' },
    ],
  ] as const)('checks a plate that starts to sync against %s', async (_name, own, before) => {
    useLayoutStore.setState(({ layout }) => ({
      layout: {
        ...layout,
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false, ...own },
      },
    }));
    const check = vi.fn<BaseplateCheck>(() => ({ findings: [] }));
    const whole = call('wholeCells');
    const set = [{ path: 'syncWithLayout', value: true }];
    const card = prepareBaseplateCall({ ...whole, input: { ...whole.input, set } });
    await applyBaseplateCall(card, mutations(), check);
    expect(live().drawer.width).toBe(4);
    expect(check.mock.calls[0][1].params).toMatchObject({ syncWithLayout: false, ...before });
  });

  it('names a bin that loses its place in a shaped drawer when the plate stops to sync', async () => {
    const corner = [
      { x: mm(0), y: mm(0) },
      { x: mm(168), y: mm(0) },
      { x: mm(168), y: mm(158) },
      { x: mm(158), y: mm(158) },
      { x: mm(158), y: mm(168) },
      { x: mm(0), y: mm(168) },
    ];
    useLayoutStore.setState(({ layout }) => ({
      layout: {
        ...layout,
        drawer: {
          width: gridUnits(4),
          depth: gridUnits(4),
          height: heightUnits(6),
          outline: { vertices: corner },
          gridShiftX: mm(-15),
        },
        baseplateParams: DEFAULT_BASEPLATE_PARAMS,
        bins: [{ ...bin('Corner', 3, 1), y: gridUnits(3) }, bin('Tape', 1, 2)],
      },
    }));
    const even = call('equalMargins');
    const set = [
      { path: 'syncWithLayout', value: false },
      { path: 'paddingLeft', value: 4 },
    ];
    const card = prepareBaseplateCall({ ...even, input: { ...even.input, set } });
    const now = currentBaseplateChange(card);
    expect(now && stashedByChange(card, now)).toEqual(['Corner']);
    await applyBaseplateCall(card, mutations());
    expect(placeOf('Corner')).toMatchObject({ stashed: true });
    expect(placeOf('Tape')).toMatchObject({ stashed: false });
  });

  it('centers again on the settings as they are at Apply', async () => {
    const card = prepareBaseplateCall(call('equalMargins'));
    useLayoutStore.setState(({ layout }) => ({
      layout: {
        ...layout,
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(20) },
      },
    }));
    expect(await applyBaseplateCall(card, mutations())).toMatchObject({ outcome: 'applied' });
    expect(live().baseplateParams).toMatchObject({ paddingLeft: 10, paddingRight: 10 });
  });

  it('undoes the margins when the drawer does not take the size', async () => {
    const card = prepareBaseplateCall(call('wholeCells'));
    const before = live();
    const result = await applyBaseplateCall(card, {
      ...mutations(),
      updateDrawer: () => undefined,
    });
    expect(result).toMatchObject({ outcome: 'refused' });
    expect(live().baseplateParams).toEqual(before.baseplateParams);
    expect(live().drawer).toEqual(before.drawer);
  });

  it('refuses at once a grid that is centered already', async () => {
    await applyBaseplateCall(prepareBaseplateCall(call('equalMargins')), mutations());
    expect(prepareBaseplateCall(call('equalMargins')).settled).toMatchObject({
      outcome: 'refused',
      path: 'center',
    });
  });
});
