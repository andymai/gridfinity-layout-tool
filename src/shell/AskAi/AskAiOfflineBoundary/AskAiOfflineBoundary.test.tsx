import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AskAiOfflineBoundary } from './AskAiOfflineBoundary';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';

vi.mock('@/shared/pwa/staleRecovery', () => ({
  isChunkLoadError: (error: unknown) =>
    error instanceof Error && error.message.includes('dynamically imported module'),
  recoverStaleBundle: vi.fn(() => Promise.resolve()),
}));

function Missing(): never {
  throw new Error('Failed to fetch dynamically imported module: /assets/AskAiPanel.js');
}
function Broken(): never {
  throw new Error('Something else');
}

afterEach(() => vi.restoreAllMocks());

describe('AskAiOfflineBoundary', () => {
  it('says that Ask AI needs a connection when its code cannot load offline', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(
      <AskAiOfflineBoundary variant="docked" onClose={vi.fn()}>
        <Missing />
      </AskAiOfflineBoundary>
    );
    expect(screen.getByText(/Ask AI needs a connection/)).toBeInTheDocument();
  });

  it('hands every other error to the panel boundary', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <PanelErrorBoundary panelName="Ask AI">
        <AskAiOfflineBoundary variant="docked" onClose={vi.fn()}>
          <Broken />
        </AskAiOfflineBoundary>
      </PanelErrorBoundary>
    );
    expect(screen.queryByText(/Ask AI needs a connection/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
