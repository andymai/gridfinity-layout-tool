// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog/init', () => ({
  getPosthogInstance: vi.fn(),
  whenPosthogReady: vi.fn(() => Promise.resolve(null)),
}));

import { getPosthogInstance, whenPosthogReady } from '@/shared/analytics/posthog/init';
import {
  _resetFirstVisitChooserFlagCache,
  getFirstVisitChooserVariant,
} from '@/features/bin-designer/hooks/firstVisitChooserFlag';

function posthogAnswering(value: unknown): void {
  vi.mocked(getPosthogInstance).mockReturnValue({
    onFeatureFlags: (cb: () => void) => cb(),
    getFeatureFlag: () => value,
  } as unknown as ReturnType<typeof getPosthogInstance>);
}

describe('getFirstVisitChooserVariant', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(whenPosthogReady).mockResolvedValue(null);
    _resetFirstVisitChooserFlagCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    _resetFirstVisitChooserFlagCache();
  });

  it('resolves chooser when the flag says chooser', async () => {
    const getFeatureFlag = vi.fn().mockReturnValue('chooser');
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: (cb: () => void) => cb(),
      getFeatureFlag,
    } as unknown as ReturnType<typeof getPosthogInstance>);

    await expect(getFirstVisitChooserVariant()).resolves.toBe('chooser');
    expect(getFeatureFlag).toHaveBeenCalledWith('first-visit-chooser');
  });

  it.each([['control'], [undefined], [true]])('resolves control for %s', async (value) => {
    posthogAnswering(value);
    await expect(getFirstVisitChooserVariant()).resolves.toBe('control');
  });

  it('resolves control without a PostHog instance', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    await expect(getFirstVisitChooserVariant()).resolves.toBe('control');
  });

  it('resolves control when onFeatureFlags throws', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: () => {
        throw new Error('PostHog blocked');
      },
      getFeatureFlag: vi.fn(),
    } as unknown as ReturnType<typeof getPosthogInstance>);
    await expect(getFirstVisitChooserVariant()).resolves.toBe('control');
  });

  it('resolves control when no answer comes within 2000 ms', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: vi.fn(),
      getFeatureFlag: vi.fn(),
    } as unknown as ReturnType<typeof getPosthogInstance>);

    const promise = getFirstVisitChooserVariant();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(promise).resolves.toBe('control');
  });

  it('waits for PostHog to load within the deadline', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    vi.mocked(whenPosthogReady).mockReturnValue(
      new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            onFeatureFlags: (cb: () => void) => cb(),
            getFeatureFlag: () => 'chooser',
          } as unknown as ReturnType<typeof getPosthogInstance>);
        }, 1000);
      })
    );

    const promise = getFirstVisitChooserVariant();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toBe('chooser');
  });

  it('does not read the flag when PostHog loads after the deadline', async () => {
    const getFeatureFlag = vi.fn().mockReturnValue('chooser');
    const onFeatureFlags = vi.fn((cb: () => void) => cb());
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    vi.mocked(whenPosthogReady).mockReturnValue(
      new Promise((resolve) => {
        setTimeout(() => {
          resolve({ onFeatureFlags, getFeatureFlag } as unknown as ReturnType<
            typeof getPosthogInstance
          >);
        }, 3000);
      })
    );

    const promise = getFirstVisitChooserVariant();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(promise).resolves.toBe('control');
    expect(onFeatureFlags).not.toHaveBeenCalled();
    expect(getFeatureFlag).not.toHaveBeenCalled();
  });

  it('ignores a flag reply that arrives after the deadline', async () => {
    let fire: () => void = () => {};
    const unsubscribe = vi.fn();
    const getFeatureFlag = vi.fn().mockReturnValue('chooser');
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: (cb: () => void) => {
        fire = cb;
        return unsubscribe;
      },
      getFeatureFlag,
    } as unknown as ReturnType<typeof getPosthogInstance>);

    const promise = getFirstVisitChooserVariant();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(promise).resolves.toBe('control');
    expect(unsubscribe).toHaveBeenCalled();

    fire();
    expect(getFeatureFlag).not.toHaveBeenCalled();
  });

  it('registers onFeatureFlags once for two calls', async () => {
    const onFeatureFlags = vi.fn((cb: () => void) => cb());
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags,
      getFeatureFlag: () => 'chooser',
    } as unknown as ReturnType<typeof getPosthogInstance>);

    const first = getFirstVisitChooserVariant();
    const second = getFirstVisitChooserVariant();
    await expect(first).resolves.toBe('chooser');
    await expect(second).resolves.toBe('chooser');
    expect(onFeatureFlags).toHaveBeenCalledTimes(1);
  });
});
