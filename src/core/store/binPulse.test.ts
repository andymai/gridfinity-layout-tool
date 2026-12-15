import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { binId } from '@/core/types';
import { BIN_PULSE_MS, pulseBins, useBinPulseStore } from './binPulse';

const pulsing = (): string[] => [...useBinPulseStore.getState().pulsing];

describe('binPulse', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it('pulses the bins for the length of the animation', () => {
    pulseBins([binId('a'), binId('b')]);
    expect(pulsing()).toEqual(['a', 'b']);

    vi.advanceTimersByTime(BIN_PULSE_MS - 1);
    expect(pulsing()).toEqual(['a', 'b']);
    vi.advanceTimersByTime(1);
    expect(pulsing()).toEqual([]);
  });

  it('adds a second call to the bins that pulse, and waits for its end', () => {
    pulseBins([binId('a')]);
    vi.advanceTimersByTime(BIN_PULSE_MS / 2);
    pulseBins([binId('b')]);
    expect(pulsing()).toEqual(['a', 'b']);

    vi.advanceTimersByTime(BIN_PULSE_MS / 2);
    expect(pulsing()).toEqual(['a', 'b']);
    vi.advanceTimersByTime(BIN_PULSE_MS / 2);
    expect(pulsing()).toEqual([]);
  });

  it('does nothing for no bins', () => {
    const before = useBinPulseStore.getState();
    pulseBins([]);
    expect(useBinPulseStore.getState()).toBe(before);
  });
});
