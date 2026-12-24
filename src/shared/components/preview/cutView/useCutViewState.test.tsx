import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { NO_CUT } from './cutViewState';
import { useCutViewState } from './useCutViewState';

function renderCut() {
  const onUse = vi.fn();
  const onNewFace = vi.fn();
  const { result } = renderHook(() => useCutViewState({ onUse, onNewFace }));
  return { result, onUse, onNewFace };
}

describe('useCutViewState', () => {
  it('reports a new face when the cut comes on, turns or shows its other half', () => {
    const { result, onNewFace } = renderCut();
    act(() => result.current.toggleCut());
    expect(onNewFace).toHaveBeenLastCalledWith(NO_CUT.placement);
    act(() => result.current.placeCut({ axis: 'x', offsetMm: null, flipped: false }));
    act(() => result.current.placeCut({ axis: 'x', offsetMm: 20, flipped: true }));
    expect(onNewFace).toHaveBeenCalledTimes(3);
  });

  it('leaves the camera alone while the cut moves, and when it goes', () => {
    const { result, onNewFace } = renderCut();
    act(() => result.current.toggleCut());
    onNewFace.mockClear();
    act(() => result.current.moveCut(12));
    act(() => result.current.placeCut({ axis: 'y', offsetMm: 30, flipped: false }));
    act(() => result.current.closeCutPanel());
    act(() => result.current.pressCut());
    act(() => result.current.toggleCut());
    expect(result.current.cutView).toMatchObject({ on: false, placement: { offsetMm: 30 } });
    expect(onNewFace).not.toHaveBeenCalled();
  });

  it('counts the key and the button, not the settings', () => {
    const { result, onUse } = renderCut();
    act(() => result.current.toggleCut());
    act(() => result.current.moveCut(12));
    act(() => result.current.turnCutOff());
    act(() => result.current.pressCut());
    expect(onUse).toHaveBeenCalledTimes(2);
  });
});
