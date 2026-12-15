import { useSettingsStore } from '@/core/store/settings';
import type { AppTool } from '@/core/store/settings.types';
import { ANALYTICS_STORAGE_KEY, loadAnalyticsData } from '@/shared/analytics/posthog/identity';
import { markNewDesignerLanding } from '@/shared/utils/newDesignerLanding';

/** The last tool this browser showed. A new visitor's first landing writes `designer`. */
export const LANDING_STORAGE_KEY = 'gridfinity-landing-v1';
const TAB_LANDED_KEY = 'gridfinity-landing-tab';

const TOOL_PATHS: Record<AppTool, string> = {
  layout: '/',
  designer: '/designer',
  baseplate: '/baseplate',
};

/** `/?tool=<name>` links, named the way the tool switcher labels them. */
const LINKED_TOOLS = new Map<string, AppTool>([
  ['layout', 'layout'],
  ['bins', 'designer'],
  ['baseplate', 'baseplate'],
]);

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

const TOOLS: readonly AppTool[] = ['layout', 'designer', 'baseplate'];

function readLastTool(): AppTool | null {
  const stored = localStorage.getItem(LANDING_STORAGE_KEY);
  return TOOLS.find((tool) => tool === stored) ?? null;
}

export function recordLastTool(tool: AppTool): void {
  try {
    localStorage.setItem(LANDING_STORAGE_KEY, tool);
  } catch {
    // The next tab opens the default tool.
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

function resolveStartTool(lastTool: AppTool | null, firstVisit: boolean): AppTool {
  const { startIn, analyticsEnabled } = useSettingsStore.getState().settings;
  if (startIn !== 'last') return startIn;
  if (lastTool !== null) return lastTool;
  // An analytics opt-out deletes the analytics record, so a returning visitor
  // who opted out reads as a first visit.
  if (!firstVisit || !analyticsEnabled) return 'layout';
  localStorage.setItem(LANDING_STORAGE_KEY, 'designer');
  markNewDesignerLanding();
  return 'designer';
}

function openLinkedTool(url: URL): boolean {
  if (url.pathname !== '/') return false;
  const tool = LINKED_TOOLS.get(url.searchParams.get('tool') ?? '');
  if (tool === undefined) return false;
  url.searchParams.delete('tool');
  window.history.replaceState(
    window.history.state,
    '',
    `${TOOL_PATHS[tool]}${url.search}${url.hash}`
  );
  return true;
}

/**
 * Open the start tool when a tab first loads the bare root: the tool the
 * "Start in" setting names, else the tool this browser showed last. With no
 * last tool, a new visitor gets the bin designer and a browser that used the
 * app before keeps the planner. A `/?tool=` link opens its tool on any load
 * instead. Run before the first render: the routes read the path once, when
 * they mount.
 *
 * Only the first load in a tab lands. The planner's own URL is the bare root,
 * so a reload there must not move the tab to another tool.
 */
export function applyDefaultLanding(firstVisit: boolean): void {
  // Before any storage access: a browser that blocks storage still follows a link.
  let linked = false;
  try {
    linked = openLinkedTool(new URL(window.location.href));
  } catch {
    // The planner opens.
  }
  try {
    // An analytics opt-out deletes the record that holds the experiment arm,
    // so move it out on any load, before the visitor can opt out.
    let lastTool = readLastTool();
    if (lastTool === null && loadAnalyticsData().landingVariant === 'test') {
      lastTool = 'designer';
      localStorage.setItem(LANDING_STORAGE_KEY, lastTool);
    }
    const firstLoad = sessionStorage.getItem(TAB_LANDED_KEY) === null;
    sessionStorage.setItem(TAB_LANDED_KEY, '1');
    if (linked || !firstLoad) return;
    // A `tool` param that names no tool still makes the URL not bare.
    if (!isBareRoot(new URL(window.location.href)) || isAutomated()) return;
    const tool = resolveStartTool(lastTool, firstVisit);
    if (tool === 'layout') return;
    window.history.replaceState(
      window.history.state,
      '',
      `${TOOL_PATHS[tool]}${window.location.search}`
    );
  } catch {
    // The planner stays the landing page.
  }
}
