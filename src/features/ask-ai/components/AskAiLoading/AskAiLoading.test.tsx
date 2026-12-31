import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AskAiLoading } from '@/features/ask-ai/components/AskAiLoading';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AskAiLoading', () => {
  it('shows the header at once, and the loading text after 300 ms', () => {
    render(<AskAiLoading onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Ask AI' })).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
  });

  it('closes', () => {
    const onClose = vi.fn();
    render(<AskAiLoading onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close Ask AI' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
