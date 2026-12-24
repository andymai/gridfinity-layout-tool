import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAlignBins } from './useAlignBins';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { createTestLayout, createTestBin, resetAllStores } from '@/test/testUtils';
import { binId, gridUnits } from '@/core/types';

describe('useAlignBins', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('canAlign is false with fewer than 2 selected bins', () => {
    useSelectionStore.setState({ selectedBinIds: [binId('a')] });
    const { result } = renderHook(() => useAlignBins());
    expect(result.current.canAlign).toBe(false);
  });

  it('canAlign is true with 2+ selected bins', () => {
    useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });
    const { result } = renderHook(() => useAlignBins());
    expect(result.current.canAlign).toBe(true);
  });

  it('aligns bins and shows success toast', () => {
    const bins = [
      createTestBin({
        id: binId('a'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
      }),
      createTestBin({
        id: binId('b'),
        x: gridUnits(5),
        y: gridUnits(3),
        width: gridUnits(2),
        depth: gridUnits(2),
      }),
    ];
    useLayoutStore.setState({
      layout: createTestLayout({ bins }),
    });
    useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

    const { result } = renderHook(() => useAlignBins());

    act(() => {
      result.current.alignBins('left');
    });

    // Verify bin 'b' moved to x=0
    const updatedBins = useLayoutStore.getState().layout.bins;
    const binB = updatedBins.find((b) => b.id === binId('b'));
    expect(binB?.x).toBe(0);

    // Verify toast was shown
    const toasts = useToastStore.getState().toasts;
    expect(toasts.length).toBeGreaterThan(0);
  });

  it.each([
    ['another aligned bin', ['a', 'b']],
    ['a bin outside the selection', ['b', 'c']],
  ])('counts a bin that %s blocks as skipped', (_blocker, selected) => {
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({ id: binId('a'), x: gridUnits(0), y: gridUnits(0) }),
          createTestBin({ id: binId('b'), x: gridUnits(4), y: gridUnits(0) }),
          createTestBin({ id: binId('c'), x: gridUnits(0), y: gridUnits(5) }),
        ],
      }),
    });
    useSelectionStore.setState({ selectedBinIds: selected.map(binId) });
    const { result } = renderHook(() => useAlignBins());

    act(() => {
      result.current.alignBins('left');
    });

    expect(useLayoutStore.getState().layout.bins.map((b) => b.x)).toEqual([0, 4, 0]);
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      type: 'info',
      message: 'Aligned 1/2 bins (1 skipped due to overlap)',
    });
  });

  it('does nothing when all bins are already aligned', () => {
    const bins = [
      createTestBin({
        id: binId('a'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
      }),
      createTestBin({
        id: binId('b'),
        x: gridUnits(0),
        y: gridUnits(3),
        width: gridUnits(3),
        depth: gridUnits(2),
      }),
    ];
    useLayoutStore.setState({
      layout: createTestLayout({ bins }),
    });
    useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

    const { result } = renderHook(() => useAlignBins());

    act(() => {
      result.current.alignBins('left');
    });

    // Bins unchanged
    const updatedBins = useLayoutStore.getState().layout.bins;
    expect(updatedBins[0].x).toBe(0);
    expect(updatedBins[1].x).toBe(0);
  });
});
