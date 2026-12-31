import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { plateSplitOf, proposeBaseplateChangesData } from '@/agent/contract';
import type { ChangeFinding } from '@/agent/contract';
import { commandBus, connectSelectionPruning, eventBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { computeDisplacedBins, hasSupportOutside } from '@/core/cqrs/v2/domain/drawer/displacement';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { binId, gridUnits, heightUnits, layerId, layoutId, mm } from '@/core/types';
import type { DrawerOutline, Layout, StoredBaseplateParams } from '@/core/types';
import { registerPlateSplit } from '@/features/ask-ai/adapter';
import { lowProfileConnectorsFit, splitLayoutBaseplate } from '@/features/baseplate/domain';
import type { Mutations } from '@/shared/contexts';
import { placedSlant, slantConflicts } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  applyBaseplateCall,
  currentBaseplateChange,
  prepareBaseplateCall,
  registerLowProfileRule,
  stashedByChange,
} from './baseplateCalls';
import type { BaseplateCallData, BaseplateCheck } from './baseplateCalls';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: captured }));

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

  it('says the checks failed when they throw, at the card and at Apply, and reports each', async () => {
    const error = new Error('broken');
    const broken: BaseplateCheck = () => {
      throw error;
    };
    const report = { source: 'ask_ai_apply_change', tool: 'baseplate' };
    captured.mockReset();
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]), broken);
    expect(prepared.data).toMatchObject({ checksFailed: true });
    expect((prepared.data as BaseplateCallData).findings).toBeUndefined();
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, report);
    captured.mockClear();
    const result = await applyBaseplateCall(prepared, createCqrsMutations(commandBus), broken);
    expect(result).toEqual({ outcome: 'applied', checksFailed: true });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(true);
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, report);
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

  describe('the facts of the applied plate', () => {
    const splitOf = (layout: Layout) => plateSplitOf(splitLayoutBaseplate(layout));
    const open = (params: Partial<StoredBaseplateParams> = {}, over: Partial<Layout> = {}) =>
      useLayoutStore.setState({
        layout: createTestLayout({
          drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(12) },
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
          ...over,
        }),
      });
    const apply = (
      set: { path: string; value: unknown }[],
      options?: Parameters<typeof applyBaseplateCall>[3]
    ) =>
      applyBaseplateCall(
        prepareBaseplateCall(call(set)),
        createCqrsMutations(commandBus),
        undefined,
        options
      );
    const magnets = [{ path: 'magnetHoles', value: true }];
    const wholeCells = [{ path: 'wholeCellsOnly', value: true }];

    beforeEach(() => {
      captured.mockReset();
      registerPlateSplit(() => Promise.resolve(splitOf));
      open();
    });

    afterEach(() => registerPlateSplit(null));

    it('gives the size and the pieces of a plate that padding makes too wide for the bed', async () => {
      const result = await apply([
        { path: 'paddingLeft', value: 5 },
        { path: 'paddingRight', value: 5 },
      ]);
      expect(result).toEqual({
        outcome: 'applied',
        plate: {
          before: { widthMm: 252, depthMm: 168, pieces: 1, rails: 0 },
          after: { widthMm: 262, depthMm: 168, pieces: 2, rails: 0 },
        },
      });
      expect(proposeBaseplateChangesData.parse(result)).toEqual(result);
    });

    it('keeps the changes and leaves the facts out when their calculation throws', async () => {
      const error = new Error('broken');
      const broken = () => {
        throw error;
      };
      registerPlateSplit(() => Promise.resolve(broken));
      expect(await apply(magnets)).toEqual({ outcome: 'applied' });
      expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(true);
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, {
        source: 'ask_ai_apply_change',
        tool: 'baseplate',
      });
      registerPlateSplit(() => Promise.reject(error));
      expect(await apply(wholeCells)).toEqual({ outcome: 'applied' });
      expect(useLayoutStore.getState().layout.baseplateParams?.wholeCellsOnly).toBe(true);
    });

    it('counts the plates of each set that a stacked export prints', async () => {
      const stackPrint = { enabled: true, gapMm: 0.2, copies: 3 };
      registerPlateSplit(() =>
        Promise.resolve((layout) => {
          const stack = layout.baseplateParams?.stackPrint && { sets: 3, towers: [{ copies: 3 }] };
          return plateSplitOf(splitLayoutBaseplate(layout), stack);
        })
      );
      expect(await apply([{ path: 'stackPrint', value: stackPrint }])).toMatchObject({
        plate: { before: { pieces: 1 }, after: { pieces: 3 } },
      });
    });

    it('counts the detached margin rails of each stacked set', async () => {
      const drawer = { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(12) };
      const padding = {
        paddingLeft: mm(10),
        paddingRight: mm(10),
        paddingFront: mm(10),
        paddingBack: mm(10),
      };
      open({ ...padding, detachMargins: true }, { drawer });
      registerPlateSplit(() =>
        Promise.resolve((layout) => {
          const stack = layout.baseplateParams?.stackPrint && { sets: 3, towers: [{ copies: 3 }] };
          return plateSplitOf(splitLayoutBaseplate(layout), stack);
        })
      );
      const stackPrint = { enabled: true, gapMm: 0.2, copies: 3 };
      expect(await apply([{ path: 'stackPrint', value: stackPrint }])).toMatchObject({
        plate: { before: { pieces: 1, rails: 4 }, after: { pieces: 3, rails: 12 } },
      });
    });

    it('tells of the write before it waits for the split', async () => {
      const order: string[] = [];
      registerPlateSplit(() => {
        order.push('split');
        return Promise.resolve(splitOf);
      });
      await apply(magnets, { onApplied: () => order.push('applied') });
      expect(order).toEqual(['applied', 'split']);
    });

    it('names corner magnets only when the change turned them on and the plate prints them', async () => {
      expect(await apply(magnets)).toHaveProperty('plate.cornerMagnets', true);
      expect(await apply([{ path: 'magnetDepth', value: 3 }])).not.toHaveProperty(
        'plate.cornerMagnets'
      );
      open({ stackPrint: { enabled: true, gapMm: mm(0.2) } });
      expect(await apply(magnets)).not.toHaveProperty('plate.cornerMagnets');
      open({}, { gridUnitMm: mm(20) });
      expect(await apply(magnets)).not.toHaveProperty('plate.cornerMagnets');
    });

    it('says that whole cells only is idle on a plate that the app calls plain', async () => {
      expect(await apply(wholeCells, { plateShaped: () => false })).toHaveProperty(
        'plate.wholeCellsIdle',
        true
      );
      open();
      expect(await apply(wholeCells, { plateShaped: () => true })).not.toHaveProperty(
        'plate.wholeCellsIdle'
      );
      open();
      expect(await apply(magnets, { plateShaped: () => false })).not.toHaveProperty(
        'plate.wholeCellsIdle'
      );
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
        setBaseplateParams: (...args) => {
          writes.push('params');
          mutations.setBaseplateParams(...args);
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
    const slantedAt = (x: number) =>
      createTestBin({
        id: binId('slanted'),
        x: gridUnits(x),
        y: gridUnits(0),
        slant: { angleDeg: 45, side: 'right', endSupport: true },
      });
    const staged = () =>
      layout()
        .bins.filter((b) => b.layerId === STAGING_ID)
        .map((b) => b.id);

    it('writes the params with the shift, as one undo step that Undo reverts', async () => {
      const prepared = prepareBaseplateCall(call(SHIFTED));
      expect((prepared.data as BaseplateCallData).changes).toEqual([
        { path: 'paddingFront', from: 0, to: 10.5 },
        { path: 'gridShiftX', from: 0, to: -44 },
      ]);
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      expect(writes).toEqual(['params']);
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
      const slanted = slantedAt(1);
      useLayoutStore.setState({ layout: { ...layout(), bins: [slanted] } });
      expect(hasSupportOutside(slanted, layout())).toBe(false);
      const shifted = prepareBaseplateCall(
        call([
          { path: 'paddingFront', value: 10.5 },
          { path: 'gridShiftX', value: 2 },
        ])
      );
      expect(await applyBaseplateCall(shifted, recorded())).toEqual({ outcome: 'applied' });
      const { drawer, baseplateParams, gridUnitMm } = layout();
      expect(computeDisplacedBins([slanted], drawer, baseplateParams, gridUnitMm)).toEqual([]);
      expect(staged()).toEqual(['slanted']);
    });

    it('stashes and names a slanted bin that the padding alone leaves without its support cells', async () => {
      const slanted = { ...slantedAt(1), label: 'Slanted' };
      useLayoutStore.setState({ layout: { ...layout(), bins: [slanted] } });
      expect(hasSupportOutside(slanted, layout())).toBe(false);
      const prepared = prepareBaseplateCall(call([{ path: 'paddingFront', value: 4 }]));
      const now = currentBaseplateChange(prepared);
      if (now?.kind !== 'preview') throw new Error('the change must prepare');
      expect(stashedByChange(prepared, now)).toEqual(['Slanted']);
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      const { drawer, baseplateParams, gridUnitMm } = layout();
      expect(computeDisplacedBins([slanted], drawer, baseplateParams, gridUnitMm)).toEqual([]);
      expect(staged()).toEqual(['slanted']);
    });

    it('names on the card the bins that Apply stashes for a shift or for padding', async () => {
      const padded = { path: 'paddingFront', value: 10.5 };
      for (const changes of [[padded], [padded, { path: 'gridShiftX', value: 2 }]]) {
        const before = layout();
        const prepared = prepareBaseplateCall(call(changes));
        const now = currentBaseplateChange(prepared);
        if (now?.kind !== 'preview') throw new Error('the change must prepare');
        const names = stashedByChange(prepared, now);
        expect(layout()).toBe(before);
        expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
        expect(staged().length).toBeGreaterThan(0);
        const sizes = before.bins.filter(({ id }) => staged().includes(id));
        expect(names).toEqual(sizes.map(({ width, depth }) => `${width} × ${depth}`));
        useLayoutStore.setState({ layout: before });
      }
    });

    it.each([
      ['with a shift', [...SHIFTED, { path: 'lowProfileBase', value: true }]],
      ['alone', [{ path: 'lowProfileBase', value: true }]],
    ])(
      'stashes and names a leaning bin whose support the low base %s makes too long',
      async (_name, changes) => {
        const leaning = createTestBin({
          ...slantedAt(2),
          label: 'Leaning',
          height: heightUnits(7),
          slant: { angleDeg: 43, side: 'left', endSupport: true },
        });
        const before = { ...layout(), bins: [bin(0, 0), leaning] };
        expect(placedSlant(leaning, before)?.support).toMatchObject({ x: 1, width: 1 });
        expect(placedSlant(leaning, { ...before, lowProfileBase: true })?.support).toMatchObject({
          x: 0,
          width: 2,
        });
        useLayoutStore.setState({ layout: before });
        const prepared = prepareBaseplateCall(call(changes));
        const now = currentBaseplateChange(prepared);
        if (now?.kind !== 'preview') throw new Error('the change must prepare');
        expect(stashedByChange(prepared, now)).toEqual(['Leaning']);
        expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
        expect(staged()).toEqual(['slanted']);
        expect(useHistoryStore.getState().past).toHaveLength(1);
        useHistoryStore.getState().undo();
        expect(staged()).toEqual([]);
      }
    );

    it('keeps a leaning bin whose support stood on another bin before the change', async () => {
      const leaning = slantedAt(1);
      useLayoutStore.setState({ layout: { ...layout(), bins: [leaning, bin(2, 0)] } });
      expect(slantConflicts(leaning, placedSlant(leaning, layout()), layout())).toHaveLength(1);
      const prepared = prepareBaseplateCall(call([{ path: 'lowProfileBase', value: true }]));
      expect(await applyBaseplateCall(prepared, recorded())).toEqual({ outcome: 'applied' });
      expect(staged()).toEqual([]);
    });

    it('names no bin that the padding alone would stash and the shift keeps', () => {
      const prepared = prepareBaseplateCall(call(SHIFTED));
      const now = currentBaseplateChange(prepared);
      if (now?.kind !== 'preview') throw new Error('the change must prepare');
      useLayoutStore.setState({
        layout: { ...layout(), bins: [{ ...bin(2, 0), label: 'Kept' }] },
      });
      expect(stashedByChange(prepared, now)).toEqual([]);
    });

    it('keeps a slanted bin that had no support cells before the change', async () => {
      const slanted = slantedAt(2);
      useLayoutStore.setState({ layout: { ...layout(), bins: [slanted] } });
      expect(hasSupportOutside(slanted, layout())).toBe(true);
      await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), recorded());
      expect(layout().drawer.gridShiftX).toBe(-44);
      expect(layout().bins).toEqual([slanted]);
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

    it('keeps the selection of a bin that only the new padding alone would stash', async () => {
      const disconnect = connectSelectionPruning(eventBus);
      onTestFinished(disconnect);
      useSelectionStore.setState({ selectedBinIds: [binId('b20')], focusedBinId: binId('b20') });
      await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), recorded());
      expect(staged()).not.toContain('b20');
      expect(useSelectionStore.getState()).toMatchObject({
        selectedBinIds: ['b20'],
        focusedBinId: 'b20',
      });
    });

    it('keeps a stack that was already too tall for the drawer', async () => {
      const layers = ['low', 'high'].map((id) => ({
        id: layerId(id),
        name: id,
        height: heightUnits(8),
      }));
      const bins = layers.map((layer) => ({
        ...bin(2, 0),
        id: binId(`on-${layer.id}`),
        layerId: layer.id,
        height: layer.height,
      }));
      useLayoutStore.setState({ layout: { ...layout(), layers, bins } });
      const result = await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), recorded());
      expect(result).toEqual({ outcome: 'applied' });
      expect(layout().bins).toEqual(bins);
    });

    describe('when the drawer does not take the shift', () => {
      const dropped = (): Mutations => {
        const mutations = recorded();
        return {
          ...mutations,
          setBaseplateParams: (params) => mutations.setBaseplateParams(params),
          updateDrawer: () => undefined,
        };
      };

      it('takes the params back too', async () => {
        const result = await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), dropped());
        expect(result).toMatchObject({ outcome: 'refused', path: null });
        expect(layout().baseplateParams?.paddingFront).toBe(0);
        expect(staged()).toEqual([]);
        expect(useHistoryStore.getState().past).toHaveLength(0);
      });

      it('offers no Redo of the refused change, and keeps the Redo from before it', async () => {
        const { setName } = createCqrsMutations(commandBus);
        setName('Workshop');
        useHistoryStore.getState().undo();
        const { past, future } = useHistoryStore.getState();
        expect(future).toHaveLength(1);
        await applyBaseplateCall(prepareBaseplateCall(call(SHIFTED)), dropped());
        expect(useHistoryStore.getState()).toMatchObject({ past, future, canRedo: true });
        useHistoryStore.getState().redo();
        expect(layout().name).toBe('Workshop');
        expect(layout().baseplateParams?.paddingFront).toBe(0);
      });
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
        setBaseplateParams: (...args) => {
          writes.push('params');
          mutations.setBaseplateParams(...args);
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

    it('writes the low-profile base and then the params, as one undo step that Undo reverts', async () => {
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
      expect(writes).toEqual(['lowProfileBase', 'params']);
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
