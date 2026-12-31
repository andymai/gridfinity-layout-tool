import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetAllStores } from '@/test/testUtils';
import { useCheckout } from '../../checkout';
import type { Product } from '../../checkout';
import { SupporterChoices } from './SupporterChoices';

const PRODUCTS: readonly Product[] = [
  { id: 'pass7', days: 7, price: { amount: 700, currency: 'usd' } },
  { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } },
  { id: 'pass90', days: 90, price: { amount: 4250, currency: 'usd' } },
];

function Choices({ locked = false }: { readonly locked?: boolean }) {
  const { choice } = useCheckout();
  return <SupporterChoices products={PRODUCTS} choice={choice} locked={locked} />;
}
const radio = (name: RegExp) => screen.getByRole('radio', { name });

beforeEach(() => {
  resetAllStores();
  useCheckout.setState(useCheckout.getInitialState(), true);
});

describe('SupporterChoices', () => {
  it('names the days, the price of the server and what each one gives', () => {
    render(<Choices />);
    expect(screen.getByRole('radiogroup', { name: 'How long' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((item) => item.textContent)).toEqual([
      '7 days$7A week of AI traces and questions',
      '30 days$21A month of AI traces and questionsUsual choice',
      '90 days$42.50Three months of AI traces and questions',
    ]);
    expect(radio(/30 days/)).toBeChecked();
  });

  it.each([
    ['ArrowRight', /90 days/],
    ['ArrowDown', /90 days/],
    ['ArrowLeft', /7 days/],
    ['ArrowUp', /7 days/],
    ['End', /90 days/],
    ['Home', /7 days/],
  ])('moves the choice and the focus with %s', (key, name) => {
    render(<Choices />);
    const usual = radio(/30 days/);
    usual.focus();
    fireEvent.keyDown(usual, { key });
    expect(radio(name)).toBeChecked();
    expect(radio(name)).toHaveFocus();
    expect(screen.getAllByRole('radio').filter((item) => item.tabIndex === 0)).toHaveLength(1);
  });

  it('goes around at the ends', () => {
    render(<Choices />);
    fireEvent.click(radio(/90 days/));
    fireEvent.keyDown(radio(/90 days/), { key: 'ArrowRight' });
    expect(radio(/7 days/)).toBeChecked();
  });

  it.each(['altKey', 'ctrlKey', 'metaKey'])('leaves an arrow with %s to the browser', (held) => {
    render(<Choices />);
    const usual = radio(/30 days/);
    // True: nothing took the key.
    expect(fireEvent.keyDown(usual, { key: 'ArrowLeft', [held]: true })).toBe(true);
    expect(usual).toBeChecked();
  });

  it('keeps the choice and the focus while it is locked', () => {
    render(<Choices locked />);
    const usual = radio(/30 days/);
    usual.focus();
    fireEvent.keyDown(usual, { key: 'ArrowRight' });
    expect(usual).toBeChecked();
    expect(usual).toHaveFocus();
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-disabled', 'true');
  });

  it('holds the place of the choices with nothing to press or to read out', () => {
    const { container } = render(
      <SupporterChoices products={null} choice="pass30" locked={false} />
    );
    expect(screen.queryByRole('radio')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    // Each card is as high as it will be, so its own text and a price of the usual length hold the place.
    expect(
      [...(container.firstElementChild?.children ?? [])].map((card) => card.textContent)
    ).toEqual([
      '00 days$42A week of AI traces and questions',
      '00 days$42A month of AI traces and questions',
      '00 days$42Three months of AI traces and questions',
    ]);
  });
});
