import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupporterSheetProps } from './components/SupporterSheet';
import { useSupporterSheet } from './useSupporterSheet';

vi.mock('./components/SupporterSheet', () => ({
  SupporterSheet: ({ tool, from, children, onClose, onSupporter }: SupporterSheetProps) => (
    <div role="dialog" aria-label={`${tool} ${from}`}>
      {children}
      <button onClick={onClose}>close</button>
      <button onClick={() => onSupporter(true)}>arrive</button>
      <button onClick={() => onSupporter(false)}>arrive elsewhere</button>
    </div>
  ),
}));

const goOn = vi.fn();

function Host() {
  const { sheet, open } = useSupporterSheet('designer');
  return (
    <>
      <button onClick={() => open({ from: 'trace', about: 'Where it goes', onSupporter: goOn })}>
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
