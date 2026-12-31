import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupporterSheetProps } from './components/SupporterSheet';
import { useSupporterSheet } from './useSupporterSheet';

vi.mock('./components/SupporterSheet', () => ({
  SupporterSheet: ({ tool, from, waits, children, onClose, onSupporter }: SupporterSheetProps) => (
    <div role="dialog" aria-label={`${tool} ${from}`} data-waits={waits}>
      {children}
      <button onClick={onClose}>close</button>
      <button onClick={() => onSupporter(true)}>arrive</button>
      <button onClick={() => onSupporter(false)}>arrive elsewhere</button>
    </div>
  ),
}));

const goOn = vi.fn();

function Host() {
  const home = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const { sheet, open } = useSupporterSheet('designer', () => home.current);
  return (
    <>
      {!away && <div ref={home} data-testid="home" />}
      <button onClick={() => open({ from: 'trace', onSupporter: () => setAway(true) })}>
        open and change
      </button>
      <button onClick={() => setAway(false)}>come back</button>
      <button
        onClick={() =>
          open({ from: 'trace', waits: 'trace', about: 'Where it goes', onSupporter: goOn })
        }
      >
        open
      </button>
      <button onClick={() => open({ from: 'deep' })}>look</button>
      {sheet}
    </>
  );
}

const press = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }));

describe('useSupporterSheet', () => {
  beforeEach(() => goOn.mockClear());

  it('shows the sheet for what the maker wanted, and runs that when the time arrives', async () => {
    render(<Host />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    press('open');
    const sheet = await screen.findByRole('dialog', { name: 'designer trace' });
    expect(sheet).toHaveTextContent('Where it goes');
    expect(sheet).toHaveAttribute('data-waits', 'trace');
    press('arrive');
    expect(goOn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes, and runs nothing, when the maker did not pay from this sheet', async () => {
    render(<Host />);
    press('open');
    await screen.findByRole('dialog');
    press('arrive elsewhere');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(goOn).not.toHaveBeenCalled();
  });

  it.each(['arrive', 'arrive elsewhere'])(
    'gives the focus to its place when it closes by itself after %s',
    async (how) => {
      render(<Host />);
      screen.getByRole('button', { name: 'open' }).focus();
      press('open');
      await screen.findByRole('dialog');
      press(how);
      expect(screen.getByTestId('home')).toHaveFocus();
    }
  );

  it('waits with the focus for a place that comes back a moment later', async () => {
    render(<Host />);
    press('open and change');
    await screen.findByRole('dialog');
    press('arrive');
    expect(document.body).toHaveFocus();
    press('come back');
    expect(screen.getByTestId('home')).toHaveFocus();
    // Only one time.
    screen.getByRole('button', { name: 'look' }).focus();
    press('open and change');
    await screen.findByRole('dialog');
    press('arrive');
    screen.getByRole('button', { name: 'open' }).focus();
    press('come back');
    expect(screen.getByRole('button', { name: 'open' })).toHaveFocus();
  });

  it('leaves the focus with the control that opened it when the maker closes it', async () => {
    render(<Host />);
    screen.getByRole('button', { name: 'open' }).focus();
    press('open');
    await screen.findByRole('dialog');
    press('close');
    expect(screen.getByRole('button', { name: 'open' })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    press('open');
    await screen.findByRole('dialog');
    press('close');
    // It opened by itself, so no control waits for the focus.
    expect(screen.getByTestId('home')).toHaveFocus();
  });

  it('runs nothing when the maker closes it, or when nothing waited', async () => {
    render(<Host />);
    press('open');
    await screen.findByRole('dialog');
    press('close');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    press('look');
    await screen.findByRole('dialog', { name: 'designer deep' });
    act(() => press('arrive'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(goOn).not.toHaveBeenCalled();
  });
});
