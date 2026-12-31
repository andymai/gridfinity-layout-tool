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
  it('changes one value and keeps the other', () => {
    const { result } = renderHook(() => useFloorTextureSection());
    act(() => result.current.handlers.write({ scale: 1 }));
    act(() => result.current.handlers.write({ pattern: 'ribs' }));
    expect(stored()).toEqual({ pattern: 'ribs', scale: 1 });
  });

  it('writes nothing while the texture is off', () => {
    useDesignerStore.setState({ params: DEFAULT_BIN_PARAMS });
    const { result } = renderHook(() => useFloorTextureSection());
    act(() => result.current.handlers.write({ scale: 1 }));
    expect(stored()).toBeUndefined();
  });

  it('shows a texture that grows with its size', () => {
    const { result } = renderHook(() => useFloorTextureSection());
    const middle = result.current.state.heightMm;
    act(() => result.current.handlers.write({ scale: 1 }));
    expect(result.current.state.heightMm).toBeGreaterThan(middle);
  });
});
