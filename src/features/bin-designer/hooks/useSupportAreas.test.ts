import { act, renderHook } from '@testing-library/react';
import { BoxGeometry } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '../store/designer';
import type { GenerationResult } from '../types';
import { useSupportAreas } from './useSupportAreas';

/** A foot, and a plate that reaches far past it. */
function table(): GenerationResult {
  const foot = new BoxGeometry(10, 60, 10).translate(0, 0, 5).toNonIndexed();
  const plate = new BoxGeometry(80, 60, 5).translate(0, 0, 12.5).toNonIndexed();
  const of = (name: string) => [
    ...foot.getAttribute(name).array,
    ...plate.getAttribute(name).array,
  ];
  const vertices = Float32Array.from(of('position'));
  return {
    vertices,
    normals: Float32Array.from(of('normal')),
    indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i),
    ...{ error: null, timingMs: 0 },
  } as unknown as GenerationResult;
}

describe('useSupportAreas', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('waits for the exact shape, and looks only while it is on', () => {
    const { result, rerender } = renderHook(({ on }) => useSupportAreas(on), {
      initialProps: { on: true },
    });
    const store = useDesignerStore.getState();
    act(() => store.setGenerationStatus('generating'));
    act(() => store.setDraftResult(table()));
    expect(result.current.result).toBe('waiting');
    act(() => store.setGenerationResult(table()));
    expect(result.current.result).toBe('found');
    act(() => store.setGenerationStatus('generating'));
    expect(result.current.result).toBe('waiting');
    act(() => store.setGenerationStatus('complete'));
    rerender({ on: false });
    expect(result.current.result).toBe('waiting');
  });

  it('waits for a pocket whose file is not here yet', () => {
    const { result } = renderHook(() => useSupportAreas(true));
    const store = useDesignerStore.getState();
    act(() => store.setGenerationResult({ ...table(), pendingCutouts: ['cut-1'] }));
    expect(result.current.result).toBe('waiting');
  });

  it('takes no answer from a draft that stays', () => {
    const { result } = renderHook(() => useSupportAreas(true));
    const store = useDesignerStore.getState();
    act(() => store.setDraftResult(table()));
    act(() => store.setGenerationStatus('complete'));
    expect(result.current.result).toBe('tooDetailed');
  });
});
