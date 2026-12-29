import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { captureException } from '@/shared/analytics/posthog';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { PanelErrorBoundary } from './PanelErrorBoundary';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  recoverStaleBundle: vi.fn().mockResolvedValue(true),
}));

function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('Panel error');
  return <div>Panel content</div>;
}

describe('PanelErrorBoundary', () => {
  beforeEach(() => {
    vi.mocked(recoverStaleBundle).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders children when no error', () => {
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ThrowingChild shouldThrow={false} />
      </PanelErrorBoundary>
    );
    expect(screen.getByText('Panel content')).toBeInTheDocument();
  });

  it('shows the error in place of the panel, and reports it by the name of the panel', () => {
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ThrowingChild shouldThrow={true} />
      </PanelErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ boundary: 'panel', panelName: 'Inspector' })
    );
  });

  it('displays error message', () => {
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ThrowingChild shouldThrow={true} />
      </PanelErrorBoundary>
    );
    expect(screen.getByText('Panel error')).toBeInTheDocument();
  });

  it('resets error state on retry', () => {
    let shouldThrow = true;
    const DynamicChild = () => {
      if (shouldThrow) throw new Error('Panel error');
      return <div>Panel content</div>;
    };

    const { rerender } = render(
      <PanelErrorBoundary panelName="Inspector">
        <DynamicChild />
      </PanelErrorBoundary>
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();

    // After clicking Try again, the error boundary resets
    shouldThrow = false;
    fireEvent.click(screen.getByText('Try again'));

    // Need to force a rerender to see the updated child
    rerender(
      <PanelErrorBoundary panelName="Inspector">
        <DynamicChild />
      </PanelErrorBoundary>
    );
    expect(screen.getByText('Panel content')).toBeInTheDocument();
  });

  it('calls onError callback when error occurs', () => {
    const onError = vi.fn();
    render(
      <PanelErrorBoundary panelName="Inspector" onError={onError}>
        <ThrowingChild shouldThrow={true} />
      </PanelErrorBoundary>
    );
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });

  it('has role=alert and aria-live=assertive for screen readers', () => {
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ThrowingChild shouldThrow={true} />
      </PanelErrorBoundary>
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
  });

  it('starts a stale-bundle recovery for a chunk miss, which another try cannot clear', () => {
    function ChunkMissChild(): never {
      throw new Error('Failed to fetch dynamically imported module: /assets/Inspector-abc.js');
    }
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ChunkMissChild />
      </PanelErrorBoundary>
    );
    expect(recoverStaleBundle).toHaveBeenCalledWith('panel_chunk_load');
  });

  it('forces a recovery from Try again for a chunk miss, which a re-render cannot clear', () => {
    function ChunkMissChild(): never {
      throw new Error('Failed to fetch dynamically imported module: /assets/Inspector-abc.js');
    }
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ChunkMissChild />
      </PanelErrorBoundary>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(recoverStaleBundle).toHaveBeenCalledWith('panel_retry_chunk_load', { force: true });
  });

  it('starts one forced recovery at a time, and allows another after a failed one', async () => {
    function ChunkMissChild(): never {
      throw new Error('Failed to fetch dynamically imported module: /assets/Inspector-abc.js');
    }
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ChunkMissChild />
      </PanelErrorBoundary>
    );
    vi.mocked(recoverStaleBundle).mockClear();
    vi.mocked(recoverStaleBundle).mockResolvedValueOnce(false);
    const retry = screen.getByRole('button', { name: 'Try again' });

    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(recoverStaleBundle).toHaveBeenCalledOnce();
    expect(retry).toHaveAttribute('aria-disabled', 'true');

    await vi.waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'false'));
    fireEvent.click(retry);
    expect(recoverStaleBundle).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'false'));
  });

  it('does not start a recovery for a panel fault', () => {
    render(
      <PanelErrorBoundary panelName="Inspector">
        <ThrowingChild shouldThrow={true} />
      </PanelErrorBoundary>
    );
    expect(recoverStaleBundle).not.toHaveBeenCalled();
  });
});
