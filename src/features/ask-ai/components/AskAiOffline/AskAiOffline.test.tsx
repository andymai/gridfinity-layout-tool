import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiOffline } from './AskAiOffline';

describe('AskAiOffline', () => {
  it('says what to do, tries again, and closes', () => {
    const onClose = vi.fn();
    const onRetry = vi.fn();
    render(<AskAiOffline onClose={onClose} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent(/Connect to the internet/);
    fireEvent.click(screen.getByRole('button', { name: 'Close Ask AI' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
