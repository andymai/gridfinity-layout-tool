// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PostHogJs from 'posthog-js';

type Sent = { event: string; properties: Record<string, unknown> };

const sent = vi.hoisted(() => [] as Sent[]);
let keys = 0;

// posthog-js itself is real here: which ID it stores and when an event counts
// as identified is what these tests are about.
vi.mock('./errorFilters', () => ({
  filterExceptionForPosthog: (event: Sent) => {
    sent.push(event);
    return event;
  },
}));

const loadPage = (): void => {
  vi.resetModules();
  sent.length = 0;
  vi.doMock('posthog-js', async (importOriginal) => {
    const { PostHog } = await importOriginal<typeof PostHogJs>();
    return { default: new PostHog() };
  });
};

const startApp = async () => {
  const init = await import('./init');
  init.initAnalytics();
  const posthog = await init.whenPosthogReady();
  if (!posthog) throw new Error('PostHog did not start');
  const { trackEvent } = await import('./trackEvent');
  trackEvent('tool_converted');
  return { ...init, posthog };
};

const recordedId = (): string =>
  (JSON.parse(localStorage.getItem('gridfinity-analytics-v1') ?? '{}') as { userId?: string })
    .userId ?? '';

const ids = (): unknown[] => [...new Set(sent.map((e) => e.properties.distinct_id))];
const profiles = (): unknown[] => [
  ...new Set(sent.map((e) => e.properties.$process_person_profile)),
];

beforeEach(() => {
  loadPage();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', `phc_visitor_${++keys}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}')))
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('visitor ID', () => {
  it('gives a new visitor one ID and no profile, also on the next visit', async () => {
    await startApp();
    const id = recordedId();
    expect(id).not.toBe('');
    expect(ids()).toEqual([id]);
    expect(profiles()).toEqual([false]);
    expect(sent.map((e) => e.event)).not.toContain('$identify');

    loadPage();
    await startApp();

    expect(ids()).toEqual([id]);
    expect(profiles()).toEqual([false]);
  });

  it('keeps the ID and the profile of a visitor from before', async () => {
    const { posthog } = await startApp();
    posthog.identify('old-visitor');
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'old-visitor' }));

    loadPage();
    await startApp();

    expect(ids()).toEqual(['old-visitor']);
    expect(profiles()).toEqual([true]);
  });

  it('gives a profile, under the same ID, once a person property is set', async () => {
    const { posthog } = await startApp();
    posthog.setPersonProperties({ email_opt_in: true });
    sent.length = 0;
    const { trackEvent } = await import('./trackEvent');
    trackEvent('after_email');

    expect(ids()).toEqual([recordedId()]);
    expect(profiles()).toEqual([true]);
  });

  it('takes the recorded ID when only the storage of PostHog is gone', async () => {
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'known-visitor' }));

    await startApp();

    expect(ids()).toEqual(['known-visitor']);
  });

  it('goes back to the recorded ID when two windows started with different ones', async () => {
    const { posthog } = await startApp();
    posthog.register({ distinct_id: 'other-window' });
    const id = recordedId();

    loadPage();
    await startApp();

    expect(recordedId()).toBe(id);
    expect(ids()).toEqual([id]);
  });

  it('does not link a cleared visitor to the ID that PostHog wrote back', async () => {
    const { posthog } = await startApp();
    const oldId = recordedId();
    const { pruneAnalyticsData } = await import('./identity');
    pruneAnalyticsData();
    localStorage.clear();
    posthog.register({ written_back: true });
    expect(JSON.stringify(localStorage)).toContain(oldId);

    loadPage();
    await startApp();

    expect(ids()).toEqual([recordedId()]);
    expect(JSON.stringify(sent)).not.toContain(oldId);
  });

  it('starts a new ID when analytics comes back on, without a link to the old one', async () => {
    const { posthog, optInAnalytics, optOutAnalytics } = await startApp();
    // The opt-in calls it, and vitest hands out a module that is still loading.
    await import('./emailContact');
    const oldId = recordedId();
    const { pruneAnalyticsData } = await import('./identity');
    optOutAnalytics();
    pruneAnalyticsData();
    sent.length = 0;

    optInAnalytics();
    posthog.capture('after_opt_in');

    expect(recordedId()).not.toBe(oldId);
    expect(ids()).toEqual([recordedId()]);
    expect(JSON.stringify(sent)).not.toContain(oldId);
  });

  it('asks for the feature flags of the stored ID, never of a temporary one', async () => {
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'known-visitor' }));
    const { posthog } = await startApp();

    expect(posthog.get_property('$device_id')).toBe('known-visitor');
    expect(posthog.get_distinct_id()).toBe('known-visitor');
  });

  it('counts a reader who opens the docs first as the same visitor in the app', async () => {
    const { startDocsPageViews } = await import('./docsPageViews');
    const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string;
    await startDocsPageViews(key, () => true, 'https://gridfinitylayouttool.com/docs/');
    const { readVisitorId } = await import('./identity');
    const docsId = readVisitorId();
    expect(docsId).not.toBe('');
    const { isFirstVisit } = await import('@/shell/defaultLanding');
    expect(isFirstVisit()).toBe(true);

    loadPage();
    await startApp();

    expect(ids()).toEqual([docsId]);
    expect(profiles()).toEqual([false]);
  });
});
