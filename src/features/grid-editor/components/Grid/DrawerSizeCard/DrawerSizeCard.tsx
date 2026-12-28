import { useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, Input } from '@/design-system';
import { useLayoutStore } from '@/core/store';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { CONSTRAINTS } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { fitsDrawer, tightestFit } from '@/shared/utils/drawerFit';
import { parseTypedNumber, toMm } from '@/shared/utils/lengthUnit';

export interface DrawerSizeCardProps {
  onSet: (widthMm: number, depthMm: number) => void;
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
  const [noFit, setNoFit] = useState(false);

  const widthMm = toMm(parseTypedNumber(widthText), unit);
  const depthMm = toMm(parseTypedNumber(depthText), unit);
  const valid = inRange(widthMm) && inRange(depthMm);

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
    onSet(widthMm, depthMm);
  };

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
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: t('drawerDims.widthLabel'), text: widthText, mm: widthMm, set: setWidthText },
          { label: t('drawerDims.depthLabel'), text: depthText, mm: depthMm, set: setDepthText },
        ].map((field) => (
          <label key={field.label} className="flex flex-col gap-1">
            <span className="text-xs text-content-secondary">{field.label}</span>
            <Input
              aria-label={withUnit(field.label)}
              inputMode="decimal"
              value={field.text}
              error={field.text.trim() !== '' && !inRange(field.mm)}
              rightIcon={
                <span className="pr-3 text-xs text-content-tertiary" aria-hidden="true">
                  {symbol}
                </span>
              }
              onChange={(event) => {
                field.set(event.target.value);
                setNoFit(false);
              }}
            />
          </label>
        ))}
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
