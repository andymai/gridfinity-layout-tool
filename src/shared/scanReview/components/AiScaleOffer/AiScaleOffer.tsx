import { useState } from 'react';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { rulerReference, type SceneReference } from '@/shared/scanTrace';
import { modelScaleFor } from '../../scanFlow';
import type { SharpenState } from '../../useServerSharpen';

interface AiScaleOfferProps {
  readonly canvas: HTMLCanvasElement;
  readonly state: SharpenState;
  /** The units of the trace on screen: only a photo with no scale gets the offer. */
  readonly units: 'mm' | 'px';
  readonly onUse: (reference: SceneReference) => void;
  readonly className?: string;
}

/**
 * The length that an AI trace read on a tape or ruler in the photo, offered as
 * the photo's scale. The reader decides: a misread number would size every
 * cutout wrong, and the sizes in the tools list show at once what it gives.
 */
export function AiScaleOffer({ canvas, state, units, onUse, className }: AiScaleOfferProps) {
  const t = useTranslation();
  const { readoutValue, symbol } = useMeasureUnit();
  const [refused, setRefused] = useState<object | null>(null);
  const scale =
    state.model && state.stage === 'done' && units === 'px' ? modelScaleFor(canvas) : null;
  const reference = scale && rulerReference(scale.a, scale.b, scale.lengthMm);
  if (!scale || !reference || refused === scale) return null;
  return (
    <div
      role="group"
      aria-label={t('scan.aiTrace.scale.title')}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-stroke-subtle bg-surface px-4 py-2 text-sm',
        className
      )}
      data-testid="ai-scale-offer"
    >
      <span className="min-w-[12rem] flex-1 text-content">
        {t('scan.aiTrace.scale.read', { length: readoutValue(scale.lengthMm), unit: symbol })}
      </span>
      <span className="flex items-center gap-2">
        <Button type="button" size="md" variant="secondary" onClick={() => onUse(reference)}>
          {t('scan.aiTrace.scale.use')}
        </Button>
        <Button type="button" size="md" variant="ghost" onClick={() => setRefused(scale)}>
          {t('scan.aiTrace.scale.no')}
        </Button>
      </span>
    </div>
  );
}
