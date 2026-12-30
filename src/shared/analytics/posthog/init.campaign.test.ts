// @vitest-environment jsdom
import type * as PostHogJs from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Sent = {
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
};

const sent = vi.hoisted(() => [] as Sent[]);
const TAGS = {
  utm_source: 'reddit',
  utm_medium: 'paid',
  utm_campaign: 'launch',
  utm_content: 'video',
  utm_term: 'drawer',
  rdt_cid: 'click-1',
};
const LANDING = new URLSearchParams(TAGS).toString();
const LAYOUT_ADDRESS = '/l/abc123xyz789/untitled-layout';
let keys = 0;

// posthog-js itself is real here: which address it reads, and when, is what
// these tests are about. Every event passes this filter on its way out.
vi.mock('./errorFilters', () => ({
  filterExceptionForPosthog: (event: Sent) => {
    sent.push(event);
    return event;
  },
}));

const address = (): string =>
  window.location.pathname + window.location.search + window.location.hash;

const event = async (name: string): Promise<Sent> => {
  await vi.waitFor(() => expect(sent.map((e) => e.event)).toContain(name));
  return sent.find((e) => e.event === name) as Sent;
};

/** As the planner does: its routing replaces the address before posthog-js has loaded. */
const openLayout = (): void => {
  window.history.replaceState({ layoutId: 'abc123xyz789' }, '', LAYOUT_ADDRESS);
};

const loadPage = (): void => {
  vi.resetModules();
  sent.length = 0;
  vi.doMock('posthog-js', async (importOriginal) => {
    const { PostHog } = await importOriginal<typeof PostHogJs>();
    return { default: new PostHog() };
  });
};

const setUp = (): void => {
  loadPage();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', `phc_test_${++keys}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}')))
  );
};

const tearDown = (): void => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
};

describe('analytics turned on again after a reload', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  const storedUserId = (): string =>
    (JSON.parse(localStorage.getItem('gridfinity-analytics-v1') ?? '{}') as { userId: string })
      .userId;

  const start = async () => {
    const init = await import('@/shared/analytics/posthog/init');
    init.initAnalytics();
    await init.whenPosthogReady();
    return init;
  };

  const setAnalyticsEnabled = async (enabled: boolean): Promise<void> => {
    const { useSettingsStore } = await import('@/core/store/settings');
    useSettingsStore.getState().updateSetting('analyticsEnabled', enabled);
  };

  const turnOffAndReload = async (): Promise<string> => {
    const { optOutAnalytics } = await start();
    const { trackDesignCreated } = await import('@/shared/analytics/posthog/events');
    const { pruneAnalyticsData } = await import('@/shared/analytics/posthog/identity');
    trackDesignCreated();
    const oldId = storedUserId();
    await setAnalyticsEnabled(false);
    optOutAnalytics();
    pruneAnalyticsData();
    loadPage();
    return oldId;
  };

  it('sends events for the new person only, also after the next reload', async () => {
    const oldId = await turnOffAndReload();
    const { optInAnalytics, whenPosthogReady } = await start();
    await setAnalyticsEnabled(true);
    optInAnalytics();
    await whenPosthogReady();
    const { trackEvent } = await import('@/shared/analytics/posthog/events');
    trackEvent('after_opt_in');
    await event('after_opt_in');

    const newId = storedUserId();
    expect(newId).not.toBe(oldId);
    expect(sent.map((e) => e.event)).toContain('$pageview');
    expect(new Set(sent.map((e) => e.properties.distinct_id))).toEqual(new Set([newId]));
    expect(sent.flatMap((e) => e.$set ?? [])).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain(oldId);

    loadPage();
    await start();

    expect((await event('$pageview')).properties.distinct_id).toBe(newId);
    expect(new Set(sent.map((e) => e.properties.distinct_id))).toEqual(new Set([newId]));
  });

  it('sends events after a reload when posthog-js failed to start at the opt-in', async () => {
    await turnOffAndReload();
    vi.doMock('posthog-js', () => ({
      default: {
        init: () => {
          throw new Error('blocked');
        },
      },
    }));
    const { optInAnalytics, whenPosthogReady } = await start();
    await setAnalyticsEnabled(true);
    optInAnalytics();
    await expect(whenPosthogReady()).resolves.toBeNull();
    loadPage();
    await start();

    expect((await event('$pageview')).properties.distinct_id).toBe(storedUserId());
  });

  it('keeps an opt-in from another window when this one saved a design before and after', async () => {
    await turnOffAndReload();
    await start();
    const { trackDesignCreated } = await import('@/shared/analytics/posthog/events');
    trackDesignCreated();
    const key = 'gridfinity-analytics-v1';
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...stored, turnedOnByUser: true }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
    trackDesignCreated();
    await setAnalyticsEnabled(true);
    loadPage();
    await start();

    expect((await event('$pageview')).properties.distinct_id).toBe(storedUserId());
  });

  it('sends nothing when a reset of all settings turned the switch on', async () => {
    await turnOffAndReload();
    const { useSettingsStore } = await import('@/core/store/settings');
    useSettingsStore.getState().resetSettings();
    loadPage();
    const { whenPosthogReady } = await start();

    await expect(whenPosthogReady()).resolves.not.toBeNull();
    expect(sent).toEqual([]);
  });

  it('sends nothing while analytics stays off', async () => {
    await turnOffAndReload();
    await start();
    const { trackEvent } = await import('@/shared/analytics/posthog/events');
    trackEvent('while_off');

    expect(sent).toEqual([]);
  });
});

