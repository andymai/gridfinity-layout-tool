import { describe, expect, it } from 'vitest';
import { priceText } from './priceText';

describe('priceText', () => {
  it.each([
    ['en', 2100, 'usd', '$21'],
    ['en', 2150, 'usd', '$21.50'],
    ['en', 2100, 'jpy', '¥2,100'],
    ['de', 2100, 'usd', '21 $'],
  ])('in %s writes %i of %s as %s', (locale, amount, currency, text) => {
    expect(priceText(locale, { amount, currency }).replace(/\s/gu, ' ')).toBe(text);
  });
});
