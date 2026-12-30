// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks } from '@/test/mocks/locks';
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
    localStorage.setItem(KEY, 'other chats done');
    sendStorageEvent();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(tab.isAppDataCleared()).toBe(true);
  });

  it('ends the saves here before its event arrives', () => {
    stop = tab.followClearsInOtherTabs();
    expect(tab.isPageLeaving()).toBe(false);
    localStorage.setItem(KEY, 'other chats done');
    expect(tab.isPageLeaving()).toBe(true);
    expect(tab.isAppDataCleared()).toBe(true);
  });

  it('is found by a tab that was still loading', () => {
    localStorage.setItem(KEY, 'other chats done');
    stop = tab.followClearsInOtherTabs();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('is found by a tab that comes back from the background', () => {
    stop = tab.followClearsInOtherTabs();
    localStorage.setItem(KEY, 'other chats done');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
  });

  it('does not concern a tab that loads after it', async () => {
    localStorage.setItem(KEY, 'other chats done');
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(replace).not.toHaveBeenCalled();
    expect(tab.isAppDataCleared()).toBe(false);
  });

  describe('that still runs', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      stop = tab.followClearsInOtherTabs();
      localStorage.setItem(KEY, 'other chats running');
      sendStorageEvent();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('ends the saves here at once, and starts the app again when it ends', () => {
      expect(tab.isPageLeaving()).toBe(true);
      expect(replace).not.toHaveBeenCalled();
      localStorage.setItem(KEY, 'another chats done');
      sendStorageEvent();
      expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    });

    it('is not waited for when its tab is gone', () => {
      vi.advanceTimersByTime(9_000);
      sendStorageEvent();
      expect(replace).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1_000);
      expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    });

    it('is waited for once when its tab is gone, also by a tab that opened meanwhile', async () => {
      stop();
      await loadTab();
      stop = tab.followClearsInOtherTabs();
      vi.advanceTimersByTime(10_000);
      expect(replace).toHaveBeenCalledOnce();

      stop();
      await loadTab();
      stop = tab.followClearsInOtherTabs();
      expect(tab.isPageLeaving()).toBe(false);
      vi.advanceTimersByTime(10_000);
      expect(replace).toHaveBeenCalledOnce();
    });

    it('goes on in its own tab when the others stop waiting for it', async () => {
      const waiting = tab;
      localStorage.removeItem(KEY);
      await loadTab();
      const stopClearing = tab.followClearsInOtherTabs();
      tab.beginDataClear(false);
      sendStorageEvent();
      vi.advanceTimersByTime(10_000);
      expect(replace).toHaveBeenCalledOnce();
      expect(waiting.isPageLeaving()).toBe(true);
      expect(tab.isPageLeaving()).toBe(false);
      stopClearing();
    });

    it('keeps a tab that opened meanwhile from the data, and starts it again when it ends', async () => {
      stop();
      await loadTab();
      stop = tab.followClearsInOtherTabs();
      expect(tab.isPageLeaving()).toBe(true);
      expect(replace).not.toHaveBeenCalled();
      localStorage.setItem(KEY, 'another chats done');
      sendStorageEvent();
      expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    });
  });

  it.each([
    ['removes the open chat here when it removed the chats', true, null],
    ['leaves the open chat here when it left the chats', false, '{}'],
  ])('%s', async (_title, chats, left) => {
    sessionStorage.setItem('gridfinity:ask-ai', '{}');
    const clearing = tab;
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    clearing.beginDataClear(chats);
    clearing.endDataClear(true);
    // A later clear must not hide what this one removed.
    clearing.beginDataClear(false);
    clearing.endDataClear(true);
    sendStorageEvent();
    expect(replace).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBe(left);
    sessionStorage.clear();
  });

  it.each([
    ['removes the chats of a tab that loads again meanwhile', true, null],
    ['leaves them when only an earlier clear removed the chats', false, '{}'],
  ])('%s', async (_title, chats, left) => {
    const clearing = tab;
    clearing.beginDataClear(true);
    clearing.endDataClear(true);
    await loadTab();
    sessionStorage.setItem('gridfinity:ask-ai', '{}');
    clearing.beginDataClear(chats);
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    clearing.endDataClear(true);
    sendStorageEvent();
    expect(replace).toHaveBeenCalled();
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBe(left);
    sessionStorage.clear();
  });

  it.each([
    ['removes the chats of a tab that the browser had discarded', true, null],
    ['leaves them when it left the chats', false, '{}'],
  ])('%s', async (_title, chats, left) => {
    sessionStorage.setItem('gridfinity:ask-ai', '{}');
    tab.beginDataClear(chats);
    tab.endDataClear(true);
    await loadTab();
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBe(left);
    sessionStorage.clear();
  });

  it('tells an open page of the docs once, and leaves the chat that starts after it', async () => {
    const dropChat = vi.fn();
    const other = tab;
    await loadTab();
    stop = tab.followChatClears(dropChat);
    sessionStorage.setItem('gridfinity-docs:ask-ai', '{}');
    other.beginDataClear(false);
    other.endDataClear(true);
    sendStorageEvent();
    expect(dropChat).not.toHaveBeenCalled();

    other._resetAppDataCleared();
    other.beginDataClear(true);
    sendStorageEvent();
    other.endDataClear(true);
    sendStorageEvent();
    expect(dropChat).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('gridfinity-docs:ask-ai')).toBeNull();

    sessionStorage.setItem('gridfinity-docs:ask-ai', '{"new":1}');
    await loadTab();
    expect(sessionStorage.getItem('gridfinity-docs:ask-ai')).toBe('{"new":1}');
    sessionStorage.clear();
  });

  it('drops the chat of a docs page that was still loading when the clear ended', async () => {
    const other = tab;
    await loadTab();
    other.beginDataClear(true);
    other.endDataClear(true);
    const dropChat = vi.fn();
    stop = tab.followChatClears(dropChat);
    expect(dropChat).toHaveBeenCalledOnce();
  });

  it('drops the chat of a tab that opened before the clear removed the chats', async () => {
    const other = tab;
    other.beginDataClear(false);
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    other.clearChatsInAllTabs();
    sessionStorage.setItem('gridfinity:ask-ai', '{}');
    other.endDataClear(true);
    sendStorageEvent();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBeNull();
  });

  it('leaves a chat that started on /docs after it', async () => {
    tab.beginDataClear(true);
    tab.endDataClear(true);
    sessionStorage.clear();
    await loadTab();
    sessionStorage.setItem('gridfinity-docs:ask-ai', '{}');
    await loadTab();
    expect(sessionStorage.getItem('gridfinity-docs:ask-ai')).toBe('{}');
    sessionStorage.clear();
  });

  it('removes the chats of a tab whose version did not note the clears that it knew', async () => {
    tab.beginDataClear(true);
    tab.endDataClear(true);
    sessionStorage.clear();
    sessionStorage.setItem('gridfinity:ask-ai', '{}');
    await loadTab();
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBeNull();
    sessionStorage.clear();
  });

  it('does not block a page that nothing would start again', () => {
    localStorage.setItem(KEY, 'other chats done');
    expect(tab.isPageLeaving()).toBe(false);
  });
});

