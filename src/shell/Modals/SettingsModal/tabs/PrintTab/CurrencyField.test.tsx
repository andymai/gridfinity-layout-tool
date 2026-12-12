import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CurrencyField } from './CurrencyField';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const field = () => screen.getByRole('combobox', { name: 'settings.currency' });
const optionNames = () => screen.getAllByRole('option').map((o) => o.textContent ?? '');

describe('CurrencyField', () => {
  it('shows the region choice with the currency it gives', () => {
    render(<CurrencyField value={null} onChange={vi.fn()} />);
    expect(field()).toHaveValue('settings.currencyAuto');
  });

  it('shows a chosen currency by its name and code', () => {
    render(<CurrencyField value="EUR" onChange={vi.fn()} />);
    expect(field()).toHaveValue('Euro (EUR)');
  });

  it('lists the region choice first, then every currency', () => {
    render(<CurrencyField value="EUR" onChange={vi.fn()} />);
    fireEvent.focus(field());
    const names = optionNames();
    expect(names[0]).toBe('settings.currencyAuto');
    expect(names.length).toBeGreaterThan(150);
  });

  it('finds a currency by its name or its code, with a typed code first', () => {
    render(<CurrencyField value={null} onChange={vi.fn()} />);
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'yen' } });
    expect(optionNames()).toContain('Japanese YenJPY');
    fireEvent.change(field(), { target: { value: 'nok' } });
    expect(optionNames()[0]).toBe('Norwegian KroneNOK');
  });

  it('saves a picked currency, and null for the region choice', () => {
    const onChange = vi.fn();
    render(<CurrencyField value="EUR" onChange={onChange} />);
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'JPY' } });
    fireEvent.click(screen.getByRole('option', { name: 'Japanese YenJPY' }));
    expect(onChange).toHaveBeenLastCalledWith('JPY');
    fireEvent.change(field(), { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('shows the saved choice again when the reader leaves without a pick', () => {
    render(<CurrencyField value="EUR" onChange={vi.fn()} />);
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: 'kro' } });
    fireEvent.blur(field());
    expect(field()).toHaveValue('Euro (EUR)');
  });
});
