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

const posthogRecordKey = (): string =>
  `ph_${import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string}_posthog`;
const posthogRecord = (): Record<string, unknown> =>
  JSON.parse(localStorage.getItem(posthogRecordKey()) ?? '{}') as Record<string, unknown>;

const comeBackWithoutPosthogRecord = (): void => {
  expect(localStorage.getItem(posthogRecordKey())).not.toBeNull();
  localStorage.removeItem(posthogRecordKey());
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
};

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

describe('an open page whose PostHog record disappears', () => {
  it('keeps the ID in the app', async () => {
    const { posthog } = await startApp();
    const id = recordedId();
    expect(ids()).toEqual([id]);

    comeBackWithoutPosthogRecord();
    sent.length = 0;
    posthog.capture('after_return');

    expect(sent.map((e) => e.event)).toContain('after_return');
    expect(ids()).toEqual([id]);
    expect(posthog.get_distinct_id()).toBe(id);
    expect(posthogRecord().distinct_id).toBe(id);
  });

  it('keeps the ID in the docs', async () => {
    const { startDocsPageViews } = await import('@/shared/analytics/posthog/docsPageViews');
    const { default: posthog } = await import('posthog-js');
    const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY as string;
    const docs = 'https://gridfinitylayouttool.com/docs/';
    const pageChanged = await startDocsPageViews(key, () => true, docs);
    const { readVisitorId } = await import('@/shared/analytics/posthog/identity');
    const id = readVisitorId();
    expect(id).not.toBe('');
    posthog.on('eventCaptured', (event: Sent) => sent.push(event));

    comeBackWithoutPosthogRecord();
    pageChanged?.(`${docs}basics`);

    expect(sent.map((e) => e.event)).toEqual(['$pageview']);
    expect(ids()).toEqual([id]);
    expect(posthog.get_distinct_id()).toBe(id);
    expect(posthogRecord().distinct_id).toBe(id);
  });

  it('keeps the new ID, not the old one, after analytics was off and on', async () => {
    const { posthog, optInAnalytics, optOutAnalytics } = await startApp();
    await import('@/shared/analytics/posthog/emailContact');
    const oldId = recordedId();
    const { pruneAnalyticsData } = await import('@/shared/analytics/posthog/identity');
    optOutAnalytics();
    pruneAnalyticsData();
    sent.length = 0;
    optInAnalytics();
    const newId = recordedId();
    expect(newId).not.toBe(oldId);

    comeBackWithoutPosthogRecord();
    posthog.capture('after_return');

    expect(sent.map((e) => e.event)).toContain('after_return');
    expect(ids()).toEqual([newId]);
    expect(JSON.stringify(sent)).not.toContain(oldId);
  });

  it('keeps a device ID that differs from the visitor ID, also on the next visit', async () => {
    const { posthog } = await startApp();
    const deviceId = recordedId();
    posthog.identify('old-visitor');
    localStorage.setItem('gridfinity-analytics-v1', JSON.stringify({ userId: 'old-visitor' }));

    comeBackWithoutPosthogRecord();
    sent.length = 0;
    posthog.capture('after_return');

    expect(ids()).toEqual(['old-visitor']);
    expect(sent.map((e) => e.properties.$device_id)).toEqual([deviceId]);

    loadPage();
    const next = await startApp();

    expect(ids()).toEqual(['old-visitor']);
    expect(next.posthog.get_property('$device_id')).toBe(deviceId);
  });

  it('gives a cleared visitor a new ID on the next visit, after the open page kept the old one', async () => {
    const { posthog } = await startApp();
    const oldId = recordedId();
    const { pruneAnalyticsData } = await import('@/shared/analytics/posthog/identity');
    pruneAnalyticsData();

    comeBackWithoutPosthogRecord();
    localStorage.clear();
    posthog.capture('after_return');
    expect(posthogRecord().distinct_id).toBe(oldId);

    loadPage();
    await startApp();

    expect(recordedId()).not.toBe('');
    expect(ids()).toEqual([recordedId()]);
    expect(JSON.stringify(sent)).not.toContain(oldId);
  });

  it('does not replace an ID that an event already has', async () => {
    const { posthog } = await startApp();
    comeBackWithoutPosthogRecord();
    sent.length = 0;

    posthog.capture('with_own_id', { distinct_id: 'own-id' });

    expect(ids()).toEqual(['own-id']);
    expect(posthog.get_distinct_id()).toBe(recordedId());
  });
});
