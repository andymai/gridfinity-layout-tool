// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('DEV', false);
vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  reset: vi.fn(),
  get_distinct_id: () => 'visitor',
  has_opted_out_capturing: () => false,
}));
const displayMode = vi.hoisted(() => ({ current: 'standalone' }));

vi.mock('posthog-js', () => ({ default: posthog }));
const settings = vi.hoisted(() => ({ analyticsEnabled: true }));
vi.mock('@/core/store/settings', () => ({
  useSettingsStore: { getState: () => ({ settings }) },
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

import { initAnalytics, markUpdateReload } from '@/shared/analytics/posthog/init';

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

describe('the pageview after an update reload', () => {
  const LOAD_MS = 20_000;

  const loadPage = async (msSinceMark = 200) => {
    vi.resetModules();
    posthog.capture.mockClear();
    vi.setSystemTime(Date.now() + msSinceMark + LOAD_MS);
    const init = await import('@/shared/analytics/posthog/init');
    init.initAnalytics();
    await init.whenPosthogReady();
    return init;
  };
  const pageviews = () =>
    posthog.capture.mock.calls
      .filter(([name]) => name === '$pageview')
      .map(([, properties]) => (properties ?? {}) as Record<string, unknown>);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(performance, 'now').mockReturnValue(LOAD_MS);
    sessionStorage.clear();
    settings.analyticsEnabled = true;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('has after_update one time, also when the page loads slowly', async () => {
    markUpdateReload();
    await loadPage();
    expect(pageviews()).toEqual([{ after_update: true }]);

    await loadPage();
    expect(pageviews()).toEqual([{}]);
  });

  it('has no after_update on a normal load', async () => {
    await loadPage();
    expect(pageviews()).toEqual([{}]);
  });

  it('has no after_update when the mark is from a reload that the person declined', async () => {
    markUpdateReload();
    await loadPage(10_000);
    expect(pageviews()).toEqual([{}]);
    expect(sessionStorage.getItem('gridfinity-update-reload')).toBeNull();
  });

  it('has no after_update when the person turns analytics on after a marked load', async () => {
    settings.analyticsEnabled = false;
    markUpdateReload();
    const init = await loadPage();
    expect(pageviews()).toEqual([]);
    expect(sessionStorage.getItem('gridfinity-update-reload')).toBeNull();

    settings.analyticsEnabled = true;
    init.optInAnalytics();
    await init.whenPosthogReady();
    expect(pageviews()).toEqual([{}]);
  });

  it('has no after_update when the person declines a reload, then turns analytics on', async () => {
    settings.analyticsEnabled = false;
    const init = await loadPage();
    init.markUpdateReload();

    settings.analyticsEnabled = true;
    init.optInAnalytics();
    await init.whenPosthogReady();
    expect(pageviews()).toEqual([{}]);
  });

  it('has no after_update when the declined reload came right after the page started', async () => {
    settings.analyticsEnabled = false;
    const init = await loadPage();
    vi.spyOn(performance, 'now').mockReturnValue(3000);
    init.markUpdateReload();

    settings.analyticsEnabled = true;
    init.optInAnalytics();
    await init.whenPosthogReady();
    expect(pageviews()).toEqual([{}]);
    expect(sessionStorage.getItem('gridfinity-update-reload')).toBeNull();
  });

  it('has no after_update on a normal load when the device clock is at the Unix epoch', async () => {
    vi.setSystemTime(0);
    await loadPage();
    expect(pageviews()).toEqual([{}]);
  });

  it('is still sent when sessionStorage throws', async () => {
    markUpdateReload();
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('blocked');
    });
    await loadPage();
    expect(pageviews()).toEqual([{}]);
  });
});
