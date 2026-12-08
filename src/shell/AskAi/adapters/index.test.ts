import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { SHARED_PREVIEW_ID, STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { binId, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiAdapter } from './index';

beforeEach(() => resetAllStores());

describe('the layout situation', () => {
  it('names an empty layout, bins in the stash, and a layout that has no checks', () => {
    const { situation } = renderHook(() => useAskAiAdapter('layout')).result.current;
    const heard = vi.fn();
    const stop = situation?.subscribe(heard);
    const show = (bins: ReturnType<typeof createTestBin>[], id = layoutId('desk')): void =>
      useLayoutStore.setState({ activeLayoutId: id, layout: createTestLayout({ bins }) });
    show([]);
    expect(heard).toHaveBeenCalled();
    expect(situation?.get()).toBe('empty');
    show([createTestBin()]);
    expect(situation?.get()).toBe('default');
    show([createTestBin(), createTestBin({ id: binId('b'), layerId: STAGING_ID })]);
    expect(situation?.get()).toBe('stash');
    show([createTestBin()], SHARED_PREVIEW_ID);
    expect(situation?.get()).toBe('other');
    stop?.();
    heard.mockClear();
    show([]);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('useAskAiAdapter', () => {
  it('gives the layout and baseplate adapters at once, and loads the designer one', async () => {
    const { result, rerender } = renderHook(({ mode }) => useAskAiAdapter(mode), {
      initialProps: { mode: 'layout' as 'layout' | 'designer' | 'baseplate' },
    });
    expect(result.current?.place()).toBe('app/layout');
    useSelectionStore.setState({ selectedBinIds: [binId('a')] });
    expect(result.current?.place()).toBe('app/layout/bin');
    rerender({ mode: 'baseplate' });
    expect(result.current?.place()).toBe('app/baseplate');
    expect(result.current?.openDesign()).toBeNull();
    rerender({ mode: 'designer' });
    // The designer's store loads with its adapter, which takes a while in a full run.
    await result.current.ready?.();
    await waitFor(() => expect(result.current.place()).toMatch(/^app\/designer\//), {
      timeout: 15_000,
    });
  });
});
