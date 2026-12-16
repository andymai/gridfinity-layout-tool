// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as DataCleared from './dataCleared';

const KEY = 'gridfinity-data-cleared';
const replace = vi.fn();
let tab: typeof DataCleared;
let stop = (): void => undefined;

async function loadTab(): Promise<void> {
  vi.resetModules();
  tab = await import('./dataCleared');
}

function sendStorageEvent(): void {
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
}

beforeEach(async () => {
  localStorage.clear();
  replace.mockClear();
  vi.stubGlobal('location', { replace });
  await loadTab();
});

afterEach(() => {
  stop();
  stop = () => undefined;
  vi.unstubAllGlobals();
});

describe('a clear in another tab', () => {
  it('starts the app again here', () => {
    stop = tab.followClearsInOtherTabs();
    localStorage.setItem(KEY, 'other');
    sendStorageEvent();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(tab.isAppDataCleared()).toBe(true);
  });

  it('ends the saves here before its event arrives', () => {
    stop = tab.followClearsInOtherTabs();
    expect(tab.isPageLeaving()).toBe(false);
    localStorage.setItem(KEY, 'other');
    expect(tab.isPageLeaving()).toBe(true);
    expect(tab.isAppDataCleared()).toBe(true);
  });

  it('is found by a tab that was still loading', () => {
    localStorage.setItem(KEY, 'other');
    stop = tab.followClearsInOtherTabs();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('is found by a tab that comes back from the background', () => {
    stop = tab.followClearsInOtherTabs();
    localStorage.setItem(KEY, 'other');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('does not concern a tab that loads after it', async () => {
    localStorage.setItem(KEY, 'other');
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(replace).not.toHaveBeenCalled();
    expect(tab.isAppDataCleared()).toBe(false);
  });

  it('does not block a page that nothing would start again', () => {
    localStorage.setItem(KEY, 'other');
    expect(tab.isPageLeaving()).toBe(false);
  });
});

describe('a clear in this tab', () => {
  it('ends the saves here, and shows as a change in the other tabs', () => {
    stop = tab.followClearsInOtherTabs();
    tab.announceDataCleared();
    expect(tab.isPageLeaving()).toBe(true);
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it('differs from the clear before it', () => {
    tab.announceDataCleared();
    const first = localStorage.getItem(KEY);
    tab.announceDataCleared();
    expect(localStorage.getItem(KEY)).not.toBe(first);
  });

  it('keeps the databases open while it runs', () => {
    tab.markAppDataCleared();
    expect(tab.isAppDataCleared()).toBe(true);
    expect(tab.isPageLeaving()).toBe(false);
  });
});
