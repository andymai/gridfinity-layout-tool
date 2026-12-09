// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'gridfinity:ask-ai-decisions';

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
});

describe('useAskAiDecisions', () => {
  it('keeps a decision for the tab, so its row stays after a reload', async () => {
    const { useAskAiDecisions } = await import('./askAiDecisions');
    useAskAiDecisions.getState().record('toolu_a', { outcome: 'applied', summary: 'Add a bin' });
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? '{}')).toEqual({
      toolu_a: { outcome: 'applied', summary: 'Add a bin' },
    });

    vi.resetModules();
    const reloaded = await import('./askAiDecisions');
    expect(reloaded.useAskAiDecisions.getState().decisions).toHaveProperty('toolu_a');
  });

  it('keeps nothing after a full data clear, so the reload shows no row of a cleared chat', async () => {
    const { markAppDataCleared } = await import('@/core/storage/dataCleared');
    const { useAskAiDecisions } = await import('./askAiDecisions');
    markAppDataCleared();
    sessionStorage.clear();

    useAskAiDecisions.getState().record('toolu_a', { outcome: 'declined', summary: 'Add a bin' });

    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(useAskAiDecisions.getState().decisions).toHaveProperty('toolu_a');
  });
});
