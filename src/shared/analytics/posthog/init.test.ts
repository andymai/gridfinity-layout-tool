// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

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
