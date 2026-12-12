import { describe, expect, it } from 'vitest';
import {
  costCurrency,
  costPerKg,
  currencyNames,
  currencySign,
  formatMoney,
  typicalCostPerKg,
} from './currency';

describe('typicalCostPerKg', () => {
  it('gives a typical price of a 1 kg spool in each currency', () => {
    expect(typicalCostPerKg('USD')).toBe(20);
    expect(typicalCostPerKg('EUR')).toBe(20);
    expect(typicalCostPerKg('GBP')).toBe(17);
    expect(typicalCostPerKg('JPY')).toBe(3200);
    expect(typicalCostPerKg('KRW')).toBe(27_000);
  });

  it('falls back to the US price for a currency that the table lacks', () => {
    expect(typicalCostPerKg('XAU')).toBe(20);
  });

  it('gives whole numbers, as the cost box shows no decimals', () => {
    for (const { code } of currencyNames('en')) {
      expect(Number.isInteger(typicalCostPerKg(code))).toBe(true);
    }
  });
});

describe('costPerKg', () => {
  it('takes a typed price as it is', () => {
    expect(costPerKg({ filamentCostPerKg: 25, currency: 'JPY' }, ['ja-JP'])).toBe(25);
    expect(costPerKg({ filamentCostPerKg: 0, currency: null }, ['ja-JP'])).toBe(0);
  });

  it('reads no price as the typical one of the chosen currency, else of the region', () => {
    expect(costPerKg({ filamentCostPerKg: null, currency: 'JPY' }, ['en-US'])).toBe(3200);
    expect(costPerKg({ filamentCostPerKg: null, currency: null }, ['en-GB'])).toBe(17);
    expect(costPerKg({ filamentCostPerKg: null, currency: null }, [])).toBe(20);
  });
});

describe('costCurrency', () => {
  it('uses the chosen currency over the region', () => {
    expect(costCurrency('JPY', ['de-DE'])).toBe('JPY');
  });

  it('follows the region of the first language that names one', () => {
    expect(costCurrency(null, ['en-GB', 'en-US'])).toBe('GBP');
    expect(costCurrency(null, ['fr-CA'])).toBe('CAD');
    expect(costCurrency(null, ['de-CH'])).toBe('CHF');
    expect(costCurrency(null, ['pt-BR'])).toBe('BRL');
  });

  it('takes the likeliest region of a bare language', () => {
    expect(costCurrency(null, ['de'])).toBe('EUR');
    expect(costCurrency(null, ['ja'])).toBe('JPY');
    expect(costCurrency(null, ['ko'])).toBe('KRW');
    expect(costCurrency(null, ['en'])).toBe('USD');
  });

  it('gives every region of a shared currency that currency', () => {
    expect(costCurrency(null, ['es-EC'])).toBe('USD');
    expect(costCurrency(null, ['fi-AX'])).toBe('EUR');
    expect(costCurrency(null, ['fr-SN'])).toBe('XOF');
  });

  it('skips a tag that is not a language, and falls back to dollars', () => {
    expect(costCurrency(null, ['not a tag', 'sv-SE'])).toBe('SEK');
    expect(costCurrency(null, ['en-001'])).toBe('USD');
    expect(costCurrency(null, [])).toBe('USD');
  });

  it('ignores a saved value that is not a currency code', () => {
    expect(costCurrency('eur', ['de-DE'])).toBe('EUR');
    expect(costCurrency('', ['ja-JP'])).toBe('JPY');
  });
});

describe('formatMoney', () => {
  it('writes dollars with cents, rounded to the cent', () => {
    expect(formatMoney(10, 'USD', 'en')).toBe('$10.00');
    expect(formatMoney(0, 'USD', 'en')).toBe('$0.00');
    expect(formatMoney(1.5, 'USD', 'en')).toBe('$1.50');
    expect(formatMoney(1.999, 'USD', 'en')).toBe('$2.00');
    expect(formatMoney(1.234, 'USD', 'en')).toBe('$1.23');
    expect(formatMoney(1234.56, 'USD', 'en')).toBe('$1,234.56');
  });

  it('writes money as the reader language does', () => {
    expect(formatMoney(1.5, 'EUR', 'de')).toBe('1,50 €');
    expect(formatMoney(1.5, 'EUR', 'en')).toBe('€1.50');
  });

  it('uses the minor unit of the currency', () => {
    expect(formatMoney(30.4, 'JPY', 'ja')).toBe('￥30');
    expect(formatMoney(1.2345, 'KWD', 'en')).toBe('KWD 1.235');
  });
});

describe('currencySign', () => {
  it('gives the short sign, or the code where there is none', () => {
    expect(currencySign('USD', 'en')).toBe('$');
    expect(currencySign('EUR', 'de')).toBe('€');
    expect(currencySign('KWD', 'en')).toBe('KWD');
  });
});

describe('currencyNames', () => {
  it('names each currency by its code where the browser has no DisplayNames', () => {
    const displayNames = Intl.DisplayNames;
    Object.defineProperty(Intl, 'DisplayNames', { value: undefined, configurable: true });
    try {
      const names = currencyNames('de');
      expect(names.find((c) => c.code === 'USD')?.name).toBe('USD');
    } finally {
      Object.defineProperty(Intl, 'DisplayNames', { value: displayNames, configurable: true });
    }
  });

  it('names each currency in the reader language, sorted by name', () => {
    const names = currencyNames('de');
    expect(names.find((c) => c.code === 'USD')?.name).toBe('US-Dollar');
    const sorted = [...names].sort((a, b) => a.name.localeCompare(b.name, 'de'));
    expect(names).toEqual(sorted);
    expect(names.length).toBeGreaterThan(150);
  });
});
