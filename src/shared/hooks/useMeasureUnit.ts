import { useCallback } from 'react';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { formatLength, formatReadout } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

export const UNIT_SYMBOL_KEYS = {
  mm: 'units.symbol.mm',
  cm: 'units.symbol.cm',
  in: 'units.symbol.in',
} as const satisfies Record<LengthUnit, string>;

interface MeasureUnit {
  readonly unit: LengthUnit;
  /** The unit's symbol in the user's language. */
  readonly symbol: string;
  /** A length in mm, as a number in the unit with no symbol. */
  readonly format: (mm: number) => string;
  /** A field label with the symbol after it: "Drawer height (cm)". */
  readonly withUnit: (label: string) => string;
  /** A size in mm as a number in the unit, rounded for reading, with no symbol. */
  readonly readoutValue: (mm: number) => string;
  /** Sizes in mm as one readout in the unit: "8.11 × 8.11 × 1.4 cm". */
  readonly readout: (...mm: readonly number[]) => string;
  /**
   * The same sizes in mm, for a tooltip beside a readout in another unit, since
   * the inputs stay in mm; undefined while the unit is mm.
   */
  readonly mmTitle: (...mm: readonly number[]) => string | undefined;
}

export function setMeasureUnit(unit: LengthUnit): void {
  useSettingsStore.getState().updateSettings({ measureUnit: unit });
}

/** The unit the user measures drawer and baseplate sizes in. */
export function useMeasureUnit(): MeasureUnit {
  const unit = useSettingsStore((state) => state.settings.measureUnit);
  const t = useTranslation();
  const symbol = t(UNIT_SYMBOL_KEYS[unit]);
  const format = useCallback((mm: number) => formatLength(mm, unit), [unit]);
  const withUnit = (label: string): string =>
    t('common.labelWithUnit', { label: label, unit: symbol });
  const mmSymbol = t(UNIT_SYMBOL_KEYS.mm);
  const readoutValue = useCallback((mm: number): string => formatReadout(mm, unit), [unit]);
  const readout = useCallback(
    (...mm: readonly number[]): string =>
      `${mm.map((value) => formatReadout(value, unit)).join(' × ')} ${symbol}`,
    [unit, symbol]
  );
  const mmTitle = useCallback(
    (...mm: readonly number[]): string | undefined =>
      unit === 'mm'
        ? undefined
        : `${mm.map((value) => formatReadout(value, 'mm')).join(' × ')} ${mmSymbol}`,
    [unit, mmSymbol]
  );
  return { unit, symbol, format, withUnit, readoutValue, readout, mmTitle };
}
