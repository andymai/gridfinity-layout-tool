import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AskAiReplies } from './AskAiReplies';

describe('AskAiReplies', () => {
  it('lets the keyboard reach each reply and send it with Enter or Space', async () => {
    const onReply = vi.fn();
    render(<AskAiReplies replies={['Tall', 'Flat']} question="Tall or flat?" onReply={onReply} />);
    expect(screen.getByRole('group', { name: 'Answers to “Tall or flat?”' })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Tall' })).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Flat' })).toHaveFocus();
    await user.keyboard(' ');
    expect(onReply.mock.calls).toEqual([['Tall'], ['Flat']]);
  });

  it('names the hint as the group description, and turns off while the panel cannot send', () => {
    const onReply = vi.fn();
    render(<AskAiReplies replies={['A', 'B']} question="Which?" onReply={onReply} disabled />);
    const group = screen.getByRole('group', { name: 'Answers to “Which?”' });
    expect(group).toHaveAccessibleDescription('Or type your own answer.');
    expect(screen.getByRole('button', { name: 'A' })).toBeDisabled();
  });

  it('names the group plainly when the answer asks no question', () => {
    render(<AskAiReplies replies={['A', 'B']} question={null} onReply={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Quick answers' })).toBeInTheDocument();
  });
});
