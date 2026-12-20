import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AskAiFeedback } from './AskAiFeedback';

const chip = (name: string): HTMLElement => screen.getByRole('button', { name });
const arrives = (): Promise<boolean> => Promise.resolve(true);
const note = (): HTMLElement => screen.getByRole('textbox', { name: 'Add a note (optional)' });

describe('AskAiFeedback', () => {
  it('asks what was wrong, with four reasons, a note field and where they go', () => {
    render(<AskAiFeedback onSend={arrives} onClose={vi.fn()} />);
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
    expect(chip('Send feedback')).toHaveAttribute('aria-disabled', 'true');
  });

  it('takes one reason at a time, and a second click takes it back', () => {
    render(<AskAiFeedback onSend={arrives} onClose={vi.fn()} />);
    fireEvent.click(chip('Wrong'));
    expect(chip('Wrong')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Send feedback')).not.toHaveAttribute('aria-disabled');
    fireEvent.click(chip('Too long'));
    expect(chip('Wrong')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Too long')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Too long'));
    expect(chip('Too long')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Send feedback')).toHaveAttribute('aria-disabled', 'true');
  });

  it('sends the reason with the note, and thanks the reader only when they arrived', async () => {
    let settle: (arrived: boolean) => void = () => undefined;
    const onSend = vi.fn(() => new Promise<boolean>((resolve) => (settle = resolve)));
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.click(chip('Did not do what I asked'));
    fireEvent.change(note(), { target: { value: 'It added one bin, not two.' } });
    fireEvent.click(chip('Send feedback'));
    expect(onSend).toHaveBeenCalledWith({
      reason: 'not_asked',
      note: 'It added one bin, not two.',
    });
    // Until the server answers, the card says nothing, and a second Send sends nothing.
    expect(screen.queryByRole('status')).toBeNull();
    expect(chip('Send feedback')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(note());
    expect(onSend).toHaveBeenCalledOnce();
    // The card holds what it sent: an edit now would go with the thanks, unsent.
    expect(note()).toHaveAttribute('readonly');
    fireEvent.click(chip('Too long'));
    expect(chip('Too long')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('Did not do what I asked')).toHaveAttribute('aria-pressed', 'true');
    await act(() => {
      settle(true);
      return Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Thanks. This helps to make Ask AI better.'
    );
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull();
  });

  it('gives the thanks the keyboard focus that the form left, and takes no focus that is in use', async () => {
    const sent = async (focus: () => void): Promise<void> => {
      fireEvent.change(note(), { target: { value: 'Too many steps.' } });
      focus();
      await act(() => {
        fireEvent.submit(note());
        return Promise.resolve();
      });
    };
    const first = render(<AskAiFeedback onSend={arrives} onClose={vi.fn()} />);
    await sent(() => note().focus());
    expect(screen.getByRole('status')).toHaveFocus();
    first.unmount();

    render(
      <>
        <button type="button">Elsewhere</button>
        <AskAiFeedback onSend={arrives} onClose={vi.fn()} />
      </>
    );
    await sent(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });

  it('says so when the feedback did not arrive, and keeps the reason and the note for a new try', async () => {
    const onSend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.click(chip('Wrong'));
    fireEvent.change(note(), { target: { value: 'The bin is 3 wide.' } });
    await act(() => {
      fireEvent.click(chip('Send feedback'));
      return Promise.resolve();
    });
    expect(note()).not.toHaveAttribute('readonly');
    expect(chip('Wrong')).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('alert')).toHaveTextContent('Your feedback did not arrive. Try again.');
    expect(screen.queryByText(/Thanks/)).toBeNull();
    expect(chip('Wrong')).toHaveAttribute('aria-pressed', 'true');
    expect(note()).toHaveValue('The bin is 3 wide.');
    expect(chip('Send feedback')).toBeEnabled();
    await act(() => {
      fireEvent.click(chip('Send feedback'));
      return Promise.resolve();
    });
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Thanks.');
  });

  it('keeps the keyboard focus on Send while the feedback goes, and after it fails', async () => {
    let settle: (arrived: boolean) => void = () => undefined;
    const onSend = vi.fn(() => new Promise<boolean>((resolve) => (settle = resolve)));
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.click(chip('Wrong'));
    chip('Send feedback').focus();
    fireEvent.click(chip('Send feedback'));
    // jsdom keeps focus on a disabled button; a browser drops it, so the button must stay enabled.
    expect(chip('Send feedback')).not.toBeDisabled();
    expect(chip('Send feedback')).toHaveFocus();
    await act(() => {
      settle(false);
      return Promise.resolve();
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(chip('Send feedback')).toHaveFocus();
  });

  it('sends nothing from Send before a reason or a note', () => {
    const onSend = vi.fn(arrives);
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.click(chip('Send feedback'));
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends a note with no reason from the Enter key, and nothing for spaces alone', () => {
    const onSend = vi.fn(arrives);
    render(<AskAiFeedback onSend={onSend} onClose={vi.fn()} />);
    fireEvent.change(note(), { target: { value: '   ' } });
    expect(chip('Send feedback')).toHaveAttribute('aria-disabled', 'true');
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
    render(<AskAiFeedback onSend={arrives} onClose={vi.fn()} />);
    for (const name of ['Wrong', 'Other', 'Send feedback', 'Close']) {
      expect(chip(name).className).toContain('pointer-coarse:min-h-[44px]');
    }
    expect(note().parentElement?.className).toContain('pointer-coarse:h-11');
  });
});
