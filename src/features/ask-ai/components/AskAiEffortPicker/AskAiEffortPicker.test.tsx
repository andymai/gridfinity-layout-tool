import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { NO_ALLOWANCE } from '../../hooks/useAllowance';
import type { Effort } from '../../store/askAiPrefs';
import type { CreditStatus } from '../../store/askAiStore';
import { AskAiEffortPicker } from './AskAiEffortPicker';
import type { AskAiEffortPickerProps, EffortMenuAt } from './AskAiEffortPicker';

const onPick = vi.fn();
const NONE = { quick: false, standard: false, deep: true };
const credits = (left: number, extra: Partial<CreditStatus> = {}): CreditStatus => ({
  onSale: true,
  left,
  open: true,
  ...extra,
});

function Picker(given: Partial<AskAiEffortPickerProps>) {
  const [at, setAt] = useState<EffortMenuAt | null>(null);
  const [on, setOn] = useState<Effort>('quick');
  return (
    <AskAiEffortPicker
      on={on}
      wanted={on}
      price={0}
      usedUp={NONE}
      standardFree
      standardRest={null}
      quickForFree={false}
      standardADay={15}
      quickADay={50}
      left={null}
      credits={null}
      allowance={NO_ALLOWANCE}
      tool="layout"
      openAt={at}
      onOpenAt={setAt}
      onPick={(effort) => {
        onPick(effort);
        setOn(effort);
      }}
      {...given}
    />
  );
}

const button = (name = 'Effort: Quick'): HTMLElement => screen.getByRole('button', { name });

