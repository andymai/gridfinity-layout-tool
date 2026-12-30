import { useEffect, useId, useMemo } from 'react';
import { Input } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useTypedLength } from '@/shared/hooks/useTypedLength';
import { scaleTargetMm, type ParsedScan } from './scanIngest';

interface ScanScaleFieldProps {
  readonly svg: string;
  readonly parsed: ParsedScan;
  readonly targetText: string;
  readonly onChange: (text: string) => void;
}

/**
 * A pixel scan's outline with the one real measurement it needs before it can
 * become a cutout, and the size that measurement gives.
 */
export function ScanScaleField({ svg, parsed, targetText, onChange }: ScanScaleFieldProps) {
  const t = useTranslation();
  const { readoutValue, symbol, mmTitle } = useMeasureUnit();
  const fieldId = useId();
  // A Blob URL rather than a data: URL, which would re-encode a possibly
  // multi-MB SVG into a string on every render.
  const previewUrl = useMemo(
    () => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })),
    [svg]
  );
  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl]);

  const targetMm = scaleTargetMm(targetText);
  const { text, type } = useTypedLength(targetMm);
  const factor = targetMm === null ? 1 : targetMm / parsed.sized.longest;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-center rounded-md border border-stroke-subtle bg-surface-elevated p-3">
        <img
          src={previewUrl}
          alt={t('binDesigner.cutouts.scanImport.previewAlt')}
          className="max-h-48 w-auto"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId} className="text-sm font-medium text-content">
          {t(
            parsed.sizedByLongest
              ? 'binDesigner.cutouts.scanImport.scaleLabelLongest'
              : 'binDesigner.cutouts.scanImport.scaleLabel',
            { unit: symbol }
          )}
        </label>
        <Input
          id={fieldId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          error={text !== '' && targetMm === null}
          onChange={(e) => {
            const mm = type(e.target.value);
            onChange(Number.isFinite(mm) ? String(mm) : '');
          }}
        />
        <p className="text-xs text-content-tertiary">
          {t('binDesigner.cutouts.scanImport.scaleHelp')}
        </p>
        {targetMm !== null && (
          <p
            className="text-xs text-content-secondary"
            title={mmTitle(parsed.sized.width * factor, parsed.sized.depth * factor)}
          >
            {t('binDesigner.cutouts.scanImport.resultSize', {
              width: readoutValue(parsed.sized.width * factor),
              depth: readoutValue(parsed.sized.depth * factor),
              unit: symbol,
            })}
          </p>
        )}
      </div>
    </div>
  );
}
