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

  it('swaps the part that it is about, also after a reload', async () => {
    const before = await import('./askAiStore');
    before.useAskAiStore.getState().askAbout('Left wall');
    before.useAskAiStore.getState().setDraft('Left wall: make it thinner');
    vi.resetModules();
    const { useAskAiStore } = await import('./askAiStore');
    useAskAiStore.getState().askAbout('Finger scoop');
    expect(useAskAiStore.getState().draft).toBe('Finger scoop: make it thinner');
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
