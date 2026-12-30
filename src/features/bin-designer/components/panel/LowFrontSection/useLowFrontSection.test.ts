import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import {
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MIN_HEIGHT_MM,
} from '@/features/bin-designer/types/lowFront';
import type { LowFrontConfig } from '@/features/bin-designer/types/lowFront';
import { useLowFrontSection } from './useLowFrontSection';

const LOW: LowFrontConfig = { side: 'front', heightMm: 13, angleDeg: 45 };

function setParams(over: Partial<BinParams> = {}): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 3, height: 6, ...over },
  });
}

const stored = (): LowFrontConfig | undefined => useDesignerStore.getState().params.lowFront;

beforeEach(() => setParams());

describe('useLowFrontSection', () => {
  it('shows the values it would start with while it is off', () => {
    const { result } = renderHook(() => useLowFrontSection());
    expect(result.current.state).toEqual({
      enabled: false,
      side: 'front',
      heightMm: 13,
      angleDeg: 45,
      builtAngleDeg: null,
      opensLip: false,
    });
    act(() => result.current.handlers.toggle());
    expect(stored()).toEqual(LOW);
  });

  it('holds the height between the shortest front and the tallest that the bin allows', () => {
    setParams({ lowFront: LOW });
    const { result } = renderHook(() => useLowFrontSection());
    act(() => result.current.handlers.setHeight(0));
    expect(stored()?.heightMm).toBe(LOW_FRONT_MIN_HEIGHT_MM);
    act(() => result.current.handlers.setHeight(9999));
    expect(stored()?.heightMm).toBe(result.current.meta.maxHeightMm);
  });

  it('holds the slope inside its range', () => {
    setParams({ lowFront: LOW });
    const { result } = renderHook(() => useLowFrontSection());
    act(() => result.current.handlers.setAngle(0));
    expect(stored()?.angleDeg).toBe(LOW_FRONT_MIN_ANGLE_DEG);
    act(() => result.current.handlers.setAngle(180));
    expect(stored()?.angleDeg).toBe(LOW_FRONT_MAX_ANGLE_DEG);
  });

  it('ignores a value that is not a number', () => {
    setParams({ lowFront: LOW });
    const { result } = renderHook(() => useLowFrontSection());
    act(() => {
      result.current.handlers.setHeight(NaN);
      result.current.handlers.setAngle(NaN);
    });
    expect(stored()).toEqual(LOW);
  });

  it('writes nothing from the controls while it is off', () => {
    const { result } = renderHook(() => useLowFrontSection());
    act(() => {
      result.current.handlers.setSide('left');
      result.current.handlers.setHeight(20);
      result.current.handlers.setAngle(50);
    });
    expect(stored()).toBeUndefined();
  });

  it('reports the steeper slope that a shallow bin builds', () => {
    setParams({ depth: 1, lowFront: { ...LOW, angleDeg: 30 } });
    const { result } = renderHook(() => useLowFrontSection());
    expect(result.current.state.angleDeg).toBe(30);
    expect(result.current.state.builtAngleDeg).toBeGreaterThan(30);
  });
});
