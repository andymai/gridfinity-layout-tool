import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useInteractionStore } from '@/core/store/interaction';
import { resetAllStores } from '@/test/testUtils';
import { initLayoutAnalytics } from './layoutAnalytics';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    recordAction: vi.fn(),
  },
}));

vi.mock('@/shared/analytics/posthog', () => ({
  markFeatureUsed: vi.fn(),
  trackFillOperation: vi.fn(),
  trackBinCreated: vi.fn(),
  trackPaintMode: vi.fn(),
  trackEvent: vi.fn(),
}));

describe('layoutAnalytics', () => {
  let cleanup: () => void;

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    cleanup = initLayoutAnalytics();
  });

  afterEach(() => {
    cleanup();
  });

  it('returns an unsubscribe function', () => {
    expect(typeof cleanup).toBe('function');
  });

  it('tracks multi-layer usage when adding 2nd layer', async () => {
    const { markFeatureUsed } = await import('@/shared/analytics/posthog');

    layoutCommands.addLayer();

    expect(markFeatureUsed).toHaveBeenCalledWith('multi_layer');
  });

  it('tracks custom categories when adding a category', async () => {
    const { markFeatureUsed } = await import('@/shared/analytics/posthog');

    layoutCommands.addCategory({ name: 'Custom', color: '#ffff00' });

    expect(markFeatureUsed).toHaveBeenCalledWith('custom_categories');
  });

  it('tracks paint mode entry and exit', async () => {
    const { trackPaintMode } = await import('@/shared/analytics/posthog');

    // Enter paint mode
    useInteractionStore.setState({ paintSize: { width: 1, depth: 1 } });
    expect(trackPaintMode).toHaveBeenCalledWith('entered');

    // Exit paint mode
    useInteractionStore.setState({ paintSize: null });
    expect(trackPaintMode).toHaveBeenCalledWith('exited');
  });
});
