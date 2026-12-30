// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  reset: vi.fn(),
  has_opted_out_capturing: () => false,
  get_distinct_id: () => 'reader',
}));

vi.mock('posthog-js', () => ({ default: posthog }));

import { startDocsPageViews } from '@/shared/analytics/posthog/docsPageViews';

const ORIGIN = 'https://gridfinitylayouttool.com';
const BASICS = `${ORIGIN}/docs/baseplates/basics`;
const LIDS = `${ORIGIN}/docs/designer/lids`;

const pageViews = (): unknown[] =>
  posthog.capture.mock.calls.filter(([name]) => name === '$pageview').map(([, props]) => props);

beforeEach(() => {
  posthog.init.mockClear();
  posthog.capture.mockClear();
});

describe('startDocsPageViews', () => {
  it('starts PostHog with the app host and storage, for page views only', async () => {
    await startDocsPageViews('phc_test', () => true, BASICS);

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
    const pageChanged = await startDocsPageViews('phc_test', () => true, BASICS);
    expect(pageViews()).toHaveLength(1);

    // The router hook also runs for the first page and for an anchor jump.
    pageChanged?.(BASICS);
    pageChanged?.(`${BASICS}#sizes`);
    expect(pageViews()).toHaveLength(1);

    pageChanged?.(LIDS);
    expect(pageViews()).toEqual([
      { $current_url: BASICS, $pathname: '/docs/baseplates/basics' },
      { $current_url: LIDS, $pathname: '/docs/designer/lids' },
    ]);
  });

  it('counts each page a reader passed through before PostHog loaded', async () => {
    // Pages A then B were opened while the chunks loaded, so the queued router
    // hooks replay A and B after the start, when the address already reads B.
    const pageChanged = await startDocsPageViews('phc_test', () => true, BASICS);
    pageChanged?.(BASICS);
    pageChanged?.(LIDS);

    expect(pageViews()).toEqual([
      { $current_url: BASICS, $pathname: '/docs/baseplates/basics' },
      { $current_url: LIDS, $pathname: '/docs/designer/lids' },
    ]);
  });

  it('stops counting when analytics is turned off after the start', async () => {
    let on = true;
    const pageChanged = await startDocsPageViews('phc_test', () => on, BASICS);
    on = false;

    pageChanged?.(LIDS);

    expect(pageViews()).toHaveLength(1);
  });

  it('does not start PostHog with analytics off', async () => {
    await expect(startDocsPageViews('phc_test', () => false, BASICS)).resolves.toBeNull();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('does not start PostHog without a key', async () => {
    await expect(startDocsPageViews(undefined, () => true, BASICS)).resolves.toBeNull();
    await expect(startDocsPageViews('', () => true, BASICS)).resolves.toBeNull();
    expect(posthog.init).not.toHaveBeenCalled();
  });
});

describe('captureDocsEvent', () => {
  it('sends an event only after the page views start, and only while analytics is on', async () => {
    vi.resetModules();
    const { captureDocsEvent, startDocsPageViews: start } =
      await import('@/shared/analytics/posthog/docsPageViews');
    captureDocsEvent('kofi_clicked', { source: 'docs_ask_cost_line' });
    expect(posthog.capture).not.toHaveBeenCalled();

    let on = true;
    await start('phc_test', () => on, BASICS);
    posthog.capture.mockClear();
    captureDocsEvent('kofi_clicked', { source: 'docs_ask_cost_line' });
    expect(posthog.capture).toHaveBeenCalledWith('kofi_clicked', { source: 'docs_ask_cost_line' });

    on = false;
    posthog.capture.mockClear();
    captureDocsEvent('kofi_clicked', { source: 'docs_ask_cost_line' });
    expect(posthog.capture).not.toHaveBeenCalled();
  });
});