describe('AskAiEffortPicker', () => {
  beforeEach(() => {
    resetAllStores();
    onPick.mockClear();
  });

  it('opens on the level of the chat, with the focus in the dialog, and explains each one', () => {
    render(<Picker />);
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button());
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Effort' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Quick' })).toHaveFocus();
    expect(screen.getByText('Free. Good for simple questions.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Medium' }));
    expect(onPick).toHaveBeenCalledWith('standard');
    expect(
      screen.getByText('Free, 15 a day. Better for changes and harder questions.')
    ).toBeInTheDocument();
    expect(button('Effort: Medium')).toBeInTheDocument();
  });

  it('names the free question on Deep, and offers no credits while it is there', () => {
    render(<Picker usedUp={{ ...NONE, deep: false }} credits={credits(0, { trial: 'now' })} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(onPick).toHaveBeenCalledWith('deep');
    expect(
      screen.getByText('Your first question on Deep is free. After that, each one uses 2 credits.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy 25 credits' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Get credits' })).toBeInTheDocument();
  });

  it('keeps the free question on Deep while the credits rest for all', () => {
    const now = credits(0, { trial: 'now', open: false });
    const { unmount } = render(<Picker usedUp={{ ...NONE, deep: false }} credits={now} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(onPick).toHaveBeenCalledWith('deep');
    expect(screen.queryByRole('button', { name: 'Get credits' })).toBeNull();
    unmount();
    render(<Picker credits={credits(0, { trial: 'signIn', open: false })} />);
    fireEvent.click(button());
    expect(screen.queryByRole('radio', { name: 'Deep' })).toBeNull();
  });

  it('gives a Supporter all three levels, with no count and no word of credits', () => {
    const until = new Date(2027, 0, 30, 12).getTime();
    const allowance = {
      givesDeep: true,
      until,
      low: null,
      standard: true,
      deep: true,
      timeHelps: false,
    };
    render(<Picker usedUp={{ ...NONE, deep: false }} allowance={allowance} />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('radio', { name: 'Medium' }));
    expect(screen.getByText('Better for changes and harder questions.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(onPick).toHaveBeenLastCalledWith('deep');
    expect(screen.getByText('For big changes and the hardest questions.')).toBeInTheDocument();
    expect(screen.getByText('Supporter until Jan 30, 2027')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/credit/i);
  });

  it.each(['Escape', 'Tab'])('closes on %s and gives the focus back to its button', (key) => {
    render(<Picker />);
    fireEvent.click(button());
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Quick' }), { key });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });

  it('says why a level cannot be picked', () => {
    const backAt = new Date(2026, 11, 30, 16, 0).getTime();
    const props = { usedUp: { ...NONE, standard: true }, standardFree: false };
    const { rerender } = render(<Picker {...props} />);
    fireEvent.click(button());
    const standard = screen.getByRole('radio', { name: 'Medium' });
    expect(standard).toBeDisabled();
    expect(standard).toHaveAttribute('title', 'Used up for now');
    rerender(<Picker {...props} standardRest={{ own: true, limit: 15, backAt }} />);
    expect(standard.getAttribute('title')?.replace(/\s/gu, ' ')).toBe('Used up until 4:00 PM');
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
    fireEvent.click(screen.getByRole('radio', { name: 'Medium' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('has no Deep and no word of credits while they are not on sale and none are left', () => {
    render(<Picker />);
    fireEvent.click(button());
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByText(/credit/)).not.toBeInTheDocument();
  });

  it('shows what Deep costs and the offer, and leaves the chat on its level until they pay', () => {
    render(<Picker credits={credits(0)} />);
    fireEvent.click(button());
    expect(screen.queryByRole('button', { name: 'Buy 25 credits' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(
      screen.getByText('Uses 2 credits. For big changes and the hardest questions.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeEnabled();
    expect(onPick).not.toHaveBeenCalled();
    expect(button()).toBeInTheDocument();
  });

  it('picks Deep with enough credits, and names what is left', () => {
    render(<Picker credits={credits(3)} usedUp={{ ...NONE, deep: false }} />);
    fireEvent.click(button());
    expect(screen.getByText('You have 3 credits.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith('deep');
    expect(screen.queryByRole('button', { name: 'Buy 25 credits' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
  });

  it('opens on the offer, and on Deep, when the panel asks for that', () => {
    const { rerender } = render(<Picker credits={credits(0)} openAt="offer" />);
    expect(screen.getByRole('radio', { name: 'Quick' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
    rerender(<Picker credits={credits(0)} openAt={null} />);
    rerender(<Picker credits={credits(0)} openAt="deep" />);
    expect(screen.getByRole('radio', { name: 'Deep' })).toBeChecked();
  });

  it('says what Standard costs after its free questions', () => {
    render(<Picker credits={credits(3)} standardFree={false} on="standard" wanted="standard" />);
    fireEvent.click(button('Effort: Medium'));
    expect(
      screen.getByText('Uses 1 credit. The free questions of today are used up.')
    ).toBeInTheDocument();
  });

  it('sells nothing while credits pay for nothing, but still names what is left', () => {
    render(<Picker credits={credits(3, { open: false })} />);
    fireEvent.click(button());
    expect(screen.getByRole('radio', { name: 'Deep' })).toBeDisabled();
    expect(screen.getByText('You have 3 credits.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy more' })).not.toBeInTheDocument();
  });

  it('lets Tab go to the offer, and closes after its last stop', () => {
    render(<Picker credits={credits(0)} openAt="offer" onOpenAt={onPick} />);
    const [first, last] = [
      screen.getByRole('radio', { name: 'Quick' }),
      screen.getByRole('button', { name: 'Buy 25 credits' }),
    ];
    fireEvent.keyDown(first, { key: 'Tab' });
    fireEvent.keyDown(last, { key: 'Tab', shiftKey: true });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(onPick).toHaveBeenLastCalledWith(null);
    onPick.mockClear();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  describe('Supporter time beside credits that still pay', () => {
    const open = vi.fn();
    const support = { label: 'Become a Supporter', open };
    const held = credits(15, { onSale: false });
    beforeEach(() => open.mockClear());

    it('offers the time on Deep under the credits that pay for it', () => {
      render(<Picker credits={held} usedUp={{ ...NONE, deep: false }} support={support} />);
      fireEvent.click(button());
      expect(screen.queryByRole('button', { name: 'Become a Supporter' })).toBeNull();
      fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
      expect(onPick).toHaveBeenCalledExactlyOnceWith('deep');
      expect(
        screen.getByText('Uses 2 credits. For big changes and the hardest questions.')
      ).toBeInTheDocument();
      const left = screen.getByText('You have 15 credits.');
      const link = screen.getByRole('button', { name: 'Become a Supporter' });
      expect(left.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      fireEvent.click(link);
      expect(open).toHaveBeenCalledExactlyOnceWith('deep');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('offers it on Medium after the free questions, and not while one is free', () => {
      const paid = { standardFree: false, on: 'standard', wanted: 'standard' } as const;
      const { unmount } = render(<Picker credits={held} support={support} {...paid} />);
      fireEvent.click(button('Effort: Medium'));
      expect(
        screen.getByText('Uses 1 credit. The free questions of today are used up.')
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Become a Supporter' }));
      expect(open).toHaveBeenCalledExactlyOnceWith('question');
      unmount();
      render(<Picker credits={held} support={support} on="standard" wanted="standard" />);
      fireEvent.click(button('Effort: Medium'));
      expect(screen.getByText('You have 15 credits.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Become a Supporter' })).toBeNull();
    });

    it('names no credits to a Supporter whose allowance pays, and names them with more time for one that is low', () => {
      const until = new Date(2027, 0, 30, 12).getTime();
      const pays = { ...NO_ALLOWANCE, givesDeep: true, until, standard: true, deep: true };
      const given = { credits: held, usedUp: { ...NONE, deep: false } };
      const { unmount } = render(<Picker {...given} allowance={pays} support={null} />);
      fireEvent.click(button());
      fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
      // The server takes Deep from the allowance before the credits, so they are no news here.
      expect(screen.getByText('For big changes and the hardest questions.')).toBeInTheDocument();
      expect(screen.getByText('Supporter until Jan 30, 2027')).toBeInTheDocument();
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/credit/i);
      fireEvent.click(screen.getByRole('radio', { name: 'Medium' }));
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/credit/i);
      expect(screen.queryByRole('button', { name: /Supporter/ })).toBeNull();
      unmount();
      const low = { ...pays, deep: false, low: { left: 1, moreAt: null }, timeHelps: true };
      const more = { label: 'Add Supporter time', open };
      render(<Picker {...given} allowance={low} support={more} />);
      fireEvent.click(button());
      fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
      expect(
        screen.getByText('Uses 2 credits. For big changes and the hardest questions.')
      ).toBeInTheDocument();
      expect(screen.getByText('You have 15 credits.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add Supporter time' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Become a Supporter' })).toBeNull();
    });

    it('keeps the one button of a Deep that only the time opens', () => {
      const none = credits(0, { onSale: false });
      const allowance = { ...NO_ALLOWANCE, givesDeep: true, timeHelps: true };
      render(<Picker credits={none} allowance={allowance} support={support} />);
      fireEvent.click(button());
      fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
      expect(screen.getAllByRole('button', { name: 'Become a Supporter' })).toHaveLength(1);
    });
  });

  it('says how many free questions each level has left', () => {
    render(<Picker left={{ standard: 4, quick: 49, until: Date.now() + 1000 }} />);
    fireEvent.click(button());
    expect(
      screen.getByText('Free, 49 of 50 left today. Fast, and good for simple questions.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Medium' }));
    expect(
      screen.getByText('Free, 4 of 15 left today. Better for changes and harder questions.')
    ).toBeInTheDocument();
  });
});
