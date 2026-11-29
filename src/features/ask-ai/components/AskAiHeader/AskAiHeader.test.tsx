import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiHeader } from './AskAiHeader';

describe('AskAiHeader', () => {
  it('names the chat, and offers New chat and a close only when given them', () => {
    const onNewChat = vi.fn();
    const { rerender } = render(<AskAiHeader title="New chat" />);
    expect(screen.getByRole('heading', { name: 'New chat' })).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<AskAiHeader title="Spice drawer layout" onNewChat={onNewChat} />);
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(onNewChat).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Close Ask AI' })).not.toBeInTheDocument();
  });

  it('gives a phone 44 px targets and a close', () => {
    const onClose = vi.fn();
    render(<AskAiHeader title="Chat" onNewChat={vi.fn()} onClose={onClose} touch />);
    const close = screen.getByRole('button', { name: 'Close Ask AI' });
    expect(close).toHaveClass('h-11', 'w-11');
    expect(screen.getByRole('button', { name: 'New chat' })).toHaveClass('h-11', 'w-11');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
