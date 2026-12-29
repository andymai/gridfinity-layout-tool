import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readsAllowed, useAskAiPrefs } from './askAiPrefs';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAskAiPrefs.setState({
    readsAlways: false,
    readsChat: false,
    appliedOnce: false,
    photosAllowed: false,
    openedPlanOnce: false,
    creditsWanted: false,
  });
});

describe('useAskAiPrefs', () => {
  it('lets reads go for this chat until New chat, and always until the reader asks again', () => {
    const prefs = useAskAiPrefs.getState();
    prefs.allowReadsForChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(true);
    expect(sessionStorage.getItem('gridfinity:ask-ai-reads-chat')).toBe('1');
    prefs.newChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(false);
    prefs.allowReadsAlways();
    prefs.newChat();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-reads-always')).toBe('1');
    prefs.askBeforeReads();
    expect(readsAllowed(useAskAiPrefs.getState())).toBe(false);
    expect(localStorage.getItem('gridfinity:ask-ai-reads-always')).toBeNull();
  });

  it('keeps Allow for this chat through a reload of the page, and New chat still ends it', async () => {
    useAskAiPrefs.getState().allowReadsForChat();
    vi.resetModules();
    const reloaded = await import('./askAiPrefs');
    expect(reloaded.readsAllowed(reloaded.useAskAiPrefs.getState())).toBe(true);
    reloaded.useAskAiPrefs.getState().newChat();
    vi.resetModules();
    const again = await import('./askAiPrefs');
    expect(again.readsAllowed(again.useAskAiPrefs.getState())).toBe(false);
  });

  it('remembers on this device that the reader agreed to send photos, past New chat', () => {
    useAskAiPrefs.getState().allowPhotos();
    useAskAiPrefs.getState().newChat();
    expect(useAskAiPrefs.getState().photosAllowed).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-photos-chat')).toBe('1');
  });

  it('asks again after a yes to the notice that sent a photo with one question only', async () => {
    localStorage.setItem('gridfinity:ask-ai-photos', '1');
    vi.resetModules();
    const fresh = await import('./askAiPrefs');
    expect(fresh.useAskAiPrefs.getState().photosAllowed).toBe(false);
  });

  it('keeps no choice after a full data clear, which the reload would bring back', async () => {
    vi.resetModules();
    const { beginDataClear } = await import('@/core/storage/dataCleared');
    const fresh = await import('./askAiPrefs');
    beginDataClear(true);
    localStorage.clear();
    sessionStorage.clear();

    fresh.useAskAiPrefs.getState().allowReadsForChat();
    fresh.useAskAiPrefs.getState().allowReadsAlways();
    fresh.useAskAiPrefs.getState().allowPhotos();
    fresh.useAskAiPrefs.getState().markApplied();
    fresh.useAskAiPrefs.getState().markPlanOpened();
    fresh.useAskAiPrefs.getState().markCreditsWanted();

    expect(sessionStorage).toHaveLength(0);
    expect(localStorage).toHaveLength(0);
    expect(fresh.readsAllowed(fresh.useAskAiPrefs.getState())).toBe(true);
  });

  it('remembers the first Apply on this device', () => {
    useAskAiPrefs.getState().markApplied();
    expect(useAskAiPrefs.getState().appliedOnce).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-applied-once')).toBe('1');
  });

  it('remembers the first plan that opened on this device', () => {
    useAskAiPrefs.getState().markPlanOpened();
    expect(useAskAiPrefs.getState().openedPlanOnce).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-plan-opened-once')).toBe('1');
  });

  it('remembers on this device that the reader wants credits', () => {
    useAskAiPrefs.getState().markCreditsWanted();
    expect(useAskAiPrefs.getState().creditsWanted).toBe(true);
    expect(localStorage.getItem('gridfinity:ask-ai-credits-wanted')).toBe('1');
  });
});
