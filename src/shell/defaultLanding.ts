import { useSettingsStore } from '@/core/store/settings';
import { ANALYTICS_STORAGE_KEY, loadAnalyticsData } from '@/shared/analytics/posthog/identity';

export const LANDING_STORAGE_KEY = 'gridfinity-landing-v1';
const TAB_LANDED_KEY = 'gridfinity-landing-tab';
const DESIGNER = 'designer';

const NEUTRAL_PARAMS = new Set(['gclid', 'fbclid', 'msclkid', 'ref']);
const AUTOMATED_AGENT = /bot|crawl|spider|slurp|lighthouse|headless|prerender/i;

/**
 * Read before `initAnalytics()`, which creates the analytics record. Its
 * absence marks a browser that never loaded the app.
 */
export function isFirstVisit(): boolean {
  try {
    return localStorage.getItem(ANALYTICS_STORAGE_KEY) === null;
  } catch {
    return false;
  }
}

function isBareRoot(url: URL): boolean {
  if (url.pathname !== '/' || url.hash !== '') return false;
  for (const key of url.searchParams.keys()) {
    if (!key.startsWith('utm_') && !NEUTRAL_PARAMS.has(key)) return false;
  }
  return true;
}

// Crawlers must keep seeing the planner at `/`: the homepage ranks on its text.
function isAutomated(): boolean {
  return navigator.webdriver || AUTOMATED_AGENT.test(navigator.userAgent);
}

/**
 * Open the bin designer when a new visitor loads the bare root, and on every
 * later load of `/` in that browser. A browser that used the app before keeps
 * the planner. Run before the first render: the routes read the path once,
 * when they mount.
 *
 * Only the first load in a tab lands. The planner's own URL is the bare root,
 * so a reload there must not move the tab to the designer.
 */
export function applyDefaultLanding(firstVisit: boolean): void {
  try {
    // An analytics opt-out deletes the record that holds the experiment arm,
    // so move it out on any load, before the visitor can opt out.
    let designer = localStorage.getItem(LANDING_STORAGE_KEY) === DESIGNER;
    if (!designer && loadAnalyticsData().landingVariant === 'test') {
      localStorage.setItem(LANDING_STORAGE_KEY, DESIGNER);
      designer = true;
    }
    if (sessionStorage.getItem(TAB_LANDED_KEY) !== null) return;
    sessionStorage.setItem(TAB_LANDED_KEY, '1');
    if (!isBareRoot(new URL(window.location.href)) || isAutomated()) return;
    if (!designer) {
      // The same opt-out makes a returning visitor read as a first visit.
      if (!firstVisit || !useSettingsStore.getState().settings.analyticsEnabled) return;
      localStorage.setItem(LANDING_STORAGE_KEY, DESIGNER);
    }
    window.history.replaceState(window.history.state, '', `/designer${window.location.search}`);
  } catch {
    // The planner stays the landing page.
  }
}
