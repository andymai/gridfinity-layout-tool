import { afterEach, describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import en from '@/i18n/locales/en';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { PreviewSkeleton } from './PreviewSkeleton';

describe('PreviewSkeleton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders without crashing with loading state', () => {
    render(<PreviewSkeleton wasmStatus="loading" generationStatus="idle" />);
    expect(screen.getByText('Initializing engine...')).toBeInTheDocument();
  });

  it('shows WASM loading message', () => {
    render(<PreviewSkeleton wasmStatus="loading" generationStatus="idle" />);
    expect(screen.getByText('Initializing engine...')).toBeInTheDocument();
  });

  it('shows WASM error message', () => {
    render(<PreviewSkeleton wasmStatus="error" generationStatus="idle" />);
    expect(screen.getByText('Engine failed to load')).toBeInTheDocument();
  });

  it('shows the unsupported-browser message instead of a connection hint', () => {
    render(<PreviewSkeleton wasmStatus="unsupported" generationStatus="idle" />);
    expect(screen.getByText('Engine not supported')).toBeInTheDocument();
    expect(screen.getByText(/can't run the 3D engine/)).toBeInTheDocument();
  });

  it('withholds retry when the browser can never load the engine', () => {
    const onRetry = vi.fn();
    render(<PreviewSkeleton wasmStatus="unsupported" generationStatus="idle" onRetry={onRetry} />);
    expect(screen.queryByLabelText(/Retry loading/)).not.toBeInTheDocument();
  });

  it('renders no button row at all when neither action is offered', () => {
    // Revert is gated on a generation error, so an unsupported browser with
    // history would otherwise leave an empty, still-spaced row behind.
    const { container } = render(
      <PreviewSkeleton
        wasmStatus="unsupported"
        generationStatus="idle"
        onRetry={vi.fn()}
        onRevert={vi.fn()}
        canRevert={true}
      />
    );
    expect(container.querySelector('.mt-3')).toBeNull();
  });

  it('shows generation error message', () => {
    render(<PreviewSkeleton wasmStatus="ready" generationStatus="error" />);
    expect(screen.getByText('Generation failed')).toBeInTheDocument();
  });

  it('gives its own advice for a build that ran out of time', () => {
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        errorMessage="Generation timed out: raw text."
        errorCode="TIMEOUT"
      />
    );
    expect(screen.queryByText(/raw text/)).not.toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.preview.generationTimeout'])).toBeInTheDocument();
  });

  it('gives an item that is not a bin no advice on bin settings when it runs out of time', () => {
    const ask = vi.fn();
    onTestFinished(() => useAskAiEntry.setState({ ask: null }));
    useAskAiEntry.setState({ ask });
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        errorMessage="Generation timed out: raw text."
        errorCode="TIMEOUT"
        isBin={false}
      />
    );
    expect(screen.queryByText(/raw text/)).not.toBeInTheDocument();
    expect(screen.getByText(en['binDesigner.preview.generationHelpText'])).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(ask).toHaveBeenCalledWith({ way: 'warning', text: en['askAi.problem.binBuild'] });
  });

  it('ends an error that already ends in a period with one period', () => {
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        errorMessage="The cut left nothing."
      />
    );
    expect(
      screen.getByText('The cut left nothing. Try adjusting parameters or retry.')
    ).toBeInTheDocument();
  });

  it('says which bin is behind a failure, but not while the next one builds', () => {
    const behind = <div data-testid="behind" />;
    const { rerender } = render(
      <PreviewSkeleton wasmStatus="ready" generationStatus="error" backdrop={behind} />
    );
    expect(screen.getByTestId('behind')).toBeInTheDocument();
    expect(screen.getByText('Generation failed')).toBeInTheDocument();
    expect(screen.getByText(/the last bin that worked/)).toBeInTheDocument();
    rerender(
      <PreviewSkeleton wasmStatus="ready" generationStatus="generating" backdrop={behind} />
    );
    expect(screen.getByTestId('behind')).toBeInTheDocument();
    expect(screen.getByText('Generating mesh...')).toBeInTheDocument();
    expect(screen.queryByText(/the last bin that worked/)).not.toBeInTheDocument();
  });

  describe('Ask AI', () => {
    const ask = vi.fn();
    beforeEach(() => {
      ask.mockClear();
      useAskAiEntry.setState({ ask });
    });
    afterEach(() => {
      useAskAiEntry.setState({ ask: null });
    });

    it('takes a question about a bin that fails to build, with the error when there is one', () => {
      const { rerender } = render(
        <PreviewSkeleton wasmStatus="ready" generationStatus="error" onRetry={vi.fn()} />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
      expect(ask).toHaveBeenLastCalledWith({
        way: 'warning',
        text: 'My bin fails to build. What do I change to fix it?',
      });
      rerender(
        <PreviewSkeleton
          wasmStatus="ready"
          generationStatus="error"
          errorMessage="The wall is thinner than the nozzle"
          onRetry={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
      expect(ask).toHaveBeenLastCalledWith({
        way: 'warning',
        text: 'My bin fails to build with this error: The wall is thinner than the nozzle. What do I change to fix it?',
      });
    });

    it('stays away when the engine did not load, which no setting can fix', () => {
      const { rerender } = render(
        <PreviewSkeleton wasmStatus="error" generationStatus="error" onRetry={vi.fn()} />
      );
      expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();
      rerender(<PreviewSkeleton wasmStatus="ready" generationStatus="generating" />);
      expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();
    });
  });

  it('shows generating message', () => {
    render(<PreviewSkeleton wasmStatus="ready" generationStatus="generating" />);
    expect(screen.getByText('Generating mesh...')).toBeInTheDocument();
  });

  it('shows retry button for WASM error', () => {
    const onRetry = vi.fn();
    render(<PreviewSkeleton wasmStatus="error" generationStatus="idle" onRetry={onRetry} />);
    expect(screen.getByLabelText(/Retry loading/)).toBeInTheDocument();
  });

  it('calls onRetry when retry button clicked', () => {
    const onRetry = vi.fn();
    render(<PreviewSkeleton wasmStatus="error" generationStatus="idle" onRetry={onRetry} />);
    fireEvent.click(screen.getByLabelText(/Retry loading/));
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows revert button for generation error when history exists', () => {
    const onRevert = vi.fn();
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        onRevert={onRevert}
        canRevert={true}
      />
    );
    expect(screen.getByLabelText(/Revert/)).toBeInTheDocument();
  });

  it('does not show revert button when no history', () => {
    const onRevert = vi.fn();
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        onRevert={onRevert}
        canRevert={false}
      />
    );
    expect(screen.queryByLabelText(/Revert/)).not.toBeInTheDocument();
  });

  it('calls onRevert when revert button clicked', () => {
    const onRevert = vi.fn();
    render(
      <PreviewSkeleton
        wasmStatus="ready"
        generationStatus="error"
        onRevert={onRevert}
        canRevert={true}
      />
    );
    fireEvent.click(screen.getByLabelText(/Revert/));
    expect(onRevert).toHaveBeenCalled();
  });

  it('shows custom error message', () => {
    render(
      <PreviewSkeleton wasmStatus="ready" generationStatus="error" errorMessage="Custom error" />
    );
    expect(screen.getByText(/Custom error/)).toBeInTheDocument();
  });

  it('does not show revert button for WASM errors', () => {
    const onRevert = vi.fn();
    render(
      <PreviewSkeleton
        wasmStatus="error"
        generationStatus="idle"
        onRevert={onRevert}
        canRevert={true}
      />
    );
    expect(screen.queryByLabelText(/Revert/)).not.toBeInTheDocument();
  });

  it('shows the cause search only under a build that failed in a working engine', () => {
    const cause = <button type="button">Find it</button>;
    const { rerender } = render(
      <PreviewSkeleton wasmStatus="ready" generationStatus="error" findCause={cause} />
    );
    expect(screen.getByRole('button', { name: 'Find it' })).toBeInTheDocument();
    rerender(<PreviewSkeleton wasmStatus="error" generationStatus="error" findCause={cause} />);
    expect(screen.queryByRole('button', { name: 'Find it' })).not.toBeInTheDocument();
    rerender(
      <PreviewSkeleton wasmStatus="ready" generationStatus="generating" findCause={cause} />
    );
    expect(screen.queryByRole('button', { name: 'Find it' })).not.toBeInTheDocument();
  });
});
