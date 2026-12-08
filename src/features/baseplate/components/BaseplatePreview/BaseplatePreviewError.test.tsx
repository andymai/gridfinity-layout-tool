import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { BaseplatePreviewError } from './BaseplatePreviewError';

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
});
