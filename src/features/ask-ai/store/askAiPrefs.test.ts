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
    picked: null,
    effort: null,
  });
});

describe('useAskAiPrefs', () => {
  it('remembers a picked effort on this device, and the effort of a chat until New chat', async () => {
    useAskAiPrefs.getState().setChatEffort({ on: 'quick', start: 'quick' });
    useAskAiPrefs.getState().pickEffort('standard');
    // The chat started on Quick, whatever the reader picks later.
    expect(useAskAiPrefs.getState()).toMatchObject({
      picked: 'standard',
      effort: { on: 'standard', start: 'quick' },
    });
    vi.resetModules();
    const reloaded = (await import('./askAiPrefs')).useAskAiPrefs;
    expect(reloaded.getState()).toMatchObject({
      picked: 'standard',
      effort: { on: 'standard', start: 'quick' },
    });
    reloaded.getState().newChat();
    expect(reloaded.getState()).toMatchObject({ picked: 'standard', effort: null });
    reloaded.getState().pickEffort('quick');
    expect(reloaded.getState().effort).toEqual({ on: 'quick', start: 'picked' });
  });

  it('keeps Deep for this chat only, so that no new chat uses credits by itself', async () => {
    useAskAiPrefs.getState().pickEffort('quick');
    useAskAiPrefs.getState().pickEffort('deep');
    expect(useAskAiPrefs.getState()).toMatchObject({ picked: 'quick', effort: { on: 'deep' } });
    vi.resetModules();
    const reloaded = (await import('./askAiPrefs')).useAskAiPrefs;
    expect(reloaded.getState()).toMatchObject({ picked: 'quick', effort: { on: 'deep' } });
    reloaded.getState().newChat();
    expect(reloaded.getState()).toMatchObject({ picked: 'quick', effort: null });
  });

  it('reads no effort from a stored value that it does not know', async () => {
    localStorage.setItem('gridfinity:ask-ai-effort', 'deep');
    sessionStorage.setItem('gridfinity:ask-ai-effort-chat', 'deepest picked');
    vi.resetModules();
    const fresh = (await import('./askAiPrefs')).useAskAiPrefs;
    expect(fresh.getState()).toMatchObject({ picked: null, effort: null });
  });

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
});
