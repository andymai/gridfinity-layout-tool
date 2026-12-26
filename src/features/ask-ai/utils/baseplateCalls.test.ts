import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeFinding } from '@/agent/contract';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { computeDisplacedBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { DrawerOutline, StoredBaseplateParams } from '@/core/types';
import { lowProfileConnectorsFit } from '@/features/baseplate/domain';
import type { Mutations } from '@/shared/contexts';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { applyBaseplateCall, prepareBaseplateCall, registerLowProfileRule } from './baseplateCalls';
import type { BaseplateCallData, BaseplateCheck } from './baseplateCalls';

const call = (set: { path: string; value: unknown }[]) => ({
  id: 'toolu_b',
  name: 'propose_baseplate_changes',
  input: { summary: 'Add magnets', set },
});

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({
    layout: createTestLayout({ baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('baseplate calls', () => {
  it('prepares the changes on the open layout, and applies them as one undo step', async () => {
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]));
    expect(prepared).toMatchObject({
      kind: 'change',
      title: 'Add magnets',
      unavailable: false,
      data: {
        tool: 'baseplate',
        layoutId: 'desk',
        changes: [{ path: 'magnetHoles', from: false, to: true }],
        params: { magnetHoles: true },
      },
    });
    expect(prepared.settled).toBeUndefined();
    const steps = useHistoryStore.getState().past.length;
    const result = await applyBaseplateCall(prepared, createCqrsMutations(commandBus));
    expect(result).toEqual({ outcome: 'applied' });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
  });

  it('checks the proposed settings against the live ones, and the applied ones at Apply', async () => {
    const found: ChangeFinding = {
      code: 'pieceOverBed',
      severity: 'problem',
      count: 1,
      added: true,
    };
    const check = vi.fn<BaseplateCheck>(() => ({ findings: [found] }));
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]), check);
    expect((prepared.data as BaseplateCallData).findings).toEqual([found]);
    expect(check).toHaveBeenLastCalledWith(
      {
        params: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true },
        gridShift: { x: 0, y: 0 },
        lowProfileBase: false,
      },
      { params: DEFAULT_BASEPLATE_PARAMS, gridShift: { x: 0, y: 0 }, lowProfileBase: false }
    );
    const applied = vi.fn<BaseplateCheck>(() => ({ findings: [{ ...found, added: false }] }));
    const result = await applyBaseplateCall(prepared, createCqrsMutations(commandBus), applied);
    expect(result).toEqual({ outcome: 'applied', findings: [{ ...found, added: false }] });
    expect(applied).toHaveBeenCalledTimes(1);
    expect(applied).toHaveBeenLastCalledWith(
      {
        params: useLayoutStore.getState().layout.baseplateParams,
        gridShift: { x: 0, y: 0 },
        lowProfileBase: false,
      },
      { params: DEFAULT_BASEPLATE_PARAMS, gridShift: { x: 0, y: 0 }, lowProfileBase: false }
    );
    expect(applied.mock.calls[0]?.[0].params).toMatchObject({ magnetHoles: true });
  });

  it('says the checks failed when they throw, at the card and at Apply', async () => {
    const broken: BaseplateCheck = () => {
      throw new Error('broken');
    };
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]), broken);
    expect(prepared.data).toMatchObject({ checksFailed: true });
    expect((prepared.data as BaseplateCallData).findings).toBeUndefined();
    const result = await applyBaseplateCall(prepared, createCqrsMutations(commandBus), broken);
    expect(result).toEqual({ outcome: 'applied', checksFailed: true });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(true);
  });

  it('runs no check on a change that the app refuses', async () => {
    const check = vi.fn<BaseplateCheck>(() => ({ findings: [] }));
    expect(
      prepareBaseplateCall(call([{ path: 'paddingLeft', value: 999 }]), check).data
    ).not.toHaveProperty('findings');
    expect(check).not.toHaveBeenCalled();
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]), check);
    check.mockClear();
    useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
    expect(
      await applyBaseplateCall(prepared, createCqrsMutations(commandBus), check)
    ).toMatchObject({ outcome: 'refused' });
    expect(check).not.toHaveBeenCalled();
  });

  it('sends a refused set back at once, and needs a layout of the reader', () => {
    expect(prepareBaseplateCall(call([{ path: 'paddingLeft', value: 999 }])).settled).toMatchObject(
      { outcome: 'refused', path: 'paddingLeft' }
    );
    useLayoutStore.setState({ activeLayoutId: null });
    expect(prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]))).toMatchObject({
      unavailable: true,
    });
  });

  describe('in a shaped drawer', () => {
    // The tip past the grid on the right lets the grid slide left, further with front padding.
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
    const bin = (x: number, y: number) =>
      createTestBin({ id: binId(`b${x}${y}`), x: gridUnits(x), y: gridUnits(y) });
    const BINS = [bin(0, 0), bin(1, 1), bin(2, 0), bin(2, 2)];
    const SHIFTED = [
      { path: 'paddingFront', value: 10.5 },
      { path: 'gridShiftX', value: -44 },
    ];

    const writes: string[] = [];
    const recorded = (): Mutations => {
      const mutations = createCqrsMutations(commandBus);
      return {
        ...mutations,
        setBaseplateParams: (params) => {
          writes.push('params');
          mutations.setBaseplateParams(params);
        },
        updateDrawer: (updates) => {
          writes.push('drawer');
          mutations.updateDrawer(updates);
        },
      };
    };

    beforeEach(() => {
      writes.length = 0;
      useHistoryStore.getState().clear();
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: {
            width: gridUnits(4),
            depth: gridUnits(3),
            height: heightUnits(12),
            outline: ARROW,
          },
          baseplateParams: DEFAULT_BASEPLATE_PARAMS,
          bins: BINS,
        }),
      });
    });

    const layout = () => useLayoutStore.getState().layout;
    const staged = () =>
      layout()
        .bins.filter((b) => b.layerId === STAGING_ID)
        .map((b) => b.id);

    it('writes the params and then the shift, as one undo step that Undo reverts', async () => {
      const prepared = prepareBaseplateCall(call(SHIFTED));
      expect((prepared.data as BaseplateCallData).changes).toEqual([
        { path: 'paddingFront', from: 0, to: 10.5 },
        { path: 'gridShiftX', from: 0, to: -44 },
      ]);
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      expect(writes).toEqual(['params', 'drawer']);
      expect(layout().baseplateParams?.paddingFront).toBe(10.5);
      expect(layout().drawer.gridShiftX).toBe(-44);
      expect(useHistoryStore.getState().past).toHaveLength(1);
      useHistoryStore.getState().undo();
      expect(layout().baseplateParams?.paddingFront).toBe(0);
      expect(layout().drawer.gridShiftX).toBeUndefined();
    });

    it('checks the proposed grid shift at the card, and the applied one at Apply', async () => {
      const check = vi.fn<BaseplateCheck>(() => ({ findings: [] }));
      const prepared = prepareBaseplateCall(call(SHIFTED), check);
      const proposed = {
        params: { ...DEFAULT_BASEPLATE_PARAMS, paddingFront: 10.5 },
        gridShift: { x: -44, y: 0 },
        lowProfileBase: false,
      };
      const live = {
        params: DEFAULT_BASEPLATE_PARAMS,
        gridShift: { x: 0, y: 0 },
        lowProfileBase: false,
      };
      expect(check).toHaveBeenLastCalledWith(proposed, live);
      check.mockClear();
      await applyBaseplateCall(prepared, recorded(), check);
      expect(check).toHaveBeenCalledTimes(1);
      expect(check).toHaveBeenLastCalledWith(proposed, live);
    });

    it('keeps on the grid each bin that the final frame keeps', async () => {
      const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingFront: mm(10.5) };
      const { drawer, gridUnitMm } = layout();
      // The params write alone, on the old shift, stashes bins that the new shift keeps.
      expect(computeDisplacedBins(BINS, drawer, params, gridUnitMm)).toEqual([
        binId('b20'),
        binId('b22'),
      ]);
      await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), recorded());
      const final = layout();
      const expected = computeDisplacedBins(
        BINS,
        final.drawer,
        final.baseplateParams,
        final.gridUnitMm
      );
      expect(staged()).toEqual(expected);
      expect(layout().bins.filter((b) => !expected.includes(b.id))).toEqual(
        BINS.filter((b) => !expected.includes(b.id))
      );
    });

    it('stashes a slanted bin that the shift leaves without its support cells', async () => {
      const slanted = createTestBin({
        id: binId('slanted'),
        x: gridUnits(2),
        y: gridUnits(0),
        slant: { angleDeg: 45, side: 'right', endSupport: true },
      });
      useLayoutStore.setState({ layout: { ...layout(), bins: [slanted] } });
      const shifted = prepareBaseplateCall(call(SHIFTED));
      expect(await applyBaseplateCall(shifted, recorded())).toEqual({ outcome: 'applied' });
      const { drawer, baseplateParams, gridUnitMm } = layout();
      expect(computeDisplacedBins([slanted], drawer, baseplateParams, gridUnitMm)).toEqual([]);
      expect(staged()).toEqual(['slanted']);
    });

    it('skips a write that changes nothing', async () => {
      await applyBaseplateCall(
        prepareBaseplateCall(call([{ path: 'gridShiftX', value: -4 }])),
        recorded()
      );
      expect(writes).toEqual(['drawer']);
      writes.length = 0;
      await applyBaseplateCall(
        prepareBaseplateCall(
          call([
            { path: 'magnetHoles', value: true },
            { path: 'gridShiftX', value: -4 },
          ])
        ),
        recorded()
      );
      expect(writes).toEqual(['params']);
      writes.length = 0;
      const steps = useHistoryStore.getState().past.length;
      expect(
        await applyBaseplateCall(
          prepareBaseplateCall(call([{ path: 'gridShiftX', value: -4 }])),
          recorded()
        )
      ).toMatchObject({ outcome: 'refused' });
      expect(writes).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(steps);
    });

    it('undoes the params when the drawer does not take the shift', async () => {
      const dropped = { ...recorded(), updateDrawer: () => undefined };
      const result = await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), dropped);
      expect(result).toMatchObject({ outcome: 'refused', path: null });
      expect(layout().baseplateParams?.paddingFront).toBe(0);
      expect(staged()).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });
  });

  it('refuses to apply on another layout than the one the card was for', async () => {
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]));
    expect((prepared.data as BaseplateCallData).layoutId).toBe('desk');
    useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
    expect(await applyBaseplateCall(prepared, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(false);
  });

  describe('Low-profile base', () => {
    const SNAP_CLIPS: StoredBaseplateParams = {
      ...DEFAULT_BASEPLATE_PARAMS,
      magnetHoles: false,
      connectorNubs: true,
      connectorStyle: 'snapClip',
    };

    const writes: string[] = [];
    const recorded = (): Mutations => {
      const mutations = createCqrsMutations(commandBus);
      return {
        ...mutations,
        setBaseplateParams: (params) => {
          writes.push('params');
          mutations.setBaseplateParams(params);
        },
        updateDrawer: (updates) => {
          writes.push('drawer');
          mutations.updateDrawer(updates);
        },
        setLowProfileBase: (enabled) => {
          writes.push('lowProfileBase');
          mutations.setLowProfileBase(enabled);
        },
      };
    };
    const layout = () => useLayoutStore.getState().layout;
    const open = (params: StoredBaseplateParams, lowProfileBase?: true) =>
      useLayoutStore.setState({
        layout: createTestLayout({ baseplateParams: params, lowProfileBase }),
      });

    beforeEach(() => {
      writes.length = 0;
      useHistoryStore.getState().clear();
      registerLowProfileRule((on, params) => lowProfileConnectorsFit(on, params, 0.4));
    });

    afterEach(() => {
      registerLowProfileRule(null);
    });

    it('writes the params and then the low-profile base, as one undo step that Undo reverts', async () => {
      const prepared = prepareBaseplateCall(
        call([
          { path: 'lowProfileBase', value: true },
          { path: 'magnetHoles', value: true },
        ])
      );
      expect((prepared.data as BaseplateCallData).changes).toEqual([
        { path: 'magnetHoles', from: false, to: true },
        { path: 'lowProfileBase', from: false, to: true },
      ]);
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      expect(writes).toEqual(['params', 'lowProfileBase']);
      expect(layout().lowProfileBase).toBe(true);
      expect(layout().baseplateParams?.magnetHoles).toBe(true);
      expect(useHistoryStore.getState().past).toHaveLength(1);
      useHistoryStore.getState().undo();
      expect(layout().lowProfileBase).toBeUndefined();
      expect(layout().baseplateParams?.magnetHoles).toBe(false);
    });

    it('checks the proposed Low-profile base at the card, and the applied one at Apply', async () => {
      const check = vi.fn<BaseplateCheck>(() => ({ findings: [] }));
      const prepared = prepareBaseplateCall(call([{ path: 'lowProfileBase', value: true }]), check);
      expect(check.mock.calls.at(-1)?.map((plate) => plate.lowProfileBase)).toEqual([true, false]);
      check.mockClear();
      await applyBaseplateCall(prepared, recorded(), check);
      expect(check.mock.calls.at(-1)?.map((plate) => plate.lowProfileBase)).toEqual([true, false]);
      check.mockClear();
      prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]), check);
      expect(check.mock.calls.at(-1)?.map((plate) => plate.lowProfileBase)).toEqual([true, true]);
    });

    it('turns it off, and skips a write that changes nothing', async () => {
      open(DEFAULT_BASEPLATE_PARAMS, true);
      const off = call([{ path: 'lowProfileBase', value: false }]);
      expect((prepareBaseplateCall(off).data as BaseplateCallData).changes).toEqual([
        { path: 'lowProfileBase', from: true, to: false },
      ]);
      expect(await applyBaseplateCall(prepareBaseplateCall(off), recorded())).toEqual({
        outcome: 'applied',
      });
      expect(writes).toEqual(['lowProfileBase']);
      expect(layout().lowProfileBase).toBeUndefined();
      writes.length = 0;
      const steps = useHistoryStore.getState().past.length;
      expect(await applyBaseplateCall(prepareBaseplateCall(off), recorded())).toMatchObject({
        outcome: 'refused',
      });
      expect(writes).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(steps);
    });

    it('refuses to turn it on under snap clips that a low plate cannot hold', async () => {
      open(SNAP_CLIPS);
      const prepared = prepareBaseplateCall(call([{ path: 'lowProfileBase', value: true }]));
      expect(prepared.settled).toMatchObject({ outcome: 'refused', path: 'lowProfileBase' });
      const reason = (prepared.settled as { reason: string }).reason;
      expect(reason).toContain('connectorStyle');
      expect(reason).toContain('magnetHoles');
      expect(reason).toContain('solidFloor');
      const card = { ...prepared, settled: undefined };
      expect(await applyBaseplateCall(card, recorded())).toMatchObject({
        outcome: 'refused',
        path: 'lowProfileBase',
      });
      expect(writes).toEqual([]);
      expect(layout().lowProfileBase).toBeUndefined();
    });

    it.each([
      { path: 'connectorStyle', value: 'dovetail' },
      { path: 'magnetHoles', value: true },
      { path: 'solidFloor', value: true },
    ])('takes it with $path in the same change, as the refusal advises', async (fix) => {
      open(SNAP_CLIPS);
      const prepared = prepareBaseplateCall(call([{ path: 'lowProfileBase', value: true }, fix]));
      expect(prepared.settled).toBeUndefined();
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      expect(layout().lowProfileBase).toBe(true);
    });
  });
});
