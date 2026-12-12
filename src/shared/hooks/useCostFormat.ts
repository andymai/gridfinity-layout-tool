import { useMemo } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useCurrentLocale } from '@/i18n';
import {
  browserLanguages,
  costCurrency,
  currencySign,
  formatMoney,
  typicalCostPerKg,
} from '@/shared/printSettings/currency';

export interface CostFormat {
  readonly currency: string;
  /** The price of a kilogram: the reader's own, else the typical one of the currency. */
  readonly perKg: number;
  /** The short sign, such as "$" or "€", for a unit such as "€/kg". */
  readonly sign: string;
  readonly format: (amount: number) => string;
}

/** Costs in the currency of the print settings, as the reader's language writes money. */
export function useCostFormat(): CostFormat {
  const chosen = useSettingsStore((s) => s.settings.printSettings.currency);
  const typed = useSettingsStore((s) => s.settings.printSettings.filamentCostPerKg);
  const locale = useCurrentLocale();
  return useMemo(() => {
    const currency = costCurrency(chosen, browserLanguages());
    return {
      currency,
      perKg: typed ?? typicalCostPerKg(currency),
      sign: currencySign(currency, locale),
      format: (amount: number) => formatMoney(amount, currency, locale),
    };
  }, [chosen, typed, locale]);
}
