import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { BaseplatePreviewError } from './BaseplatePreviewError';

vi.mock('@/shared/pwa/staleRecovery', () => ({ reloadApp: vi.fn() }));

afterEach(() => {
  useAskAiEntry.setState({ ask: null });
});

describe('BaseplatePreviewError', () => {
  it('says that the build failed, and takes a question about it to Ask AI', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    render(<BaseplatePreviewError wasmStatus="ready" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Baseplate generation failed');
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(ask).toHaveBeenCalledWith({
      way: 'warning',
      text: 'My baseplate fails to build. What do I change to fix it?',
    });
  });

  it.each(['error', 'unsupported'] as const)(
    'offers no Ask AI when the engine is %s, which no setting can fix',
    (wasmStatus) => {
      useAskAiEntry.setState({ ask: vi.fn() });
      render(<BaseplatePreviewError wasmStatus={wasmStatus} />);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();
    }
  );

  it('offers a reload only when the engine did not load', () => {
    const { rerender } = render(<BaseplatePreviewError wasmStatus="unsupported" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<BaseplatePreviewError wasmStatus="error" />);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reloadApp).toHaveBeenCalledWith('baseplate_engine_retry', { dropWasmCache: true });
  });
});
