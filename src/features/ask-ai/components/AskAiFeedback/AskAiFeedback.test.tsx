import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiFeedback } from './AskAiFeedback';

const chip = (name: string): HTMLElement => screen.getByRole('button', { name });
const note = (): HTMLElement => screen.getByRole('textbox', { name: 'Add a note (optional)' });

describe('AskAiFeedback', () => {
  it('asks what was wrong, with four reasons, a note field and where they go', () => {
    render(<AskAiFeedback onSend={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'What was wrong?' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'What was wrong?' })).toBeInTheDocument();
    for (const name of ['Wrong', 'Did not do what I asked', 'Too long', 'Other']) {
      expect(chip(name)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(note()).toHaveAttribute('maxlength', '280');
    expect(
      screen.getByText(
        'The reason and the note go to PostHog with this chat. Keep personal data out of the note.'
      )
    ).toBeInTheDocument();
    expect(chip('Send feedback')).toBeDisabled();
  });

  it('takes one reason at a time, and a second click takes it back', () => {
    render(<AskAiFeedback onSend={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(chip('Wrong'));
    expect(chip('Wrong')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Send feedback')).toBeEnabled();
    fireEvent.click(chip('Too long'));
    expect(chip('Wrong')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Too long')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Too long'));
    expect(chip('Too long')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Send feedback')).toBeDisabled();
  });

  it('sends the reason with the note, then thanks the reader', () => {
    const onSend = vi.fn();
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.click(chip('Did not do what I asked'));
    fireEvent.change(note(), { target: { value: 'It added one bin, not two.' } });
    fireEvent.click(chip('Send feedback'));
    expect(onSend).toHaveBeenCalledWith({
      reason: 'not_asked',
      note: 'It added one bin, not two.',
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Thanks. This helps to make Ask AI better.'
    );
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull();
  });

  it('sends a note with no reason from the Enter key, and nothing for spaces alone', () => {
    const onSend = vi.fn();
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.change(note(), { target: { value: '   ' } });
    expect(chip('Send feedback')).toBeDisabled();
    fireEvent.submit(note());
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(note(), { target: { value: 'The bin is 3 wide.' } });
    fireEvent.submit(note());
    expect(onSend).toHaveBeenCalledWith({ note: 'The bin is 3 wide.' });
  });

  it('closes with nothing sent', () => {
    const onSend = vi.fn();
    const onClose = vi.fn();
    render(<AskAiFeedback onSend={onSend} onClose={onClose} />);
    fireEvent.click(chip('Other'));
    fireEvent.click(chip('Close'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('keeps a 44 px target under a finger for each control', () => {
    render(<AskAiFeedback onSend={vi.fn()} onClose={vi.fn()} />);
    for (const name of ['Wrong', 'Other', 'Send feedback', 'Close']) {
      expect(chip(name).className).toContain('pointer-coarse:min-h-[44px]');
    }
    expect(note().parentElement?.className).toContain('pointer-coarse:h-11');
  });
});
