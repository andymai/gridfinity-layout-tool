// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
});

describe('the unsent question', () => {
  it('stays for the tab, and goes with an empty field', async () => {
    const { useAskAiStore } = await import('./askAiStore');
    useAskAiStore.getState().setDraft('How deep is a 3u bin?');
    expect(sessionStorage.getItem('gridfinity:ask-ai-draft')).toBe('How deep is a 3u bin?');
    useAskAiStore.getState().setDraft('');
    expect(sessionStorage.getItem('gridfinity:ask-ai-draft')).toBeNull();
  });

  it('comes after one from beside the work that did not go before Ask AI closed', async () => {
    const { useAskAiStore } = await import('./askAiStore');
    const state = () => useAskAiStore.getState();
    state().send('Left wall: Thinner', 'part');
    expect(state()).toMatchObject({ open: false, outgoing: null });
    useAskAiStore.setState({ available: true });
    state().setDraft('How tall is it?');
    state().send('Left wall: Thinner', 'part');
    expect(state()).toMatchObject({ open: true, way: 'part', outgoing: 'Left wall: Thinner' });
    state().setOpen(false);
    expect(state()).toMatchObject({
      open: false,
      outgoing: null,
      draft: 'Left wall: Thinner\nHow tall is it?',
    });
  });

  it('is not kept after a full data clear, so a failed /check cannot bring it back', async () => {
    const { beginDataClear } = await import('@/core/storage/dataCleared');
    const fresh = await import('./askAiStore');
    beginDataClear(true);
    sessionStorage.clear();

    fresh.useAskAiStore.getState().setDraft('/check');

    expect(sessionStorage.getItem('gridfinity:ask-ai-draft')).toBeNull();
    expect(fresh.useAskAiStore.getState().draft).toBe('/check');
  });
});
