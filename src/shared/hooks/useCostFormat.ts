import { useMemo } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useCurrentLocale } from '@/i18n';
import { costCurrency, currencySign, formatMoney } from '@/shared/printSettings/currency';

export interface CostFormat {
  readonly currency: string;
  /** The short sign, such as "$" or "€", for a unit such as "€/kg". */
  readonly sign: string;
  readonly format: (amount: number) => string;
}

/** Costs in the currency of the print settings, as the reader's language writes money. */
export function useCostFormat(): CostFormat {
  const chosen = useSettingsStore((s) => s.settings.printSettings.currency);
  const locale = useCurrentLocale();
  return useMemo(() => {
    const currency = costCurrency(chosen, navigator.languages);
    return {
      currency,
      sign: currencySign(currency, locale),
      format: (amount: number) => formatMoney(amount, currency, locale),
    };
  }, [chosen, locale]);
}
