import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useSelectionStore } from '@/core/store/selection';
import { binId } from '@/core/types';
import { useAskAiAdapter } from './index';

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
    await waitFor(() => expect(result.current?.place()).toMatch(/^app\/designer\//));
  });
});
