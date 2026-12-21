import { NumberField } from '@/design-system';
import { snapToHalf } from '@/core/constants';
import { useTranslation } from '@/i18n';
import type { Translations } from '@/i18n';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import type { SizeRange, SizeRanges } from '@/features/bin-designer/batchExport/sizeSet';

type Axis = keyof SizeRanges;

const AXES: readonly { readonly axis: Axis; readonly label: keyof Translations }[] = [
  { axis: 'width', label: 'common.width' },
  { axis: 'depth', label: 'common.depth' },
  { axis: 'height', label: 'common.height' },
];

const { MIN_DIMENSION, MAX_DIMENSION, MAX_HEIGHT, DIMENSION_STEP } = DESIGNER_CONSTRAINTS;
const MIN_HEIGHT_STEP = 0.01;

/** The end that the maker did not touch gives way, so a range never runs backwards. */
function withEnd(range: SizeRange, end: 'from' | 'to', value: number): SizeRange {
  return end === 'from'
    ? { ...range, from: value, to: Math.max(range.to, value) }
    : { ...range, to: value, from: Math.min(range.from, value) };
}

interface SizeRangeFieldsProps {
  readonly ranges: SizeRanges;
  readonly minHeight: number;
  /** The design has no wall, so it has one height. */
  readonly flat: boolean;
  readonly disabled: boolean;
  readonly onChange: (ranges: SizeRanges) => void;
}

export function SizeRangeFields({
  ranges,
  minHeight,
  flat,
  disabled,
  onChange,
}: SizeRangeFieldsProps) {
  const t = useTranslation();
  return (
    <div className="flex flex-col gap-1.5">
      {AXES.filter(({ axis }) => !flat || axis !== 'height').map(({ axis, label }) => {
        const range = ranges[axis];
        const tall = axis === 'height';
        const snap = tall ? (value: number) => value : snapToHalf;
        const limits = {
          min: tall ? minHeight : MIN_DIMENSION,
          max: tall ? MAX_HEIGHT : MAX_DIMENSION,
          step: tall ? 1 : DIMENSION_STEP,
        };
        const write = (next: SizeRange): void => onChange({ ...ranges, [axis]: next });
        return (
          <div
            key={axis}
            role="group"
            aria-label={t(label)}
            className="grid grid-cols-[4rem_repeat(3,minmax(0,1fr))] items-center gap-x-1.5"
          >
            <span className="truncate text-xs font-medium text-content-secondary">{t(label)}</span>
            <NumberField
              label={t('binDesigner.sizeSet.from')}
              value={range.from}
              onChange={(value) => write(withEnd(range, 'from', snap(value)))}
              disabled={disabled}
              {...limits}
            />
            <NumberField
              label={t('binDesigner.sizeSet.to')}
              value={range.to}
              onChange={(value) => write(withEnd(range, 'to', snap(value)))}
              disabled={disabled}
              {...limits}
            />
            <NumberField
              label={t('binDesigner.sizeSet.step')}
              value={range.step}
              onChange={(value) => write({ ...range, step: snap(value) })}
              disabled={disabled}
              {...limits}
              min={tall ? MIN_HEIGHT_STEP : DIMENSION_STEP}
            />
          </div>
        );
      })}
    </div>
  );
}
