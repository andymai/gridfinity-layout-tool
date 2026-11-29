// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_STORAGE_KEY,
  loadAnalyticsData,
  pruneAnalyticsData,
  saveAnalyticsData,
} from '@/shared/analytics/posthog/identity';

const settings = vi.hoisted(() => ({ analyticsEnabled: true }));

vi.mock('@/core/store/settings', () => ({
  useSettingsStore: { getState: () => ({ settings }) },
}));

import { applyDefaultLanding, isFirstVisit, LANDING_STORAGE_KEY } from './defaultLanding';

function visit(url: string): void {
  window.history.replaceState(null, '', url);
}

function openNewTab(url: string): void {
  sessionStorage.clear();
  visit(url);
}

function currentUrl(): string {
  return window.location.pathname + window.location.search;
}

function enrolledIn(variant: 'control' | 'test'): void {
  saveAnalyticsData({ ...loadAnalyticsData(), userId: 'u1', landingVariant: variant });
}

describe('applyDefaultLanding', () => {
  const realAgent = navigator.userAgent;

  beforeEach(() => {
    pruneAnalyticsData();
    localStorage.removeItem(LANDING_STORAGE_KEY);
    settings.analyticsEnabled = true;
    openNewTab('/');
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', { value: realAgent, configurable: true });
  });

  it('opens the designer for a new visitor and keeps campaign params', () => {
    visit('/?utm_source=reddit');
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer?utm_source=reddit');
  });

  it('keeps opening the designer in a new tab of that browser', () => {
    applyDefaultLanding(true);
    openNewTab('/');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
  });

  it('keeps the planner for a browser that used the app before', () => {
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/');
  });

  it('keeps a browser from the designer arm in the designer', () => {
    enrolledIn('test');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('designer');
  });

  it('keeps the designer arm when its first load is another page and analytics then turns off', () => {
    enrolledIn('test');
    visit('/designer?id=abc');
    applyDefaultLanding(false);
    settings.analyticsEnabled = false;
    pruneAnalyticsData();
    openNewTab('/');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
  });

  it('keeps a browser from the planner arm on the planner', () => {
    enrolledIn('control');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/');
  });

  it('keeps the planner for a returning visitor who turned analytics off', () => {
    settings.analyticsEnabled = false;
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/');
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBeNull();
  });

  it('keeps the designer after an analytics opt-out once the browser lands there', () => {
    applyDefaultLanding(true);
    settings.analyticsEnabled = false;
    pruneAnalyticsData();
    openNewTab('/');
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer');
  });

  it('keeps the planner on a reload after the tab switched to it', () => {
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer');
    visit('/');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/');
  });

  it.each([
    ['a layout link', '/l/abc123/kitchen'],
    ['a query the app reads', '/?share=abc'],
    ['a hash', '/#import'],
    ['another tool', '/baseplate'],
  ])('leaves %s alone', (_label, url) => {
    visit(url);
    applyDefaultLanding(true);
    expect(currentUrl() + window.location.hash).toBe(url);
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBeNull();
  });

  it('leaves crawlers on the planner', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      configurable: true,
    });
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/');
  });
});

describe('isFirstVisit', () => {
  it('is true only before the analytics record exists', () => {
    localStorage.removeItem(ANALYTICS_STORAGE_KEY);
    expect(isFirstVisit()).toBe(true);

    localStorage.setItem(ANALYTICS_STORAGE_KEY, '{}');
    expect(isFirstVisit()).toBe(false);
  });
});
