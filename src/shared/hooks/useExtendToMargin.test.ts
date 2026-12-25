import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useExtendToMargin } from './useExtendToMargin';

const at = (id: string, x: number): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(1),
    width: gridUnits(1),
    depth: gridUnits(1),
  });

const extended = (): string[] =>
  useLayoutStore
    .getState()
    .layout.bins.filter((bin) => bin.extendToMargin === true)
    .map((bin) => bin.id);

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(12) },
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(8),
        paddingRight: mm(8),
        paddingFront: mm(0),
        paddingBack: mm(0),
      },
      bins: [at('left', 0), at('inner', 1), at('right', 3)],
    }),
  });
});

describe('useExtendToMargin', () => {
  it('names the bins that touch a padded edge', () => {
    const { result } = renderHook(() => useExtendToMargin());
    expect(result.current.edgeBins.map((bin) => bin.id)).toEqual(['left', 'right']);
  });

  it('extends several bins as one undo step', () => {
    const { result } = renderHook(() => useExtendToMargin());
    act(() => result.current.setExtended(result.current.edgeBins, true));
    expect(extended()).toEqual(['left', 'right']);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    act(() => useHistoryStore.getState().undo());
    expect(extended()).toEqual([]);
  });

  it('turns the margin off again', () => {
    const { result } = renderHook(() => useExtendToMargin());
    act(() => result.current.setExtended(result.current.edgeBins, true));
    act(() => result.current.setExtended(result.current.edgeBins, false));
    expect(extended()).toEqual([]);
  });
});
