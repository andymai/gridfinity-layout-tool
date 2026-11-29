import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { GhostMarks } from './ghostPocketMarks';
import { useGhostFade, type GhostFade } from './useGhostFade';

const marks = (x: number): GhostMarks => ({
  arriving: [
    [
      [
        { x, y: 0 },
        { x: x + 5, y: 0 },
        { x: x + 5, y: 5 },
      ],
    ],
  ],
  moves: [],
  leaving: [],
  strikes: [],
});

describe('useGhostFade', () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];

  /** Runs animation frames until none is asked for, `step` ms apart. */
  const runFrames = (step = 16) => {
    for (let i = 0; i < 200 && frames.length > 0; i++) {
      now += step;
      const due = frames;
      frames = [];
      act(() => due.forEach((frame) => frame(now)));
    }
  };

  beforeEach(() => {
    now = 0;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frames.push(frame);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fades ghosts in, and out before they leave', () => {
    const first = marks(0);
    const { result, rerender } = renderHook(({ m }) => useGhostFade(m, false, 'bin'), {
      initialProps: { m: null as GhostMarks | null },
    });
    expect(result.current).toEqual({ shown: null, opacity: 0 });

    rerender({ m: first });
    expect(result.current.shown).toBe(first);
    expect(result.current.opacity).toBe(0);
    now += 40;
    const due = frames;
    frames = [];
    act(() => due.forEach((frame) => frame(now)));
    expect(result.current.opacity).toBeGreaterThan(0);
    expect(result.current.opacity).toBeLessThan(1);
    runFrames();
    expect(result.current.opacity).toBe(1);

    rerender({ m: null });
    // Still drawn while it fades out.
    expect(result.current.shown).toBe(first);
    runFrames();
    expect(result.current).toEqual({ shown: null, opacity: 0 });
  });

  it('swaps one proposal for the next without fading', () => {
    const { result, rerender } = renderHook(({ m }) => useGhostFade(m, false, 'bin'), {
      initialProps: { m: marks(0) },
    });
    runFrames();
    const next = marks(10);
    rerender({ m: next });
    expect(result.current).toEqual({ shown: next, opacity: 1 });
    expect(frames).toHaveLength(0);
  });

  it('drops the last proposal at once when the board changes, with no fade over the new board', () => {
    const first = marks(0);
    const { result, rerender } = renderHook<
      GhostFade,
      { m: GhostMarks | null; board: 'bin' | 'lid' }
    >(({ m, board }) => useGhostFade(m, false, board), {
      initialProps: { m: first, board: 'bin' },
    });
    runFrames();
    rerender({ m: null, board: 'lid' });
    expect(result.current).toEqual({ shown: null, opacity: 0 });
  });

  it('shows and clears at once when motion is reduced', () => {
    const first = marks(0);
    const { result, rerender } = renderHook(({ m }) => useGhostFade(m, true, 'bin'), {
      initialProps: { m: null as GhostMarks | null },
    });
    rerender({ m: first });
    expect(result.current).toEqual({ shown: first, opacity: 1 });
    rerender({ m: null });
    expect(result.current).toEqual({ shown: null, opacity: 0 });
  });
});
