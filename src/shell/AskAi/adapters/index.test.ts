import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useSelectionStore } from '@/core/store/selection';
import { binId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiAdapter } from './index';

beforeEach(() => resetAllStores());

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
