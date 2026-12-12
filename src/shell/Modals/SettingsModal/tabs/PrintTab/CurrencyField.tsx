import { useMemo, useState } from 'react';
import { Combobox } from '@/design-system';
import type { ComboboxOption } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { costCurrency, currencyNames } from '@/shared/printSettings/currency';

const AUTO = 'auto';

interface CurrencyFieldProps {
  /** The chosen currency code, or null for the currency of the browser's region. */
  readonly value: string | null;
  readonly onChange: (currency: string | null) => void;
}

export function CurrencyField({ value, onChange }: CurrencyFieldProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  // Null while the reader is not typing: the field then shows the current choice.
  const [query, setQuery] = useState<string | null>(null);

  const currencies = useMemo(() => currencyNames(locale), [locale]);
  const regional = costCurrency(null, navigator.languages);
  const autoLabel = t('settings.currencyAuto', { code: regional });
  const nameOf = (code: string) => currencies.find((c) => c.code === code)?.name ?? code;
  const shown = value === null ? autoLabel : `${nameOf(value)} (${value})`;

  const options = useMemo<ComboboxOption[]>(() => {
    const all = [
      { value: AUTO, label: autoLabel },
      ...currencies.map((c) => ({ value: c.code, label: c.name, hint: c.code })),
    ];
    const typed = query?.trim().toLowerCase() ?? '';
    if (typed === '') return all;
    const hits = all.filter(
      (o) => o.label.toLowerCase().includes(typed) || o.value.toLowerCase().startsWith(typed)
    );
    // A typed code goes to the top, so its Enter does not need a scroll.
    return [
      ...hits.filter((o) => o.value.toLowerCase() === typed),
      ...hits.filter((o) => o.value.toLowerCase() !== typed),
    ];
  }, [autoLabel, currencies, query]);

  return (
    <div
      className="w-56"
      onFocus={(e) => {
        if (e.target instanceof HTMLInputElement) e.target.select();
      }}
      onBlur={() => setQuery(null)}
    >
      <Combobox
        size="sm"
        aria-label={t('settings.currency')}
        value={query ?? shown}
        onChange={setQuery}
        onCommit={(next) => {
          onChange(next === AUTO ? null : next);
          setQuery(null);
        }}
        options={options}
        enableInlineGhost={false}
        openOnFocus
      />
    </div>
  );
}
