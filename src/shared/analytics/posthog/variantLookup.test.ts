// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog/init', () => ({
  getPosthogInstance: vi.fn(),
  whenPosthogReady: vi.fn(() => Promise.resolve(null)),
}));

import { getPosthogInstance, whenPosthogReady } from '@/shared/analytics/posthog/init';
import { createVariantLookup } from '@/shared/analytics/posthog/variantLookup';

type Instance = ReturnType<typeof getPosthogInstance>;

function posthogAnswering(value: unknown): ReturnType<typeof vi.fn> {
  const getFeatureFlag = vi.fn().mockReturnValue(value);
  vi.mocked(getPosthogInstance).mockReturnValue({
    onFeatureFlags: (cb: () => void) => cb(),
    getFeatureFlag,
  } as unknown as Instance);
  return getFeatureFlag;
}

describe('createVariantLookup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(whenPosthogReady).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('resolves the treatment when the flag names it', async () => {
    const getFeatureFlag = posthogAnswering('ask');
    const lookup = createVariantLookup('some-flag', 'ask');
    await expect(lookup.get()).resolves.toBe('ask');
    expect(getFeatureFlag).toHaveBeenCalledWith('some-flag');
  });

  it.each([['control'], [undefined], [true], ['other']])(
    'resolves control for %s',
    async (value) => {
      posthogAnswering(value);
      await expect(createVariantLookup('some-flag', 'ask').get()).resolves.toBe('control');
    }
  );

  it('resolves control without a PostHog instance', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    await expect(createVariantLookup('some-flag', 'ask').get()).resolves.toBe('control');
  });

  it('resolves control when whenPosthogReady rejects', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    vi.mocked(whenPosthogReady).mockRejectedValue(new Error('blocked'));
    await expect(createVariantLookup('some-flag', 'ask').get()).resolves.toBe('control');
  });

  it('resolves control when getFeatureFlag throws', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: (cb: () => void) => cb(),
      getFeatureFlag: () => {
        throw new Error('boom');
      },
    } as unknown as Instance);
    await expect(createVariantLookup('some-flag', 'ask').get()).resolves.toBe('control');
  });

  it('resolves control when no answer comes within 2000 ms', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: vi.fn(),
      getFeatureFlag: vi.fn(),
    } as unknown as Instance);

    const promise = createVariantLookup('some-flag', 'ask').get();
    await vi.advanceTimersByTimeAsync(1999);
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe('control');
  });

  it('memoizes the lookup until reset', async () => {
    const onFeatureFlags = vi.fn((cb: () => void) => cb());
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags,
      getFeatureFlag: () => 'ask',
    } as unknown as Instance);

    const lookup = createVariantLookup('some-flag', 'ask');
    expect(lookup.get()).toBe(lookup.get());
    await lookup.get();
    expect(onFeatureFlags).toHaveBeenCalledTimes(1);

    lookup.reset();
    await lookup.get();
    expect(onFeatureFlags).toHaveBeenCalledTimes(2);
  });

  it('keeps a separate cache per lookup', async () => {
    posthogAnswering('ask');
    const a = createVariantLookup('flag-a', 'ask');
    const b = createVariantLookup('flag-b', 'ask');
    expect(a.get()).not.toBe(b.get());
  });
});
