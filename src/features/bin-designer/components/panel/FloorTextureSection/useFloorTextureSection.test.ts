import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useFloorTextureSection } from './useFloorTextureSection';

const stored = () => useDesignerStore.getState().params.floorTexture;

beforeEach(() => {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, floorTexture: { pattern: 'diamond' } },
  });
});

describe('useFloorTextureSection', () => {
  it('keeps the size inside its range, and ignores a size that is no number', () => {
    const { result } = renderHook(() => useFloorTextureSection());
    expect(result.current.state.scalePercent).toBe(50);
    act(() => result.current.handlers.setScalePercent(140));
    expect(stored()?.scale).toBe(1);
    act(() => result.current.handlers.setScalePercent(-5));
    expect(stored()?.scale).toBe(0);
    act(() => result.current.handlers.setScalePercent(Number.NaN));
    expect(stored()?.scale).toBe(0);
  });

  it('shows a texture that grows with its size', () => {
    const { result } = renderHook(() => useFloorTextureSection());
    const middle = result.current.state.heightMm;
    act(() => result.current.handlers.setScalePercent(100));
    expect(result.current.state.heightMm).toBeGreaterThan(middle);
  });
});
