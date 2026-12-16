import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useUnitsFold } from './useUnitsFold';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';

describe('useUnitsFold', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS } });
  });

  it('returns grid and height unit values from the layout store', () => {
    const { result } = renderHook(() => useUnitsFold());

    expect(result.current.gridUnitMm).toBe(42);
    expect(result.current.heightUnitMm).toBe(7);
    expect(result.current.nonStandard).toBe(false);
    expect(result.current.summary).toBe('42mm grid · 7mm height');
  });

  it('handleGridUnitChange updates the layout store', () => {
    const { result } = renderHook(() => useUnitsFold());

    act(() => {
      result.current.handleGridUnitChange(40);
    });

    expect(useLayoutStore.getState().layout.gridUnitMm).toBe(40);
    expect(result.current.nonStandard).toBe(true);
  });

  it('reads a non-square Y pitch from the layout, not the design', () => {
    layoutCommands.setGridUnitMmY(22);
    useDesignerStore.setState((s) => ({ params: { ...s.params, gridUnitMmY: 30 } }));
    const { result } = renderHook(() => useUnitsFold());

    expect(result.current.gridUnitMmY).toBe(22);
    expect(result.current.nonStandard).toBe(true);
    expect(result.current.summary).toBe('42×22mm grid · 7mm height');
  });

  it('handleGridUnitChange with a Y pitch stores it on the layout', () => {
    const { result } = renderHook(() => useUnitsFold());

    act(() => {
      result.current.handleGridUnitChange(42, 40);
    });

    expect(useLayoutStore.getState().layout.gridUnitMm).toBe(42);
    expect(useLayoutStore.getState().layout.gridUnitMmY).toBe(40);
    expect(useDesignerStore.getState().history.past).toHaveLength(0);
  });

  it('handleGridUnitChange without Y clears the layout Y pitch (relinked)', () => {
    layoutCommands.setGridUnitMmY(40);
    const { result } = renderHook(() => useUnitsFold());

    act(() => {
      result.current.handleGridUnitChange(42);
    });

    expect(useLayoutStore.getState().layout.gridUnitMmY).toBeUndefined();
  });

  it('handleGridUnitChange clamps the Y pitch', () => {
    const { result } = renderHook(() => useUnitsFold());

    act(() => {
      result.current.handleGridUnitChange(42, 999);
    });

    expect(useLayoutStore.getState().layout.gridUnitMmY).toBe(200);
  });

  it('handleHeightUnitChange updates the layout store, as a step that undo takes back', () => {
    const { result } = renderHook(() => useUnitsFold());

    act(() => {
      result.current.handleHeightUnitChange(10);
    });

    expect(useLayoutStore.getState().layout.heightUnitMm).toBe(10);
    expect(result.current.nonStandard).toBe(true);

    act(() => useHistoryStore.getState().undo());
    expect(result.current.heightUnitMm).toBe(7);
  });

  it('treats a Y pitch equal to the standard X as standard', () => {
    layoutCommands.setGridUnitMmY(42);
    const { result } = renderHook(() => useUnitsFold());

    expect(result.current.nonStandard).toBe(false);
  });
});
