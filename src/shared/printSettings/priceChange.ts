import type { PrintSettings } from './printSettings';

type PriceSettings = Pick<PrintSettings, 'filamentCostPerKg' | 'currency'>;

/**
 * Print settings after a change, with the rules of the price and its currency.
 * `shownCurrency` is the currency that the current price is in, also where the
 * settings leave it to the browser's region.
 *
 * A typed price carries its currency, so a device in another region reads it
 * the same. A currency change drops a typed price, which it would read in the
 * wrong currency, unless the same change sets a price or the currency stays.
 */
export function withPriceRules<T extends PriceSettings>(
  current: T,
  change: Partial<T>,
  shownCurrency: string
): T {
  const next: T = { ...current, ...change };
  const priced = change.filamentCostPerKg !== undefined;
  if (priced && next.filamentCostPerKg !== null) {
    return { ...next, currency: change.currency ?? shownCurrency };
  }
  if (change.currency !== undefined && !priced) {
    const stays = change.currency !== null && change.currency === shownCurrency;
    if (!stays) return { ...next, filamentCostPerKg: null };
  }
  return next;
}
