import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useLayoutStore } from '@/core/store';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { bridgeManager } from '@/shared/generation/bridge';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { baseplateAdapter } from './baseplateAdapter';

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
});

describe('the baseplate export', () => {
  it('prepares open_export of the baseplate, and opens the window with its choices at its button', async () => {
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(5), gridUnits(5)], rows: [gridUnits(4), gridUnits(4)] },
        },
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      }),
    });
    useBaseplatePageStore.setState({ exportDialogOpen: false, splitExport: true });
    await expect(
      baseplateAdapter.prepareChange?.({ id: 'x', name: 'propose_baseplate_changes', input: {} })
    ).resolves.toBeNull();
    const card = await baseplateAdapter.prepareChange?.({
      id: 'toolu_e',
      name: 'open_export',
      input: { kind: 'baseplate', format: 'step', split: false },
    });
    if (card === undefined || card === null) throw new Error('not prepared');
    expect(card.data).toMatchObject({
      tool: 'export',
      layoutId: 'desk',
      export: { kind: 'baseplate', format: 'step', split: false },
    });
    await expect(
      baseplateAdapter.applyChange?.(card, createCqrsMutations(commandBus))
    ).resolves.toMatchObject({
      outcome: 'opened',
      split: false,
    });
    expect(useBaseplatePageStore.getState()).toMatchObject({
      exportDialogOpen: true,
      splitExport: false,
      exportFileNameConfig: { format: 'step' },
    });
  });

  it('opens nothing for an unsaved layout, or for a split with a piece past the print bed', async () => {
    const call = { id: 'toolu_e', name: 'open_export', input: { kind: 'baseplate' } };
    useBaseplatePageStore.setState({ exportDialogOpen: false });
    useLayoutStore.setState({ activeLayoutId: null, layout: createTestLayout() });
    await expect(baseplateAdapter.prepareChange?.(call)).resolves.toMatchObject({
      data: null,
      settled: { outcome: 'refused', reason: expect.stringContaining('Ask the reader to save it') },
    });
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(10)], rows: [gridUnits(8)] },
        },
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      }),
    });
    await expect(baseplateAdapter.prepareChange?.(call)).resolves.toMatchObject({
      data: null,
      settled: { outcome: 'refused', reason: expect.stringContaining('larger than the reader') },
    });
    await expect(baseplateAdapter.prepareChange?.(call)).resolves.toMatchObject({
      settled: { reason: expect.stringMatching(/: A1 \(\d+ mm over\)\. /) },
    });
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
  });

  it('opens nothing while the page shows a preview, at the card or at its button', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    useBaseplatePageStore.setState({ exportDialogOpen: false });
    const call = { id: 'toolu_e', name: 'open_export', input: { kind: 'baseplate' } };
    const card = await baseplateAdapter.prepareChange?.(call);
    if (card === undefined || card === null) throw new Error('not prepared');
    useBaseplatePageStore.setState({ previewLowProfile: true });
    const refused = { outcome: 'refused', reason: expect.stringContaining('preview') };
    await expect(baseplateAdapter.prepareChange?.(call)).resolves.toMatchObject({
      data: null,
      settled: refused,
    });
    await expect(
      baseplateAdapter.applyChange?.(card, createCqrsMutations(commandBus))
    ).resolves.toEqual(refused);
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
  });

  it.each([
    ['ready', 'stopped', 'reload the page'],
    ['error', 'failed to load', 'reload the page'],
    ['unsupported', 'cannot run', 'a reload does not help, and that another browser does'],
  ] as const)(
    'opens nothing with the engine status %s and no engine, at the card or at its button',
    async (wasmStatus, problem, advice) => {
      useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
      const call = { id: 'toolu_e', name: 'open_export', input: { kind: 'baseplate' } };
      const card = await baseplateAdapter.prepareChange?.(call);
      if (card === undefined || card === null) throw new Error('not prepared');
      useBaseplatePageStore.setState({ wasmStatus });
      const refused = {
        outcome: 'refused',
        reason: expect.stringMatching(new RegExp(`${problem}.*${advice}`)),
      };
      await expect(baseplateAdapter.prepareChange?.(call)).resolves.toMatchObject({
        data: null,
        settled: refused,
      });
      await expect(
        baseplateAdapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toEqual(refused);
      expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
    }
  );

  it.each([
    ['layout', 'layout planner is not on screen'],
    ['design', 'not in the bin designer'],
    ['labelPlates', 'not in the bin designer'],
  ])('names the tool of the kind %s while the engine is stopped', async (kind, elsewhere) => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    useBaseplatePageStore.setState({ wasmStatus: 'ready' });
    await expect(
      baseplateAdapter.prepareChange?.({ id: 'x', name: 'open_export', input: { kind } })
    ).resolves.toMatchObject({
      settled: { reason: expect.stringContaining(elsewhere) },
    });
  });

  it.each([
    ['unloaded', false],
    ['loading', false],
    ['ready', true],
  ] as const)(
    'opens the window while the engine status is %s and its readiness is %s',
    async (wasmStatus, ready) => {
      vi.spyOn(bridgeManager, 'engineReady', 'get').mockReturnValue(ready);
      useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
      useBaseplatePageStore.setState({ wasmStatus });
      const card = await baseplateAdapter.prepareChange?.({
        id: 'toolu_e',
        name: 'open_export',
        input: { kind: 'baseplate' },
      });
      if (card === undefined || card === null) throw new Error('not prepared');
      expect(card.settled).toBeUndefined();
      await expect(
        baseplateAdapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toMatchObject({ outcome: 'opened' });
      expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(true);
    }
  );

  it('opens nothing after a Stop', async () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
    useBaseplatePageStore.setState({ exportDialogOpen: false });
    const card = await baseplateAdapter.prepareChange?.({
      id: 'toolu_e',
      name: 'open_export',
      input: { kind: 'baseplate' },
    });
    if (card === undefined || card === null) throw new Error('not prepared');
    const stop = new AbortController();
    stop.abort();
    await expect(
      baseplateAdapter.applyChange?.(card, createCqrsMutations(commandBus), stop.signal)
    ).rejects.toThrow();
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
  });
});
