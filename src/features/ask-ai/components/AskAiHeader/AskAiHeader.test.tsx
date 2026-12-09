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

  it('makes the title a button for the saved chats when it gets a way to open them', () => {
    const onTitle = vi.fn();
    const { rerender } = render(
      <AskAiHeader title="Spice drawer layout" onTitle={onTitle}>
        <div role="menu" aria-label="Your chats" />
      </AskAiHeader>
    );
    const title = screen.getByRole('button', { name: 'Spice drawer layout' });
    expect(screen.getByRole('heading', { name: 'Spice drawer layout' })).toContainElement(title);
    expect(title).toHaveAttribute('aria-haspopup', 'menu');
    expect(title).toHaveAttribute('aria-expanded', 'false');
    expect(title).toHaveAttribute('title', 'Your chats');
    expect(screen.getByRole('banner')).toContainElement(screen.getByRole('menu'));
    fireEvent.click(title);
    expect(onTitle).toHaveBeenCalledOnce();

    rerender(<AskAiHeader title="Spice drawer layout" onTitle={onTitle} titleOpen titleDisabled />);
    expect(screen.getByRole('button', { name: 'Spice drawer layout' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Spice drawer layout' })).toBeDisabled();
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
