import { describe, expect, it } from 'vitest';
import { withPriceRules } from './priceChange';

interface Settings {
  readonly filamentCostPerKg: number | null;
  readonly currency: string | null;
  readonly infillPercent: number;
}

const typed: Settings = { filamentCostPerKg: 25, currency: 'EUR', infillPercent: 15 };
const regional: Settings = { filamentCostPerKg: 25, currency: null, infillPercent: 15 };

describe('withPriceRules', () => {
  it('gives a typed price the shown currency', () => {
    expect(withPriceRules(regional, { filamentCostPerKg: 31 }, 'EUR')).toEqual({
      filamentCostPerKg: 31,
      currency: 'EUR',
      infillPercent: 15,
    });
  });

  it('gives a typed price the currency of the same change', () => {
    expect(withPriceRules(typed, { filamentCostPerKg: 22, currency: 'GBP' }, 'EUR')).toEqual({
      filamentCostPerKg: 22,
      currency: 'GBP',
      infillPercent: 15,
    });
  });

  it('drops a typed price when the currency changes alone', () => {
    expect(withPriceRules(typed, { currency: 'JPY' }, 'EUR')).toMatchObject({
      filamentCostPerKg: null,
      currency: 'JPY',
    });
  });

  it('drops a typed price when the currency goes back to the region', () => {
    expect(withPriceRules(typed, { currency: null }, 'EUR')).toMatchObject({
      filamentCostPerKg: null,
      currency: null,
    });
  });

  it('keeps a typed price when the picked currency is the one it is in', () => {
    expect(withPriceRules(regional, { currency: 'EUR' }, 'EUR')).toMatchObject({
      filamentCostPerKg: 25,
      currency: 'EUR',
    });
  });

  it('keeps the currency of a typical price', () => {
    expect(withPriceRules(typed, { filamentCostPerKg: null }, 'EUR')).toMatchObject({
      filamentCostPerKg: null,
      currency: 'EUR',
    });
  });

  it('leaves price and currency alone when another field changes', () => {
    expect(withPriceRules(regional, { infillPercent: 20 }, 'EUR')).toEqual({
      ...regional,
      infillPercent: 20,
    });
  });
});
