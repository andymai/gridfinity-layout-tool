import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Effort } from '../../store/askAiPrefs';
import { AskAiEffortPicker } from './AskAiEffortPicker';
import type { AskAiEffortPickerProps } from './AskAiEffortPicker';

const onPick = vi.fn();

function Picker({ usedUp }: Partial<Pick<AskAiEffortPickerProps, 'usedUp'>>) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<Effort>('quick');
  return (
    <AskAiEffortPicker
      on={on}
      usedUp={usedUp ?? { quick: false, standard: false }}
      standardADay={15}
      open={open}
      onOpenChange={setOpen}
      onPick={(effort) => {
        onPick(effort);
        setOn(effort);
      }}
    />
  );
}

const button = (name = 'Effort: Quick'): HTMLElement => screen.getByRole('button', { name });

describe('AskAiEffortPicker', () => {
  it('opens on the level of the chat, with the focus in the dialog, and explains each one', () => {
    render(<Picker />);
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button());
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Effort' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Quick' })).toHaveFocus();
    expect(screen.getByText('Free. Fast, and good for simple questions.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));
    expect(onPick).toHaveBeenCalledWith('standard');
    expect(
      screen.getByText('Free, 15 a day. Better for changes and harder questions.')
    ).toBeInTheDocument();
    expect(button('Effort: Standard')).toBeInTheDocument();
  });

  it.each(['Escape', 'Tab'])('closes on %s and gives the focus back to its button', (key) => {
    render(<Picker />);
    fireEvent.click(button());
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Quick' }), { key });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });

  it('says why a level cannot be picked', () => {
    onPick.mockClear();
    render(<Picker usedUp={{ quick: false, standard: true }} />);
    fireEvent.click(button());
    const standard = screen.getByRole('radio', { name: 'Standard' });
    expect(standard).toBeDisabled();
    expect(standard).toHaveAttribute('title', 'Used up for today');
    fireEvent.click(standard);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('sends no question of the form around it', () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Picker />
      </form>
    );
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
