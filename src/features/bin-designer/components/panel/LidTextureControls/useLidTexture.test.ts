import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, LidConfig } from '@/features/bin-designer/types';
import { useLidTexture } from './useLidTexture';

const params = (): BinParams => useDesignerStore.getState().params;
const undoSteps = (): number => useDesignerStore.getState().history.past.length;

function setLid(over: Partial<LidConfig> = {}, bin: Partial<BinParams> = {}): void {
  const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: false, ...over };
  useDesignerStore.setState({
    currentDesignId: 'a',
    params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, ...bin, lid },
  });
}

beforeEach(() => setLid());

describe('useLidTexture', () => {
  it('makes a thin top thick enough in the same undo step, and says so', () => {
    const { result } = renderHook(() => useLidTexture());
    expect(params().lid.topThicknessMm).toBe(0.8);
    const before = undoSteps();
    act(() => result.current.handlers.toggle());
    expect(params().lid).toMatchObject({ texture: { pattern: 'diamond' }, topThicknessMm: 2 });
    expect(undoSteps()).toBe(before + 1);
    expect(result.current.state).toMatchObject({ raisedFromMm: 0.8, thin: false, hasRoom: true });
    act(() => useDesignerStore.getState().undo());
    expect(params().lid.texture).toBeUndefined();
    expect(params().lid.topThicknessMm).toBe(0.8);
  });

  it('keeps a top that is thick enough', () => {
    setLid({ topThicknessMm: 3 });
    const { result } = renderHook(() => useLidTexture());
    act(() => result.current.handlers.toggle());
    expect(params().lid.topThicknessMm).toBe(3);
    expect(result.current.state.raisedFromMm).toBeNull();
  });

  it('counts the floor of a tray, not its walls', () => {
    setLid({ tray: { enabled: true, depthMm: 4, wallMm: 2 } });
    const { result } = renderHook(() => useLidTexture());
    act(() => result.current.handlers.toggle());
    expect(result.current.state.raisedFromMm).toBe(1.6);
    expect(result.current.state.depthMm).toBeGreaterThan(0.8);
  });

  it('makes room on a lid with a stack grid', () => {
    setLid({ stackableTop: true, separateStackPlate: true });
    const { result } = renderHook(() => useLidTexture());
    expect(result.current.unavailable).toBeDefined();
    act(() => result.current.handlers.keepLipOnly());
    expect(params().lid).toMatchObject({
      stackableTop: true,
      stackLipOnly: true,
      separateStackPlate: false,
    });
    expect(result.current.unavailable).toBeUndefined();
  });
});
