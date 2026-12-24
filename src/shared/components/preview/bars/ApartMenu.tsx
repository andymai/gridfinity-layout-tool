import { SegmentedControl, Slider } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ApartControl } from './apartControl';

export function ApartMenu({ apart: { pieces, parts } }: { readonly apart: ApartControl }) {
  const t = useTranslation();
  return (
    <>
      {pieces && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-content-secondary">
            {t('previewBar.pieces')}
          </span>
          <SegmentedControl
            aria-label={t('previewBar.pieces')}
            value={pieces.apart ? 'apart' : 'together'}
            onChange={(value) => pieces.onChange(value === 'apart')}
            options={[
              { value: 'together', label: t('previewBar.together') },
              { value: 'apart', label: t('previewBar.apart') },
            ]}
          />
        </div>
      )}
      {parts.map(({ id, name, value, max, unit, together, apart, action, onChange }) => {
        const shown = unit === '°' ? `${value}°` : `${value} ${unit}`;
        return (
          <div key={id}>
            <div className="flex justify-between text-xs font-medium text-content-secondary">
              <span>{name}</span>
              <span className="tabular-nums text-content">{shown}</span>
            </div>
            <Slider
              className="-mx-2.5"
              value={value}
              onChange={onChange}
              min={0}
              max={max}
              aria-label={action}
              aria-valuetext={shown}
            />
            <div className="flex justify-between text-label text-content-tertiary">
              <span>{together}</span>
              <span>{apart}</span>
            </div>
          </div>
        );
      })}
      <p className="text-label font-normal text-content-tertiary">{t('previewBar.viewOnly')}</p>
    </>
  );
}
