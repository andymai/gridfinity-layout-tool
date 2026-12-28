// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gridUnits, heightUnits } from '@/core/types';
import { setupFakeTimers } from '@/test/testUtils';
import type { BinSizePrediction } from './types';

vi.mock('./loadModel', () => ({ loadBinRecommenderModel: vi.fn() }));
vi.mock('./recommender', () => ({ recommendBinSize: vi.fn() }));

import { loadBinRecommenderModel } from './loadModel';
import { recommendBinSize } from './recommender';
import { useBinSizeSuggestion } from './useBinSizeSuggestion';

const reco = vi.mocked(recommendBinSize);
const load = vi.mocked(loadBinRecommenderModel);

const MODEL = {
  schemaVersion: 1,
  vocabVersion: 'v1',
  source: 'label_hash_high',
  trainedAt: '',
  sampleCount: 0,
  byLabelHash: {},
  byEmbedBucket: {},
  byDrawer: {},
} as const;

const drawer = { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) };
const current = { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) };
const pred = (over: Partial<BinSizePrediction>): BinSizePrediction => ({
  size: { width: gridUnits(2), depth: gridUnits(2), height: heightUnits(3) },
  p: 0.6,
  n: 40,
  source: 'label',
  ...over,
});

describe('useBinSizeSuggestion', () => {
  let timers: ReturnType<typeof setupFakeTimers>;

  beforeEach(() => {
    timers = setupFakeTimers();
    reco.mockReset();
    load.mockReset();
    load.mockResolvedValue(MODEL);
  });

  afterEach(() => {
    timers.cleanup();
  });

  const wait = (ms: number) =>
    act(async () => {
      timers.advanceTime(ms);
    });

  const renderLabel = (label: string) =>
    renderHook((props: { label: string }) => useBinSizeSuggestion(props.label, drawer, current), {
      initialProps: { label },
    });

  it('returns a label-tier prediction that differs from the current size', async () => {
    reco.mockReturnValue(pred({}));
    const { result } = renderLabel('screws');
    await wait(800);
    expect(result.current?.size).toEqual({ width: 2, depth: 2, height: 3 });
  });

  it('recovers when connectivity returns after a failed model fetch', async () => {
    reco.mockReturnValue(pred({}));
    load.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(MODEL);

    const { result } = renderLabel('screws');
    await wait(800);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).not.toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each(['embed', 'drawer'] as const)('returns null for the %s tier', async (source) => {
    reco.mockReturnValue(pred({ source }));
    const { result } = renderLabel('screws');
    await wait(800);
    expect(reco).toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('returns null until the label did not change for 800 ms', async () => {
    reco.mockReturnValue(pred({}));
    const { result, rerender } = renderLabel('screw');
    await wait(799);
    expect(result.current).toBeNull();

    rerender({ label: 'screws' });
    await wait(799);
    expect(result.current).toBeNull();

    await wait(1);
    expect(result.current).not.toBeNull();
  });

  it('drops the suggestion at the next letter, and waits again for the same label', async () => {
    reco.mockReturnValue(pred({}));
    const { result, rerender } = renderLabel('screws');
    await wait(800);
    expect(result.current).not.toBeNull();

    rerender({ label: 'screwsx' });
    expect(result.current).toBeNull();

    await wait(100);
    rerender({ label: 'screws' });
    expect(result.current).toBeNull();
    await wait(799);
    expect(result.current).toBeNull();
    await wait(1);
    expect(result.current).not.toBeNull();
  });

  it('returns null when the suggestion equals the current size', async () => {
    reco.mockReturnValue(
      pred({ size: { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(3) } })
    );
    const { result } = renderLabel('screws');
    await wait(800);
    expect(reco).toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('returns null for a blank label', async () => {
    reco.mockReturnValue(pred({}));
    const { result } = renderLabel('   ');
    await wait(800);
    expect(result.current).toBeNull();
    expect(reco).not.toHaveBeenCalled();
  });
});
