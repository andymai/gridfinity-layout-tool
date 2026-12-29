// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.stubEnv('DEV', false);
vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  opt_in_capturing: vi.fn(),
  has_opted_out_capturing: () => false,
}));
const displayMode = vi.hoisted(() => ({ current: 'standalone' }));

vi.mock('posthog-js', () => ({ default: posthog }));
vi.mock('@/core/store/settings', () => ({
  useSettingsStore: { getState: () => ({ settings: { analyticsEnabled: true } }) },
}));
vi.mock('@/shared/pwa/displayMode', () => ({ getDisplayMode: () => displayMode.current }));
vi.mock('./events', () => ({
  updatePersonProperties: vi.fn(),
  attachPersonProperties: vi.fn(),
  getLayoutContext: () => ({}),
  listenForPwaInstall: vi.fn(),
  listenForDisplayModeChanges: vi.fn(),
  captureUtmParameters: vi.fn(),
  noteCurrentDisplayMode: vi.fn(),
}));

import { initAnalytics } from './init';

type BeforeSend = (event: {
  event: string;
  properties?: Record<string, unknown>;
}) => { properties?: Record<string, unknown> } | null;

describe('initAnalytics before_send', () => {
  let beforeSend: BeforeSend;
  let options: { before_send: BeforeSend; disable_conversations?: boolean };

  beforeAll(async () => {
    initAnalytics();
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled());
    options = posthog.init.mock.calls[0]?.[1] as typeof options;
    beforeSend = options.before_send;
  });

  it('reads the display mode for each event, so it survives a session rotation', () => {
    expect(beforeSend({ event: 'bin_created' })?.properties?.display_mode).toBe('standalone');
    displayMode.current = 'browser';
    expect(beforeSend({ event: 'bin_created' })?.properties?.display_mode).toBe('browser');
  });

  it('replaces a stale display_mode that an older build registered for the session', () => {
    displayMode.current = 'standalone';

    const sent = beforeSend({ event: 'x', properties: { display_mode: 'browser' } });

    expect(sent?.properties?.display_mode).toBe('standalone');
  });

  it('does not load the conversations widget, whose load event bills each page load', () => {
    expect(options.disable_conversations).toBe(true);
  });
});

describe('whenPosthogReady', () => {
  it('resolves only after identify, so a flag read buckets the stable ID', async () => {
    vi.resetModules();
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'stable-user' }));
    const fresh = await import('./init');

    fresh.initAnalytics();

    await expect(fresh.whenPosthogReady()).resolves.toBe(posthog);
    expect(posthog.identify).toHaveBeenCalledWith('stable-user');
  });
});

describe('optInAnalytics', () => {
  it('identifies the new stable ID that opting out left behind', async () => {
    vi.resetModules();
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'old-user' }));
    const fresh = await import('./init');
    fresh.initAnalytics();
    await fresh.whenPosthogReady();
    posthog.identify.mockClear();

    const { pruneAnalyticsData } = await import('./identity');
    pruneAnalyticsData();
    fresh.optInAnalytics();

    const newId = (
      JSON.parse(localStorage.getItem('gridfinity-analytics-v1') ?? '{}') as {
        userId?: string;
      }
    ).userId;
    expect(newId).toBeTruthy();
    expect(newId).not.toBe('old-user');
    expect(posthog.identify).toHaveBeenCalledWith(newId);
  });
});
