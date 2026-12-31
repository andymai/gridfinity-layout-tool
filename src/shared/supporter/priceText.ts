import type { Product } from './checkout';

/** A price as the language writes it, with no cents when there are none. */
export function priceText(locale: string, { amount, currency }: Product['price']): string {
  const style = { style: 'currency', currency } as const;
  const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat(
    locale,
    style
  ).resolvedOptions();
  const value = amount / 10 ** digits;
  const whole = Number.isInteger(value) ? { maximumFractionDigits: 0 } : {};
  return new Intl.NumberFormat(locale, { ...style, ...whole }).format(value);
}
