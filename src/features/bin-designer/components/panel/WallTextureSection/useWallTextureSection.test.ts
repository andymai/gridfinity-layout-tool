import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { useWallTextureSection } from './useWallTextureSection';

const params = (): BinParams => useDesignerStore.getState().params;
const undoSteps = (): number => useDesignerStore.getState().history.past.length;
const setBin = (over: Partial<BinParams>): void =>
  useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, ...over } });

beforeEach(() => {
  useDesignerStore.setState({ currentDesignId: 'a' });
  setBin({ wallThickness: 1.2 });
});

describe('useWallTextureSection', () => {
  it('makes a thin wall thick enough in the same undo step, and says so', () => {
    const { result } = renderHook(() => useWallTextureSection());
    const before = undoSteps();
    act(() => result.current.handlers.toggle());
    expect(params()).toMatchObject({ wallTexture: { pattern: 'diamond' }, wallThickness: 2 });
    expect(undoSteps()).toBe(before + 1);
    expect(result.current.state.raisedFromMm).toBe(1.2);
    act(() => useDesignerStore.getState().undo());
    expect(params().wallTexture).toBeUndefined();
    expect(params().wallThickness).toBe(1.2);
  });

  it('keeps a wall that is thick enough', () => {
    setBin({ wallThickness: 3.2 });
    const { result } = renderHook(() => useWallTextureSection());
    act(() => result.current.handlers.toggle());
    expect(params().wallThickness).toBe(3.2);
    expect(result.current.state.raisedFromMm).toBeNull();
  });

  it('stops to say so after a change of the wall, also when the wall returns to 2 mm', () => {
    const { result } = renderHook(() => useWallTextureSection());
    act(() => result.current.handlers.toggle());
    act(() => useDesignerStore.getState().setParam('wallThickness', 2.4));
    expect(result.current.state.raisedFromMm).toBeNull();
    act(() => useDesignerStore.getState().setParam('wallThickness', 2));
    expect(result.current.state.raisedFromMm).toBeNull();
  });

  it('stops to say so on another design', () => {
    const { result } = renderHook(() => useWallTextureSection());
    act(() => result.current.handlers.toggle());
    expect(result.current.state.raisedFromMm).toBe(1.2);
    act(() => useDesignerStore.setState({ currentDesignId: 'b' }));
    expect(result.current.state.raisedFromMm).toBeNull();
  });

  it('stores the walls only while one of them is off', () => {
    setBin({ wallThickness: 2, wallTexture: { pattern: 'ribs', scale: 0 } });
    const { result } = renderHook(() => useWallTextureSection());
    act(() => result.current.handlers.toggleSide('front'));
    expect(params().wallTexture).toEqual({
      pattern: 'ribs',
      scale: 0,
      sides: { left: true, right: true, front: false, back: true },
    });
    act(() => result.current.handlers.toggleSide('front'));
    expect(params().wallTexture).toEqual({ pattern: 'ribs', scale: 0 });
  });
});
