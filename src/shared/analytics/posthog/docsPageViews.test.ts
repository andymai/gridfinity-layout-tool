// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('posthog-js', () => ({ default: posthog }));

import { startDocsPageViews } from './docsPageViews';

const pageViews = (): number =>
  posthog.capture.mock.calls.filter(([name]) => name === '$pageview').length;

beforeEach(() => {
  posthog.init.mockClear();
  posthog.capture.mockClear();
  window.history.replaceState({}, '', '/docs/baseplates/basics');
});

describe('startDocsPageViews', () => {
  it('starts PostHog with the app host and storage, for page views only', async () => {
    await startDocsPageViews('phc_test', () => true);

    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({
        api_host: 'https://f.gridfinitylayouttool.com',
        ui_host: 'https://us.posthog.com',
        persistence: 'localStorage',
        capture_pageview: false,
        capture_pageleave: false,
        autocapture: false,
        disable_session_recording: true,
        capture_exceptions: false,
        capture_performance: false,
        advanced_disable_flags: true,
        disable_surveys: true,
      })
    );
  });

  it('captures the first page, then one $pageview per page change', async () => {
    const pageChanged = await startDocsPageViews('phc_test', () => true);
    expect(pageViews()).toBe(1);

    // The router hook also runs for the first page and for an anchor jump.
    pageChanged?.();
    window.history.pushState({}, '', '/docs/baseplates/basics#sizes');
    pageChanged?.();
    expect(pageViews()).toBe(1);

    window.history.pushState({}, '', '/docs/designer/lids');
    pageChanged?.();
    expect(pageViews()).toBe(2);
  });

  it('stops counting when analytics is turned off after the start', async () => {
    let on = true;
    const pageChanged = await startDocsPageViews('phc_test', () => on);
    on = false;

    window.history.pushState({}, '', '/docs/designer/lids');
    pageChanged?.();

    expect(pageViews()).toBe(1);
  });

  it('does not start PostHog with analytics off', async () => {
    await expect(startDocsPageViews('phc_test', () => false)).resolves.toBeNull();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('does not start PostHog without a key', async () => {
    await expect(startDocsPageViews(undefined, () => true)).resolves.toBeNull();
    await expect(startDocsPageViews('', () => true)).resolves.toBeNull();
    expect(posthog.init).not.toHaveBeenCalled();
  });
});