describe('campaign tags of a landing', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  /** As every browser from before visitors went without a profile. */
  const giveProfile = async (): Promise<void> => {
    const { initAnalytics, whenPosthogReady } = await import('./init');
    initAnalytics();
    (await whenPosthogReady())?.createPersonProfile();
    loadPage();
  };

  it('reach the page view and the session after the planner changed the address', async () => {
    window.history.replaceState(null, '', `/?tool=layout&${LANDING}`);
    const { initAnalytics } = await import('./init');
    initAnalytics();
    openLayout();

    const pageview = await event('$pageview');
    expect(pageview.properties).toMatchObject(TAGS);
    expect(pageview.properties).toMatchObject({
      $pathname: LAYOUT_ADDRESS,
      $session_entry_utm_source: 'reddit',
      $session_entry_utm_campaign: 'launch',
      $session_entry_rdt_cid: 'click-1',
    });
  });

  it('reach a profile that the visitor gets later in the visit', async () => {
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics, whenPosthogReady } = await import('./init');
    initAnalytics();
    openLayout();

    (await whenPosthogReady())?.setPersonProperties({ email_opt_in: true });

    const { $set_once } = await event('$set');
    expect($set_once).toMatchObject({ $initial_utm_source: 'reddit', utm_source: 'reddit' });
  });

  it('reach utm_captured and the first-touch person values', async () => {
    await giveProfile();
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics } = await import('./init');
    initAnalytics();
    openLayout();

    const captured = await event('utm_captured');
    expect(captured.properties).toMatchObject(TAGS);
    expect(captured.$set_once).toMatchObject({ utm_source: 'reddit' });
  });

  it('come with the person properties on events that go out anyway', async () => {
    await giveProfile();
    const { trackDesignCreated } = await import('./events');
    trackDesignCreated();
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics } = await import('./init');
    initAnalytics();
    openLayout();
    await event('utm_captured');

    expect((await event('$pageview')).$set).toMatchObject({ designs_created: 1 });
    expect(sent.map((e) => e.event)).not.toContain('$set');
  });

  it('leave no person property of a deleted person for the next one', async () => {
    await giveProfile();
    const { initAnalytics, optInAnalytics, optOutAnalytics, whenPosthogReady } =
      await import('./init');
    const { trackDesignCreated, trackEvent } = await import('./events');
    const { pruneAnalyticsData } = await import('./identity');
    initAnalytics();
    const posthog = await whenPosthogReady();
    trackDesignCreated();

    optOutAnalytics();
    pruneAnalyticsData();
    sent.length = 0;
    optInAnalytics();
    posthog?.createPersonProfile();
    await vi.waitFor(() => {
      trackEvent('after_opt_in');
      expect(sent.map((e) => e.$set?.designs_created)).toContain(0);
    });

    expect(sent.map((e) => e.$set?.designs_created)).not.toContain(1);
  });

  it('are off the address again as soon as posthog-js has started', async () => {
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics, whenPosthogReady } = await import('./init');
    initAnalytics();
    openLayout();

    await whenPosthogReady();

    expect(address()).toBe(LAYOUT_ADDRESS);
    expect(window.history.state).toEqual({ layoutId: 'abc123xyz789' });
  });

  it('leave out every other part of the landing address', async () => {
    window.history.replaceState(null, '', `/?drawer=private&${LANDING}#section`);
    const { initAnalytics } = await import('./init');
    initAnalytics();
    openLayout();

    await event('utm_captured');

    expect(JSON.stringify(sent)).not.toMatch(/private|section/);
  });

  it('are not sent when the reader turns analytics off before posthog-js starts', async () => {
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics, whenPosthogReady } = await import('./init');
    const { useSettingsStore } = await import('@/core/store/settings');
    initAnalytics();
    openLayout();
    const { settings } = useSettingsStore.getState();
    useSettingsStore.setState({ settings: { ...settings, analyticsEnabled: false } });

    await expect(whenPosthogReady()).resolves.toBeNull();

    expect(sent).toEqual([]);
    expect(address()).toBe(LAYOUT_ADDRESS);
  });

  it('are off the address when posthog-js fails to start', async () => {
    vi.doMock('posthog-js', () => ({
      default: {
        init: () => {
          throw new Error('blocked');
        },
      },
    }));
    window.history.replaceState(null, '', `/?${LANDING}`);
    const { initAnalytics, whenPosthogReady } = await import('./init');
    initAnalytics();
    openLayout();

    await expect(whenPosthogReady()).resolves.toBeNull();

    expect(address()).toBe(LAYOUT_ADDRESS);
  });

  it('stay as they are on a page that kept them until posthog-js started', async () => {
    window.history.replaceState(null, '', `/baseplate?size=6&${LANDING}`);
    const { initAnalytics } = await import('./init');
    initAnalytics();

    const pageview = await event('$pageview');
    expect(pageview.properties.$current_url).toContain(`/baseplate?size=6&${LANDING}`);
    await event('utm_captured');
    await vi.waitFor(() => expect(address()).toBe('/baseplate?size=6&rdt_cid=click-1'));
  });
});
