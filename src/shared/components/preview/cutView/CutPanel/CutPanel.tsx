import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton, Kbd, SegmentedControl, Slider, SliderInput } from '@/design-system';
import { useTranslation } from '@/i18n';
import { DeferredNumberInput } from '@/shared/components/DeferredNumberInput';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { IconOtherHalf } from '../../previewIcons';
import type { CutAxis, CutPlacement } from '../cutPlacement';
import type { ResolvedCut } from '../useCut';

const DIRECTION_KEYS = {
  y: 'workshop.view.front',
  x: 'workshop.view.side',
  z: 'workshop.view.top',
} as const satisfies Record<CutAxis, string>;

const DIRECTIONS: readonly CutAxis[] = ['y', 'x', 'z'];
const STEP_MM = 0.1;

interface CutPanelProps {
  readonly cut: ResolvedCut;
  readonly onChange: (placement: CutPlacement) => void;
  readonly onTurnOff: () => void;
  readonly onDone: () => void;
  /** Two rows, for a phone's preview, which the full panel would cover. */
  readonly compact?: boolean;
  readonly shortcut?: string;
  /** False for a key that a canvas or an editor over this one acts on. */
  readonly ownsKey?: (e: KeyboardEvent) => boolean;
}

/**
 * The settings of the cut. It stays open while the view is turned, so unlike a
 * popover it closes only on Done or Escape.
 */
export function CutPanel({
  cut,
  onChange,
  onTurnOff,
  onDone,
  compact = false,
  shortcut,
  ownsKey,
}: CutPanelProps) {
  const t = useTranslation();
  const { placement, range, centerMm } = cut;
  const offsetMm = Number(cut.offsetMm.toFixed(1));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || isTextEntryTarget(e.target)) return;
      if (ownsKey?.(e) === false) return;
      e.preventDefault();
      onDone();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ownsKey, onDone]);

  const move = (mm: number): void => onChange({ ...placement, offsetMm: mm });
  const flip = (): void => onChange({ ...placement, flipped: !placement.flipped });

  const direction = (
    <SegmentedControl
      aria-label={t('previewCut.direction')}
      fullWidth
      options={DIRECTIONS.map((axis) => ({ value: axis, label: t(DIRECTION_KEYS[axis]) }))}
      value={placement.axis}
      onChange={(axis) => onChange({ ...placement, axis, offsetMm: null })}
    />
  );

  if (compact) {
    return (
      <Frame className="space-y-1.5 p-1.5">
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="h-9 px-2" onClick={onTurnOff}>
            {t('previewCut.turnOff')}
          </Button>
          <div className="min-w-0 flex-1">{direction}</div>
          <Button size="sm" variant="ghost" className="h-9 px-2" onClick={onDone}>
            {t('common.done')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <IconButton
            variant="ghost"
            className="h-9 w-9"
            onClick={flip}
            aria-label={t('previewCut.otherHalf')}
          >
            <IconOtherHalf />
          </IconButton>
          <Slider
            className="flex-1"
            value={offsetMm}
            onChange={move}
            min={range.min}
            max={range.max}
            step={STEP_MM}
            aria-label={t('previewCut.position')}
          />
          <DeferredNumberInput
            value={offsetMm}
            onChange={move}
            min={range.min}
            max={range.max}
            step={STEP_MM}
            aria-label={t('previewCut.position')}
            className="h-9 w-16 rounded-md border border-stroke bg-surface px-2 text-right text-content"
          />
          <span className="pr-1.5 text-label text-content-tertiary">{t('units.symbol.mm')}</span>
        </div>
      </Frame>
    );
  }

  return (
    <Frame className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold">{t('previewCut.title')}</h2>
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </div>
      {direction}
      <SliderInput
        label={t('previewCut.position')}
        value={offsetMm}
        onChange={move}
        min={range.min}
        max={range.max}
        step={STEP_MM}
        unit={t('units.symbol.mm')}
      />
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          className="h-7 px-2.5"
          disabled={Math.abs(offsetMm - centerMm) < STEP_MM / 2}
          onClick={() => move(centerMm)}
        >
          {t('previewCut.center')}
        </Button>
        <Button size="sm" className="h-7 flex-1 whitespace-nowrap" onClick={flip}>
          <IconOtherHalf />
          {t('previewCut.otherHalf')}
        </Button>
      </div>
      <div className="-mx-3 -mb-3 flex justify-between border-t border-stroke-subtle px-1.5 py-1.5">
        <Button size="sm" variant="ghost" className="h-7" onClick={onTurnOff}>
          {t('previewCut.turnOff')}
        </Button>
        <Button size="sm" variant="ghost" className="h-7" onClick={onDone}>
          {t('common.done')}
        </Button>
      </div>
    </Frame>
  );
}

function Frame({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  const t = useTranslation();
  return (
    <section
      aria-label={t('previewCut.title')}
      data-at-right=""
      className={`rounded-lg border border-stroke-subtle bg-surface-elevated text-content shadow-xl ${className}`}
    >
      {children}
    </section>
  );
}
