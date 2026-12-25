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
    const question = { text: 'Left wall: Thinner', part: null };
    state().send(question, 'part');
    expect(state()).toMatchObject({ open: false, outgoing: null });
    useAskAiStore.setState({ available: true });
    state().setDraft('How tall is it?');
    state().send(question, 'part');
    expect(state()).toMatchObject({ open: true, way: 'part', outgoing: question });
    state().setOpen(false);
    expect(state()).toMatchObject({
      open: false,
      outgoing: null,
      draft: 'Left wall: Thinner\nHow tall is it?',
    });
  });

  it('gets the first of two that were sent before the panel could take one', async () => {
    const { useAskAiStore } = await import('./askAiStore');
    const state = () => useAskAiStore.getState();
    useAskAiStore.setState({ available: true });
    state().send({ text: 'Left wall: Thinner', part: null }, 'part');
    state().send({ text: 'Scoop: Wider', part: null }, 'part');
    expect(state()).toMatchObject({
      outgoing: { text: 'Scoop: Wider' },
      draft: 'Left wall: Thinner',
    });
  });

  it('keeps the part it was asked at, for as long as it begins with the name', async () => {
    const { useAskAiStore } = await import('./askAiStore');
    const state = () => useAskAiStore.getState();
    const part = { designId: 'd1', key: 'cutout:a' };
    state().hold({ text: 'Circle ⌀8: Deeper', part });
    state().keepPart('Circle ⌀8: Deeper, and wider');
    expect(state().askedAt).toEqual(part);
    state().keepPart('How tall is it?');
    expect(state().askedAt).toBeNull();
  });

  it('leaves no request for the focus to the next panel', async () => {
    const { useAskAiStore } = await import('./askAiStore');
    const state = () => useAskAiStore.getState();
    useAskAiStore.setState({ available: true });
    state().focusQuestion();
    expect(state().focusTick).toBeGreaterThan(0);
    state().setOpen(false);
    state().send({ text: 'Scoop: Wider', part: null }, 'part');
    expect(state()).toMatchObject({ open: true, focusTick: 0 });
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
