import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { recoverStaleBundle, serverAnswers } from '@/shared/pwa/staleRecovery';

vi.mock('@/shared/pwa/staleRecovery', () => ({
  RELOAD_GRACE_MS: 0,
  recoverStaleBundle: vi.fn(() => Promise.resolve(false)),
  serverAnswers: vi.fn(),
}));

const panel = vi.hoisted(() => ({ loads: 0, missing: false }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function freshLoader() {
  vi.resetModules();
  vi.doMock('@/features/ask-ai/components/AskAiPanel', () => {
    panel.loads += 1;
    if (panel.missing) throw new Error('Failed to fetch dynamically imported module');
    return { AskAiPanel: () => <div data-testid="panel" /> };
  });
  return import('@/shell/AskAi/askAiPanelLoader');
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(recoverStaleBundle).mockClear();
  vi.mocked(serverAnswers).mockReset().mockResolvedValue(true);
  Object.assign(panel, { loads: 0, missing: false });
});

describe('preloadAskAiPanel', () => {
  it('loads the code of the panel only when it is called', async () => {
    const { askAiPanel, preloadAskAiPanel } = await freshLoader();
    askAiPanel();
    await settle();
    expect(panel.loads).toBe(0);
    preloadAskAiPanel();
    await vi.waitFor(() => expect(panel.loads).toBe(1));
  });

  it('waits for a connection', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { preloadAskAiPanel } = await freshLoader();
    preloadAskAiPanel();
    await settle();
    expect(panel.loads).toBe(0);
    online.mockReturnValue(true);
    preloadAskAiPanel();
    await vi.waitFor(() => expect(panel.loads).toBe(1));
  });

  it('starts no import that can fail while the server does not answer, and tries again later', async () => {
    vi.mocked(serverAnswers).mockResolvedValueOnce(false);
    const { preloadAskAiPanel } = await freshLoader();
    preloadAskAiPanel();
    preloadAskAiPanel();
    await settle();
    expect(serverAnswers).toHaveBeenCalledOnce();
    expect(panel.loads).toBe(0);
    preloadAskAiPanel();
    await vi.waitFor(() => expect(panel.loads).toBe(1));
  });

  it('fails in silence,runs one time, and leaves the next open to load the panel', async () => {
    const { askAiPanel, preloadAskAiPanel } = await freshLoader();
    panel.missing = true;
    preloadAskAiPanel();
    await vi.waitFor(() => expect(panel.loads).toBe(1));
    preloadAskAiPanel();
    await settle();
    expect(panel.loads).toBe(1);
    expect(recoverStaleBundle).not.toHaveBeenCalled();

    panel.missing = false;
    const Panel = askAiPanel();
    render(
      <Suspense fallback={null}>
        <Panel />
      </Suspense>
    );
    expect(await screen.findByTestId('panel')).toBeInTheDocument();
    expect(panel.loads).toBe(2);
  });
});
