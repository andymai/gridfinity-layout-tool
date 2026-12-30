import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useLayoutStore } from '@/core/store';
import { useViewStore } from '@/core/store/view';
import { designId, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiAdapter } from './index';

beforeEach(() => resetAllStores());

describe('the layout export', () => {
  it('prepares open_export of the layout, no other change, and opens the window at its button', async () => {
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({ bins: [createTestBin({ linkedDesignId: designId('tray') })] }),
    });
    const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
    await expect(
      adapter.prepareChange?.({ id: 'x', name: 'propose_design_changes', input: {} })
    ).resolves.toBeNull();
    const card = await adapter.prepareChange?.({
      id: 'toolu_e',
      name: 'open_export',
      input: { kind: 'layout', format: '3mf' },
    });
    if (card === undefined || card === null) throw new Error('not prepared');
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({
      tool: 'export',
      layoutId: 'desk',
      export: { kind: 'layout', bins: 1, skipped: 0 },
    });
    await expect(
      adapter.applyChange?.(card, createCqrsMutations(commandBus))
    ).resolves.toMatchObject({ outcome: 'opened', format: '3mf' });
    expect(useViewStore.getState()).toMatchObject({
      layoutExportOpen: true,
      layoutExportFormat: '3mf',
    });
  });

  it('offers the window on a phone too', async () => {
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({ bins: [createTestBin({ linkedDesignId: designId('tray') })] }),
    });
    const width = window.innerWidth;
    try {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
      const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
      const card = await adapter.prepareChange?.({
        id: 'toolu_e',
        name: 'open_export',
        input: { kind: 'layout' },
      });
      expect(card?.settled).toBeUndefined();
      expect(card?.data).toMatchObject({ export: { kind: 'layout', bins: 1 } });
      if (!card) throw new Error('no card');
      await expect(
        adapter.applyChange?.(card, createCqrsMutations(commandBus))
      ).resolves.toMatchObject({ outcome: 'opened', button: 'bottom' });
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    }
  });

  it('opens nothing after a Stop', async () => {
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: createTestLayout({ bins: [createTestBin({ linkedDesignId: designId('tray') })] }),
    });
    const adapter = renderHook(() => useAskAiAdapter('layout')).result.current;
    const card = await adapter.prepareChange?.({
      id: 'toolu_e',
      name: 'open_export',
      input: { kind: 'layout' },
    });
    if (card === undefined || card === null) throw new Error('not prepared');
    const stop = new AbortController();
    stop.abort();
    await expect(
      adapter.applyChange?.(card, createCqrsMutations(commandBus), stop.signal)
    ).rejects.toThrow();
    expect(useViewStore.getState().layoutExportOpen).toBe(false);
  });
});
