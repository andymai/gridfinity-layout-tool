// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPosthogInstance } from '@/shared/analytics/posthog/init';

vi.mock('@/shared/analytics/posthog/init', () => ({
  getPosthogInstance: vi.fn(),
  whenPosthogReady: vi.fn(() => Promise.resolve(null)),
}));

describe('getFirstFileStepVariant', () => {
  beforeEach(() => vi.resetModules());

  it.each([
    ['card', 'card'],
    ['control', 'control'],
    [undefined, 'control'],
  ])('answers the flag value %s with %s', async (value, expected) => {
    const getFeatureFlag = vi.fn().mockReturnValue(value);
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: (cb: () => void) => cb(),
      getFeatureFlag,
    } as unknown as ReturnType<typeof getPosthogInstance>);
    const { getFirstFileStepVariant } = await import('./firstFileStepFlag');
    await expect(getFirstFileStepVariant()).resolves.toBe(expected);
    expect(getFeatureFlag).toHaveBeenCalledWith('first-file-step');
  });
});
