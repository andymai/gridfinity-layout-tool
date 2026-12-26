export type LengthUnit = 'mm' | 'cm' | 'in';

export const LENGTH_UNITS: readonly LengthUnit[] = ['mm', 'cm', 'in'];

const MM_PER_UNIT: Readonly<Record<LengthUnit, number>> = { mm: 1, cm: 10, in: 25.4 };

/** Readout precision; fine enough that any overflow past 0.05 mm shows as nonzero. */
export const LENGTH_DECIMALS: Readonly<Record<LengthUnit, number>> = { mm: 2, cm: 2, in: 3 };

/** Precision for a size the reader only reads, to about a tenth of a millimetre in each unit. */
const READOUT_DECIMALS: Readonly<Record<LengthUnit, number>> = { mm: 1, cm: 2, in: 2 };

/** A length for reading, rounded to a tenth of a millimetre or so, with no unit suffix. */
export function formatReadout(mm: number, unit: LengthUnit): string {
  return formatLength(mm, unit, READOUT_DECIMALS[unit]);
}

export function isLengthUnit(value: unknown): value is LengthUnit {
  return value === 'mm' || value === 'cm' || value === 'in';
}

/** A typed number with a decimal point or a decimal comma, or NaN. */
export function parseTypedNumber(text: string): number {
  const typed = text.trim();
  return typed === '' ? Number.NaN : Number(typed.replace(',', '.'));
}

export function toMm(value: number, unit: LengthUnit): number {
  return value * MM_PER_UNIT[unit];
}

export function fromMm(mm: number, unit: LengthUnit): number {
  return mm / MM_PER_UNIT[unit];
}

/** A length in `unit`, rounded to `decimals` with no trailing zeros and no unit suffix. */
export function formatLength(
  mm: number,
  unit: LengthUnit,
  decimals: number = LENGTH_DECIMALS[unit]
): string {
  const factor = 10 ** decimals;
  return String(Math.round(fromMm(mm, unit) * factor) / factor);
}
