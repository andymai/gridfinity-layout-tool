import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiOffline } from './AskAiOffline';

describe('AskAiOffline', () => {
  it('says what to do, and closes', () => {
    const onClose = vi.fn();
    render(<AskAiOffline onClose={onClose} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Connect to the internet/);
    fireEvent.click(screen.getByRole('button', { name: 'Close Ask AI' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
