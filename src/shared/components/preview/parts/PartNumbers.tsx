import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Button, Stepper } from '@/design-system';
import { LockIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks/useResponsive';

interface NumberName {
  /** With the unit. */
  readonly label: string;
  readonly mm: number;
}

interface LockedNumber extends NumberName {
  readonly lockedBecause: string;
}

interface OpenNumber extends NumberName {
  readonly minMm: number;
  readonly maxMm: number;
  readonly stepMm: number;
  /** Where - and + go from `mm`. Without it, to the next multiple of `stepMm`. */
  readonly stepped?: (by: number) => number;
  /** Returns why the design can't take the size, or null once it has it. */
  readonly set: (mm: number) => string | null;
}

export type PartNumber = LockedNumber | OpenNumber;

const DECIMALS = 2;
const ROUNDING = 1e-6;

const nextMultiple = (mm: number, stepMm: number, by: number): number =>
  by > 0
    ? (Math.floor(mm / stepMm + ROUNDING) + 1) * stepMm
    : (Math.ceil(mm / stepMm - ROUNDING) - 1) * stepMm;

/** A press on the 3D view selects before it takes the focus from a field, on touch screens. */
function useCommitOnPress(own: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onPress = ({ target }: PointerEvent): void => {
      const field = document.activeElement;
      if (field === target || !(field instanceof HTMLInputElement)) return;
      if (own.current?.contains(field)) field.blur();
    };
    window.addEventListener('pointerdown', onPress, { capture: true });
    return () => window.removeEventListener('pointerdown', onPress, { capture: true });
  }, [own]);
}

/** The sizes of the selected part that can be typed. */
export function PartNumbers({ numbers }: { readonly numbers: readonly PartNumber[] }) {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();
  const own = useRef<HTMLDivElement>(null);
  const noteId = useId();
  const [asked, setAsked] = useState<{
    readonly label: string;
    readonly refusal: string | null;
  } | null>(null);
  // A size that comes out as it was leaves the typed one in the field without this.
  const [entries, setEntries] = useState(0);
  useCommitOnPress(own);

  const about = numbers.find(({ label }) => label === asked?.label);
  const note = about && 'lockedBecause' in about ? about.lockedBecause : asked?.refusal;

  const enter = (number: OpenNumber, mm: number): void => {
    const { label, minMm, maxMm } = number;
    const refusal = number.set(Math.min(maxMm, Math.max(minMm, mm)));
    setAsked(refusal === null ? null : { label, refusal });
    setEntries((count) => count + 1);
  };

  return (
    <div ref={own} className="px-2 pb-1 pt-0.5">
      <div className="flex flex-wrap gap-x-4 gap-y-1 pointer-coarse:gap-x-3">
        {numbers.map((number) => {
          const { label, mm } = number;
          const value = String(Number(mm.toFixed(DECIMALS)));
          return (
            <div
              key={label}
              className="flex items-center gap-2 pointer-coarse:flex-col pointer-coarse:items-start pointer-coarse:gap-0.5"
            >
              <span aria-hidden="true" className="text-label text-content-secondary">
                {label}
              </span>
              {'lockedBecause' in number ? (
                <Button
                  variant="ghost"
                  size="sm"
                  touchTarget={false}
                  aria-label={`${label}: ${value}`}
                  aria-expanded={asked?.label === label}
                  aria-controls={asked?.label === label ? noteId : undefined}
                  title={number.lockedBecause}
                  className="h-6 gap-1.5 rounded-md px-2 text-xs font-normal tabular-nums text-content-secondary pointer-coarse:h-12 pointer-coarse:text-base"
                  leftIcon={<LockIcon size="xs" />}
                  onClick={() => setAsked(asked?.label === label ? null : { label, refusal: null })}
                >
                  {value}
                </Button>
              ) : (
                <Stepper
                  size={isTouchDevice ? 'lg' : 'sm'}
                  className={isTouchDevice ? 'w-[150px]' : 'w-[88px]'}
                  value={mm}
                  min={number.minMm}
                  max={number.maxMm}
                  step={number.stepMm}
                  inputDecimals={DECIMALS}
                  syncKey={entries}
                  onChange={(typed) => enter(number, typed)}
                  onStep={(by) =>
                    enter(number, number.stepped?.(by) ?? nextMultiple(mm, number.stepMm, by))
                  }
                  aria-label={label}
                  decreaseLabel={t('common.decreaseAria', { what: label })}
                  increaseLabel={t('common.increaseAria', { what: label })}
                />
              )}
            </div>
          );
        })}
      </div>
      {note && (
        // It takes the width that the bar has without it.
        <p
          id={noteId}
          role="status"
          className="mt-1 w-0 min-w-full text-label leading-relaxed text-content-secondary"
        >
          {note}
        </p>
      )}
    </div>
  );
}
