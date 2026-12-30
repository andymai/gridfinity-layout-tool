import { useState } from 'react';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { parseTypedNumber, toMm } from '@/shared/utils/lengthUnit';

interface TypedLength {
  readonly text: string;
  readonly mm: number;
  readonly type: (text: string) => number;
}

/**
 * The state of a text field for a length in the unit of the app. `startMm` is read on mount only.
 * `mm` is the exact length, or NaN while `text` is no number. `type` takes a new text and returns
 * its mm. A change of the unit rewrites `text` and keeps `mm`. The caller checks the range.
 */
export function useTypedLength(startMm: number | null = null): TypedLength {
  const { unit, format, readoutValue } = useMeasureUnit();
  const [mm, setMm] = useState(startMm ?? Number.NaN);
  const [typed, setTyped] = useState({ text: startMm === null ? '' : readoutValue(startMm), unit });
  const asTyped = typed.unit === unit || !Number.isFinite(mm);

  const type = (text: string): number => {
    const next = toMm(parseTypedNumber(text), unit);
    setMm(next);
    setTyped({ text, unit });
    return next;
  };
  return { text: asTyped ? typed.text : format(mm), mm, type };
}
