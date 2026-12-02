import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { SceneShape } from '@/shared/scanTrace';
import { usePointedTool } from './usePointedTool';

const tool = (x: number): SceneShape => {
  const points = [
    { x, y: 0 },
    { x: x + 10, y: 0 },
    { x: x + 10, y: 5 },
  ];
  return { imagePoints: points, outputPoints: points };
};

describe('usePointedTool', () => {
  it('follows the pointed tool to its new place, and lets go once it is gone', () => {
    const [a, b, c] = [tool(0), tool(20), tool(40)];
    const { result, rerender } = renderHook(({ shapes }) => usePointedTool(shapes), {
      initialProps: { shapes: [a, b, c] },
    });
    act(() => result.current.onPoint(1));
    expect(result.current.pointed).toBe(1);

    // Removing the first tool moves the pointed one up a place.
    rerender({ shapes: [b, c] });
    expect(result.current.pointed).toBe(0);

    // A new scale rebuilds each shape but keeps its outline.
    rerender({ shapes: [c, { ...b, outputPoints: [] }] });
    expect(result.current.pointed).toBe(1);

    // A new search traces new outlines, so nothing stays pointed.
    rerender({ shapes: [tool(20), tool(40)] });
    expect(result.current.pointed).toBeNull();
  });

  it('points at nothing when let go', () => {
    const { result } = renderHook(() => usePointedTool([tool(0)]));
    act(() => result.current.onPoint(0));
    act(() => result.current.onPoint(null));
    expect(result.current.pointed).toBeNull();
  });
});
