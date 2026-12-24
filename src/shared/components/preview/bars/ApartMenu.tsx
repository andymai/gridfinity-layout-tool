import { Button, SegmentedControl, Slider } from '@/design-system';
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
      {parts.map(({ id, name, value, max, unit, together, apart, action, onChange, hide }) => {
        const shown = unit === '°' ? `${value}°` : `${value} ${unit}`;
        return (
          <div key={id}>
            <div className="flex items-center gap-2 text-xs font-medium text-content-secondary">
              <span className="min-w-0 flex-1">{name}</span>
              {!hide?.hidden && <span className="tabular-nums text-content">{shown}</span>}
              {hide && (
                <Button
                  variant="secondary"
                  size="sm"
                  touchTarget={false}
                  className="h-6 shrink-0 px-2 text-label pointer-coarse:min-h-[44px] pointer-coarse:px-3"
                  aria-label={`${name}: ${t(hide.hidden ? 'previewBar.show' : 'previewBar.hide')}`}
                  onClick={() => hide.onChange(!hide.hidden)}
                >
                  {t(hide.hidden ? 'previewBar.show' : 'previewBar.hide')}
                </Button>
              )}
            </div>
            {!hide?.hidden && (
              <>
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
              </>
            )}
          </div>
        );
      })}
      <p className="text-label font-normal text-content-tertiary">{t('previewBar.viewOnly')}</p>
    </>
  );
}
