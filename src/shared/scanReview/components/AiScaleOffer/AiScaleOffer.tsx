import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import type { SceneReference } from '@/shared/scanTrace';
import type { AiScale } from '../../useAiScale';

interface AiScaleOfferProps {
  readonly offer: AiScale;
  readonly onUse: (reference: SceneReference) => void;
  readonly onNo: () => void;
  readonly className?: string;
}

/**
 * The length that an AI trace read on a tape or ruler in the photo, offered as
 * the photo's scale. The photo shows the two marks meanwhile, and the sizes in
 * the tools list show at once what a yes gives.
 */
export function AiScaleOffer({ offer, onUse, onNo, className }: AiScaleOfferProps) {
  const t = useTranslation();
  const { readoutValue, symbol } = useMeasureUnit();
  return (
    <div
      role="group"
      aria-label={t('scan.aiTrace.scale.title')}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm',
        className
      )}
      data-testid="ai-scale-offer"
    >
      <span className="min-w-[11rem] flex-1 text-content">
        {t('scan.aiTrace.scale.read', { length: readoutValue(offer.lengthMm), unit: symbol })}
      </span>
      <span className="flex items-center gap-2">
        <Button type="button" size="md" variant="primary" onClick={() => onUse(offer.reference)}>
          {t('scan.aiTrace.scale.use')}
        </Button>
        <Button type="button" size="md" variant="ghost" onClick={onNo}>
          {t('scan.aiTrace.scale.no')}
        </Button>
      </span>
    </div>
  );
}
