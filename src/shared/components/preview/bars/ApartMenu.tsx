import { Button, SegmentedControl, Slider } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ApartControl, LoosePart } from './apartControl';

function PartRow({ name, slide, hide }: LoosePart) {
  const t = useTranslation();
  const shown = slide && (slide.unit === '°' ? `${slide.value}°` : `${slide.value} ${slide.unit}`);
  return (
    <div>
      <div className="flex items-center gap-2 text-xs font-medium text-content-secondary">
        <span className="min-w-0 flex-1">{name}</span>
        {slide && !hide?.hidden && <span className="tabular-nums text-content">{shown}</span>}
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
      {slide && !hide?.hidden && (
        <>
          <Slider
            className="-mx-2.5"
            value={slide.value}
            onChange={slide.onChange}
            min={0}
            max={slide.max}
            aria-label={slide.action}
            aria-valuetext={shown}
          />
          <div className="flex justify-between text-label text-content-tertiary">
            <span>{slide.together}</span>
            <span>{slide.apart}</span>
          </div>
        </>
      )}
    </div>
  );
}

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
      {parts.map((part) => (
        <PartRow key={part.id} {...part} />
      ))}
      <p className="text-label font-normal text-content-tertiary">{t('previewBar.viewOnly')}</p>
    </>
  );
}
