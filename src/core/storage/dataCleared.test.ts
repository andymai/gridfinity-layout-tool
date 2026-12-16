// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetAppDataCleared,
  closeOtherTabsPages,
  followClearsInOtherTabs,
  isAppDataCleared,
  leaveWipedPages,
  stopSavesInOtherTabs,
} from './dataCleared';

const replace = vi.fn();
let stop: () => void;
let otherTab: BroadcastChannel;
let heard: unknown[];

beforeEach(() => {
  _resetAppDataCleared();
  replace.mockClear();
  vi.stubGlobal('location', { replace });
  stop = followClearsInOtherTabs();
  otherTab = new BroadcastChannel('gridfinity-data-cleared');
  heard = [];
  otherTab.onmessage = (event: MessageEvent) => heard.push(event.data);
});

afterEach(() => {
  stop();
  otherTab.close();
  vi.unstubAllGlobals();
  _resetAppDataCleared();
});

describe('a clear in another tab', () => {
  it('stops the saves here at once, and keeps the page', async () => {
    otherTab.postMessage('cleared');
    await vi.waitFor(() => expect(isAppDataCleared()).toBe(true));
    expect(replace).not.toHaveBeenCalled();
  });

  it('starts the app again here when the other tab says so', async () => {
    otherTab.postMessage('leave');
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(isAppDataCleared()).toBe(true);
  });

  it('is not heard any more after the cleanup', async () => {
    stop();
    otherTab.postMessage('leave');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('a clear in this tab', () => {
  it('tells the other tabs, and is not heard here', async () => {
    stopSavesInOtherTabs();
    closeOtherTabsPages();
    await vi.waitFor(() => expect(heard).toEqual(['cleared', 'leave']));
    expect(isAppDataCleared()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('ends with every tab at the start of the app', async () => {
    leaveWipedPages();
    expect(replace).toHaveBeenCalledWith('/');
    expect(isAppDataCleared()).toBe(true);
    await vi.waitFor(() => expect(heard).toEqual(['leave']));
  });
});
