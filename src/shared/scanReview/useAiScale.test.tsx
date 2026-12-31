import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAiScale } from './useAiScale';
import { SHARPEN_OFF, type SharpenState } from './useServerSharpen';

const mocks = vi.hoisted(() => ({
  scale: null as {
    a: { x: number; y: number };
    b: { x: number; y: number };
    lengthMm: number;
  } | null,
}));
vi.mock('./scanFlow', () => ({ modelScaleFor: () => mocks.scale }));

const CANVAS = {} as HTMLCanvasElement;
const done: SharpenState = { ...SHARPEN_OFF, stage: 'done', model: true };

describe('useAiScale', () => {
  beforeEach(() => {
    mocks.scale = { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 100 };
  });

  it('offers the tape that the AI read as a ruler that says where it came from', () => {
    const { result } = renderHook(() => useAiScale(CANVAS, done, 'px'));
    expect(result.current.offer).toMatchObject({
      a: { x: 10, y: 20 },
      b: { x: 410, y: 20 },
      lengthMm: 100,
      reference: {
        kind: 'ruler',
        ruler: { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 100, fromPhoto: true },
      },
    });
  });

  it('stops offering a reading that the reader refused, and offers a new one', () => {
    const { result, rerender } = renderHook(() => useAiScale(CANVAS, done, 'px'));
    act(() => result.current.refuse());
    expect(result.current.offer).toBeNull();
    rerender();
    expect(result.current.offer).toBeNull();

    mocks.scale = { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 150 };
    rerender();
    expect(result.current.offer?.lengthMm).toBe(150);
  });

  it.each([
    ['the photo has a scale already', CANVAS, done, 'mm' as const],
    ['the AI trace is not done', CANVAS, { ...done, stage: 'starting' as const }, 'px' as const],
    ['the trace is not the AI trace', CANVAS, { ...done, model: false }, 'px' as const],
    ['there is no photo', null, done, 'px' as const],
  ])('offers nothing while %s', (_name, canvas, state, units) => {
    expect(renderHook(() => useAiScale(canvas, state, units)).result.current.offer).toBeNull();
  });

  it('offers nothing when the AI read no tape, or marks too close to measure by', () => {
    mocks.scale = null;
    expect(renderHook(() => useAiScale(CANVAS, done, 'px')).result.current.offer).toBeNull();
    mocks.scale = { a: { x: 10, y: 20 }, b: { x: 11, y: 20 }, lengthMm: 100 };
    expect(renderHook(() => useAiScale(CANVAS, done, 'px')).result.current.offer).toBeNull();
  });
});
