// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_STORAGE_KEY,
  loadAnalyticsData,
  pruneAnalyticsData,
  saveAnalyticsData,
} from '@/shared/analytics/posthog/identity';

const settings = vi.hoisted((): { analyticsEnabled: boolean; startIn: StartIn } => ({
  analyticsEnabled: true,
  startIn: 'last',
}));

vi.mock('@/core/store/settings', () => ({
  useSettingsStore: { getState: () => ({ settings }) },
}));

import type { StartIn } from '@/core/store/settings.types';
import { isNewDesignerLanding } from '@/shared/utils/newDesignerLanding';
import {
  applyDefaultLanding,
  isFirstVisit,
  LANDING_STORAGE_KEY,
  recordLastTool,
} from './defaultLanding';

const realAgent = navigator.userAgent;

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
  beforeEach(() => {
    pruneAnalyticsData();
    localStorage.removeItem(LANDING_STORAGE_KEY);
    settings.analyticsEnabled = true;
    settings.startIn = 'last';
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

  describe('where I left off', () => {
    it.each([
      ['layout', '/'],
      ['designer', '/designer'],
      ['baseplate', '/baseplate'],
    ] as const)('opens %s when it was the last tool', (tool, path) => {
      recordLastTool(tool);
      visit('/?utm_source=reddit');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe(`${path}?utm_source=reddit`);
    });

    it('opens the last tool before the new-visitor default', () => {
      recordLastTool('layout');
      applyDefaultLanding(true);
      expect(currentUrl()).toBe('/');
    });

    it('keeps a later tool for a browser from the designer arm', () => {
      enrolledIn('test');
      recordLastTool('baseplate');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/baseplate');
      expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('baseplate');
    });

    it('treats an unknown record as no record', () => {
      localStorage.setItem(LANDING_STORAGE_KEY, 'labels');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/');
    });

    it('keeps the planner on a reload after another tab used a tool', () => {
      recordLastTool('baseplate');
      applyDefaultLanding(false);
      visit('/');
      recordLastTool('baseplate');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/');
    });
  });

  describe('a pinned tool', () => {
    it.each([
      ['layout', 'designer', '/'],
      ['designer', 'layout', '/designer'],
      ['baseplate', 'designer', '/baseplate'],
    ] as const)('opens %s whatever the last tool was', (pinned, lastTool, path) => {
      settings.startIn = pinned;
      recordLastTool(lastTool);
      visit('/?utm_source=reddit');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe(`${path}?utm_source=reddit`);
    });

    it('opens for a new visitor and a returning one with no record', () => {
      settings.startIn = 'baseplate';
      applyDefaultLanding(true);
      expect(currentUrl()).toBe('/baseplate');
      openNewTab('/');
      localStorage.removeItem(LANDING_STORAGE_KEY);
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/baseplate');
    });

    it('opens only on the first load in a tab', () => {
      settings.startIn = 'baseplate';
      applyDefaultLanding(false);
      visit('/');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/');
    });

    it('leaves a layout link and crawlers alone', () => {
      settings.startIn = 'designer';
      visit('/l/abc123/kitchen');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/l/abc123/kitchen');

      openNewTab('/');
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        configurable: true,
      });
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/');
    });
  });
});

describe('tool links', () => {
  beforeEach(() => {
    pruneAnalyticsData();
    localStorage.removeItem(LANDING_STORAGE_KEY);
    settings.analyticsEnabled = true;
    settings.startIn = 'last';
    openNewTab('/');
  });

  it.each([
    ['layout', '/'],
    ['bins', '/designer'],
    ['baseplate', '/baseplate'],
  ])('opens %s and keeps the other params', (value, path) => {
    visit(`/?tool=${value}&utm_source=docs#top`);
    applyDefaultLanding(false);
    expect(currentUrl() + window.location.hash).toBe(`${path}?utm_source=docs#top`);
  });

  it('drops the param when it is the only one', () => {
    visit('/?tool=bins');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
  });

  it('comes before the new-visitor default', () => {
    visit('/?tool=layout');
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/');
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBeNull();
  });

  it('comes before a pinned tool and the last tool', () => {
    settings.startIn = 'baseplate';
    recordLastTool('designer');
    visit('/?tool=layout');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/');
  });

  it('opens on a later load in the tab', () => {
    applyDefaultLanding(false);
    visit('/?tool=baseplate');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/baseplate');
  });

  it('ignores an unknown tool and skips the default landing', () => {
    visit('/?tool=garage');
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/?tool=garage');
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBeNull();
  });

  it('opens when the browser blocks storage', () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    });
    try {
      visit('/?tool=bins&utm_source=docs');
      applyDefaultLanding(false);
      expect(currentUrl()).toBe('/designer?utm_source=docs');
    } finally {
      blocked.mockRestore();
    }
  });

  it('applies only at the root', () => {
    visit('/designer?tool=layout');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer?tool=layout');
  });
});

describe('the new designer landing marker', () => {
  beforeEach(() => {
    pruneAnalyticsData();
    localStorage.removeItem(LANDING_STORAGE_KEY);
    settings.analyticsEnabled = true;
    settings.startIn = 'last';
    openNewTab('/');
  });

  it('is set by a first visit to the bare root', () => {
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer');
    expect(isNewDesignerLanding()).toBe(true);
  });

  it('is not set for a returning visitor', () => {
    recordLastTool('designer');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('is not set by a tool link', () => {
    visit('/?tool=bins');
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer');
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('is not set by a pinned designer', () => {
    settings.startIn = 'designer';
    applyDefaultLanding(true);
    expect(currentUrl()).toBe('/designer');
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('is not set by the old designer arm', () => {
    enrolledIn('test');
    applyDefaultLanding(false);
    expect(currentUrl()).toBe('/designer');
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('is not set by a reload in the same tab', () => {
    applyDefaultLanding(false);
    visit('/');
    applyDefaultLanding(true);
    expect(isNewDesignerLanding()).toBe(false);
  });

  it('is not set for a crawler', () => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      configurable: true,
    });
    try {
      applyDefaultLanding(true);
      expect(isNewDesignerLanding()).toBe(false);
    } finally {
      Object.defineProperty(navigator, 'userAgent', { value: realAgent, configurable: true });
    }
  });

  it('is not set when the URL is not the bare root', () => {
    visit('/?share=abc');
    applyDefaultLanding(true);
    expect(isNewDesignerLanding()).toBe(false);
  });
});

describe('recordLastTool', () => {
  it('replaces the record with the tool the tab shows', () => {
    recordLastTool('designer');
    recordLastTool('baseplate');
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('baseplate');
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
