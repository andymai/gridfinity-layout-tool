import { useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, Input, SegmentedControl } from '@/design-system';
import { useLayoutStore } from '@/core/store';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { CONSTRAINTS } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import { useTranslation } from '@/i18n';
import { UNIT_SYMBOL_KEYS, setMeasureUnit, useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { fitsDrawer, tightestFit } from '@/shared/utils/drawerFit';
import { LENGTH_UNITS, parseTypedNumber, toMm } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

export interface DrawerSizeCardProps {
  /** `heightMm` is undefined when the height is left empty. */
  onSet: (widthMm: number, depthMm: number, heightMm?: number) => void;
  onSkip: () => void;
}

function inRange(mm: number): boolean {
  return mm >= CONSTRAINTS.MEASURED_MM_MIN && mm <= CONSTRAINTS.MEASURED_MM_MAX;
}

export function DrawerSizeCard({ onSet, onSkip }: DrawerSizeCardProps) {
  const t = useTranslation();
  const { unit, symbol, format, withUnit } = useMeasureUnit();
  const { gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((state) => ({
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );
  const halfGridMode = useHalfGridModeStore((state) => state.halfGridMode);
  const titleId = useId();
  const [widthText, setWidthText] = useState('');
  const [depthText, setDepthText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [noFit, setNoFit] = useState(false);

  const widthMm = toMm(parseTypedNumber(widthText), unit);
  const depthMm = toMm(parseTypedNumber(depthText), unit);
  const heightMm = toMm(parseTypedNumber(heightText), unit);
  const hasHeight = heightText.trim() !== '';
  const valid = inRange(widthMm) && inRange(depthMm) && (!hasHeight || inRange(heightMm));

  // The typed numbers stay as they are: someone who changes the unit here is
  // naming the one they measured in, not asking for a conversion.
  const handleUnitChange = (next: LengthUnit) => {
    setMeasureUnit(next);
    setNoFit(false);
  };

  const handleSubmit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!valid) return;
    const fit = tightestFit(
      { width: widthMm, depth: depthMm },
      gridUnitMm,
      gridUnitMmY,
      halfGridMode
    );
    if (!fitsDrawer(fit)) {
      setNoFit(true);
      return;
    }
    onSet(widthMm, depthMm, hasHeight ? heightMm : undefined);
  };

  const renderField = (
    label: string,
    text: string,
    mm: number,
    setText: (text: string) => void,
    placeholder?: string
  ) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-xs text-content-secondary">{label}</span>
      <Input
        aria-label={withUnit(label)}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        className="placeholder:text-xs"
        error={text.trim() !== '' && !inRange(mm)}
        onChange={(event) => {
          setText(event.target.value);
          setNoFit(false);
        }}
      />
    </label>
  );

  return (
    <form
      aria-labelledby={titleId}
      onSubmit={handleSubmit}
      className="pointer-events-auto w-full max-w-xs mx-4 p-4 rounded-xl bg-surface border border-stroke-subtle shadow-lg space-y-3 text-left"
    >
      <div>
        <h2 id={titleId} className="text-sm font-medium text-content">
          {t('drawerSizePrompt.title')}
        </h2>
        <p className="text-xs text-content-secondary">{t('drawerSizePrompt.help')}</p>
      </div>
      <div className="flex gap-2">
        {renderField(t('common.width'), widthText, widthMm, setWidthText)}
        {renderField(t('common.depth'), depthText, depthMm, setDepthText)}
      </div>
      <div className="flex gap-2">
        {renderField(
          t('common.height'),
          heightText,
          heightMm,
          setHeightText,
          t('drawerSizePrompt.optional')
        )}
        <div className="flex min-w-[calc(50%-0.25rem)] flex-none flex-col gap-1">
          <span className="text-xs text-content-secondary" aria-hidden="true">
            {t('settings.measureUnit')}
          </span>
          <SegmentedControl
            className="my-auto self-start"
            options={LENGTH_UNITS.map((value) => ({ value, label: t(UNIT_SYMBOL_KEYS[value]) }))}
            value={unit}
            onChange={handleUnitChange}
            aria-label={t('settings.measureUnit')}
          />
        </div>
      </div>
      {noFit && (
        <p className="text-micro text-warning tabular-nums" role="status">
          {t('drawerDims.noFit', {
            unit: symbol,
            width: format(CONSTRAINTS.GRID_MIN * gridUnitMm),
            depth: format(CONSTRAINTS.GRID_MIN * gridUnitMmY),
          })}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onSkip}>
          {t('drawerSizePrompt.skip')}
        </Button>
        <Button type="submit" variant="primary" disabled={!valid}>
          {t('drawerSizePrompt.set')}
        </Button>
      </div>
    </form>
  );
}
