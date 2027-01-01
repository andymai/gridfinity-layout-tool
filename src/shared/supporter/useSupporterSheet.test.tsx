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
      <button onClick={() => onSupporter?.(true)}>arrive</button>
      <button onClick={() => onSupporter?.(false)}>arrive elsewhere</button>
    </div>
  ),
}));

const goOn = vi.fn();

function Host() {
  const home = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const [sells, setSells] = useState(true);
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
      {sells && (
        <button onClick={() => open({ from: 'deep', onSupporter: () => setSells(false) })}>
          sold out
        </button>
      )}
      <button onClick={() => setSells(false)}>sell nothing</button>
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
    // The sheet thanks the maker, and goes away when they close it.
    expect(screen.getByRole('dialog')).toBe(sheet);
    press('close');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(goOn).toHaveBeenCalledTimes(1);
  });

  it('runs nothing when the maker did not pay from this sheet', async () => {
    render(<Host />);
    press('open');
    await screen.findByRole('dialog');
    press('arrive elsewhere');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    press('close');
    expect(goOn).not.toHaveBeenCalled();
  });

  it.each(['arrive', 'arrive elsewhere'])(
    'gives the focus back to the control that opened it after %s',
    async (how) => {
      render(<Host />);
      screen.getByRole('button', { name: 'open' }).focus();
      press('open');
      await screen.findByRole('dialog');
      press(how);
      press('close');
      expect(screen.getByRole('button', { name: 'open' })).toHaveFocus();
    }
  );

  it('gives the focus to its place when the payment takes that control away', async () => {
    render(<Host />);
    screen.getByRole('button', { name: 'sold out' }).focus();
    press('sold out');
    await screen.findByRole('dialog');
    press('arrive');
    expect(screen.queryByRole('button', { name: 'sold out' })).not.toBeInTheDocument();
    press('close');
    expect(screen.getByTestId('home')).toHaveFocus();
  });

  it('gives the focus to its place when that control goes away after the sheet', async () => {
    render(<Host />);
    screen.getByRole('button', { name: 'sold out' }).focus();
    press('sold out');
    await screen.findByRole('dialog');
    press('arrive elsewhere');
    press('close');
    expect(screen.getByRole('button', { name: 'sold out' })).toHaveFocus();
    press('sell nothing');
    expect(screen.getByTestId('home')).toHaveFocus();
  });

  it('stays as it is when something asks for it again', async () => {
    render(<Host />);
    press('open');
    const sheet = await screen.findByRole('dialog', { name: 'designer trace' });
    press('arrive');
    press('look');
    expect(screen.getByRole('dialog', { name: 'designer trace' })).toBe(sheet);
  });

  it('waits with the focus for a place that comes back a moment later', async () => {
    render(<Host />);
    press('open and change');
    await screen.findByRole('dialog');
    press('arrive');
    press('close');
    expect(document.body).toHaveFocus();
    press('come back');
    expect(screen.getByTestId('home')).toHaveFocus();
    // Only one time.
    (document.activeElement as HTMLElement).blur();
    press('open and change');
    await screen.findByRole('dialog');
    press('arrive');
    press('close');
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
    expect(goOn).not.toHaveBeenCalled();
  });
});