describe('a clear in this tab', () => {
  it('ends the saves here, and shows as a change in the other tabs', () => {
    stop = tab.followClearsInOtherTabs();
    tab.beginDataClear(false);
    const started = localStorage.getItem(KEY);
    expect(started).toMatch(/ running$/);
    tab.endDataClear(true);
    expect(tab.isPageLeaving()).toBe(true);
    expect(localStorage.getItem(KEY)).toMatch(/ done$/);
    expect(localStorage.getItem(KEY)?.split(' ')[0]).not.toBe(started?.split(' ')[0]);
  });

  it('keeps the databases open while it runs', () => {
    stop = tab.followClearsInOtherTabs();
    tab.beginDataClear(false);
    expect(tab.isAppDataCleared()).toBe(true);
    expect(tab.isPageLeaving()).toBe(false);
  });

  it('can go on when storage refuses its signal', async () => {
    localStorage.setItem(KEY, 'older chats done');
    await loadTab();
    stop = tab.followClearsInOtherTabs();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    tab.beginDataClear(false);
    setItem.mockRestore();
    expect(tab.isPageLeaving()).toBe(false);
  });

  it('leaves the page in use when it fails', () => {
    stop = tab.followClearsInOtherTabs();
    tab.beginDataClear(false);
    tab.endDataClear(false);
    expect(tab.isAppDataCleared()).toBe(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('is not joined by a second one while it runs', async () => {
    tab.beginDataClear(false);
    await expect(tab.takeTurnToClear()).rejects.toThrow('Another clear');
  });

  it('ends the saves again when the page restarts after it failed', () => {
    tab.beginDataClear(false);
    tab.endDataClear(false);
    tab.restartApp();
    expect(tab.isAppDataCleared()).toBe(true);
  });
});

describe('a clear while another tab has its turn', () => {
  let other: typeof DataCleared;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { locks: fakeLocks() });
    other = tab;
    await loadTab();
    stop = tab.followClearsInOtherTabs();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is refused once that one has cleared, because this page shows what is gone', async () => {
    const giveBack = await other.takeTurnToClear();
    const refused = expect(tab.takeTurnToClear()).rejects.toThrow('Another clear');
    other.beginDataClear(false);
    other.endDataClear(true);
    giveBack();
    await refused;
    await expect(tab.takeTurnToClear()).rejects.toThrow('Another clear');
  });

  it('is refused by the signal alone where there are no locks', async () => {
    vi.stubGlobal('navigator', {});
    await expect(tab.takeTurnToClear()).resolves.toBeTypeOf('function');
    other.beginDataClear(false);
    await expect(tab.takeTurnToClear()).rejects.toThrow('Another clear');
  });

  it('starts once the other one gives its turn back unused, or keeps it for too long', async () => {
    const started = vi.fn();
    const giveBack = await other.takeTurnToClear();
    void tab.takeTurnToClear().then(started);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).not.toHaveBeenCalled();
    giveBack();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toHaveBeenCalledOnce();

    void other.takeTurnToClear().then(started);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(started).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toHaveBeenCalledTimes(2);
  });

  it('takes the turn from a tab that the browser has put to sleep', async () => {
    const started = vi.fn();
    vi.stubGlobal('setTimeout', () => 0);
    await other.takeTurnToClear();
    vi.useFakeTimers();
    void tab.takeTurnToClear().then(started);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(started).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toHaveBeenCalledOnce();
  });
});
